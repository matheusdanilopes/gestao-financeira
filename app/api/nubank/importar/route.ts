import { NextRequest, NextResponse, after } from 'next/server'
import { criarSupabaseServer } from '@/lib/supabaseServer'
import {
  processarExtrato,
  processarTransacoesJSON,
  TransacaoInputJSON,
  TransacaoNubank,
} from '@/lib/csvparser'
import { categorizarTransacoes } from '@/lib/categorizarTransacoes'
import { notificarImportacao } from '@/lib/pushImportacao'
import {
  conciliarLote,
  conciliarEstornosLote,
  aplicarResponsavelDeParcelaAnterior,
} from '@/lib/conciliacao'
import { validarDivergenciaFatura } from '@/lib/validacaoFatura'
import { corrigirFaturaPeloFechamentoReal } from '@/lib/faturaVirada'
import { extrairFaturaDoArquivo, definirFaturaDoArquivo } from '@/lib/faturaArquivo'
import { sincronizarAssinaturasMoedaEstrangeira, AssinaturaSincronizada } from '@/lib/assinaturasSync'
import { LinhaValidacaoInsert, linhaDeTransacao, linhaDeEstorno } from '@/lib/importValidacao'
import {
  capturarPrevisoes,
  compararPrevisoes,
  salvarComparacaoNoLog,
  ComparacaoPrevisaoFatura,
} from '@/lib/comparacaoPrevisao'

export const maxDuration = 300
/** A categorização em background precisa terminar antes do limite da função. */
const PRAZO_CATEGORIZACAO_MS = 270_000

const CARTOES_VALIDOS = ['nubank', 'cartao1', 'cartao2'] as const
type CartaoValido = typeof CARTOES_VALIDOS[number]

// A categorização por IA é lenta (lotes de 20 descrições com 5s de intervalo entre
// chamadas ao Gemini) e não deve bloquear a confirmação de recebimento do CSV.
// O import fica síncrono; a categorização é disparada em background via after() e
// rastreada em `categorization_jobs`, reaproveitando o mesmo mecanismo de job/polling
// já usado pelo botão "Categorizar com IA" (app/api/categorizar + /categorizar/status).
type CategorizacaoResposta =
  | { status: 'queued'; jobId: string | null; total: number }
  | { status: 'skipped'; motivo: string }
  | null

type AuthResult =
  | { ok: true }
  | { ok: false; status: 401; message: string }

async function autenticar(req: NextRequest): Promise<AuthResult> {
  const apiKey = process.env.NUBANK_IMPORT_API_KEY

  if (apiKey) {
    const authHeader = req.headers.get('Authorization') ?? req.headers.get('authorization') ?? ''
    if (!authHeader.startsWith('Bearer ')) {
      return {
        ok: false,
        status: 401,
        message: 'Header Authorization ausente ou inválido. Use: Authorization: Bearer <api-key>',
      }
    }
    if (authHeader.slice(7) !== apiKey) {
      return { ok: false, status: 401, message: 'API key inválida.' }
    }
    return { ok: true }
  }

  // Fallback: autenticação por sessão do Supabase quando NUBANK_IMPORT_API_KEY não está configurada
  const supabase = criarSupabaseServer(req)
  const { data: { user }, error } = await supabase.auth.getUser()
  if (error || !user) {
    return {
      ok: false,
      status: 401,
      message: 'Não autenticado. Configure NUBANK_IMPORT_API_KEY no servidor ou autentique-se via sessão.',
    }
  }

  return { ok: true }
}

type StatsFatura = { noCSV: number; inseridas: number; ignoradas: number; totalNoBanco: number }

// Nome real do cartão (ex.: "PicPay"), lido da linha de planejamento "[CARTAO1] <nome>" /
// "[CARTAO2] <nome>" — mesmo critério usado em app/api/import/cartao/route.ts. Sem isso, as
// notificações push de importação via API para cartao1/cartao2 sempre mostravam o rótulo
// genérico "Cartão 1"/"Cartão 2", mesmo com o cartão já nomeado no planejamento.
async function buscarNomeCartao(
  supabase: ReturnType<typeof criarSupabaseServer>,
  cartao: string
): Promise<string | undefined> {
  if (cartao !== 'cartao1' && cartao !== 'cartao2') return undefined
  const prefixo = cartao === 'cartao1' ? '[CARTAO1]' : '[CARTAO2]'
  const { data } = await supabase
    .from('planejamento')
    .select('item')
    .ilike('item', `${prefixo}%`)
  return (data ?? [])
    .map((p: { item: string }) => p.item?.replace(prefixo, '').trim())
    .find(Boolean) || undefined
}

async function salvarTransacoes(
  supabase: ReturnType<typeof criarSupabaseServer>,
  transacoes: TransacaoNubank[],
  cartao: string,
  nomeCartao: string | undefined,
  faturaAutoritativa: boolean
) {
  const transacoesNormais = transacoes.filter(t => !t.is_estorno)
  const estornos = transacoes.filter(t => t.is_estorno)

  // Fatura das linhas: quando o arquivo diz qual é (nome "Nubank_2027-01-01.csv" ou parcelas em andamento), ela
  // vale para todas — inclusive as já gravadas, que a conciliação move (ver
  // lib/faturaArquivo.ts). Sem isso, estimativa por data + fechamento real cadastrado.
  // Mexe só em projeto_fatura; o ajuste de responsável mexe só em responsavel — rodam juntos.
  const [origensResponsavel] = await Promise.all([
    aplicarResponsavelDeParcelaAnterior(supabase, transacoes),
    faturaAutoritativa ? Promise.resolve() : corrigirFaturaPeloFechamentoReal(supabase, transacoes, cartao),
  ])

  let novosMatheus = 0
  let novosJeniffer = 0
  let totalValor = 0
  const hashesImportados: string[] = []
  const purchaseDates: string[] = []
  let verdadeiramenteNovas = 0
  let duplicatasIgnoradas = 0
  let conciliados = 0
  let conflitos = 0
  let estornosAplicados = 0
  let estornosRegistrados = 0
  const linhas: LinhaValidacaoInsert[] = []

  const mesesNoArquivo = [...new Set(transacoes.map(t => t.projeto_fatura))].sort()
  const faturaStats: Record<string, StatsFatura> = {}
  for (const f of mesesNoArquivo) faturaStats[f] = { noCSV: 0, inseridas: 0, ignoradas: 0, totalNoBanco: 0 }

  // Primeira importação de uma fatura: guarda o que a projeção esperava dela, antes
  // de gravar, para comparar com o importado no fim (ver lib/comparacaoPrevisao.ts).
  const previsoes = await capturarPrevisoes(supabase, cartao, mesesNoArquivo)

  // Decide e grava o lote inteiro de uma vez: as decisões saem de um contexto
  // pré-carregado (nenhuma ida ao banco por linha) e as escritas vão agrupadas em
  // poucos comandos — ver lib/conciliacao.ts.
  const resultados = await conciliarLote(supabase, transacoesNormais, 'api', { faturaAutoritativa })

  transacoesNormais.forEach((item, indice) => {
    const stats = faturaStats[item.projeto_fatura]
    stats.noCSV++

    const resultado = resultados[indice]
    const linha = linhaDeTransacao(item, resultado)
    if (linha) linhas.push(linha)

    switch (resultado.acao) {
      case 'inserido':
        if (resultado.inseriu) {
          verdadeiramenteNovas++
          hashesImportados.push(item.hash_linha)
          purchaseDates.push(item.data_compra)
          stats.inseridas++
          if (item.responsavel === 'Matheus') novosMatheus++
          else novosJeniffer++
          totalValor += item.valor
        } else {
          duplicatasIgnoradas++
          stats.ignoradas++
        }
        break
      case 'conciliado':
        conciliados++
        break
      case 'conflito':
        conflitos++
        purchaseDates.push(item.data_compra)
        stats.inseridas++
        if (item.responsavel === 'Matheus') novosMatheus++
        else novosJeniffer++
        totalValor += item.valor
        break
      case 'ignorado':
        duplicatasIgnoradas++
        stats.ignoradas++
        break
    }
  })

  // Depois das compras normais: o contexto dos estornos é montado do banco e
  // precisa enxergar o que acabou de ser importado.
  const resultadosEstornos = await conciliarEstornosLote(supabase, estornos, { faturaAutoritativa })

  estornos.forEach((estorno, indice) => {
    const resultado = resultadosEstornos[indice]
    linhas.push(linhaDeEstorno(estorno, resultado))

    if (resultado.acao === 'aplicado')   estornosAplicados++
    if (resultado.acao === 'registrado') estornosRegistrados++
  })

  // Etapas pós-importação, todas em paralelo: nenhuma depende do resultado da outra
  // e juntas custavam meia dúzia de round-trips em série no fim do request. O push
  // continua sendo disparado aqui (e não em after(), que só roda depois da resposta
  // inteira ser processada) — agora ele apenas divide o tempo de espera com a
  // recontagem, a validação de divergência e a sincronização de assinaturas.
  const importTs = Date.now()
  let assinaturasAtualizadas: AssinaturaSincronizada[] = []
  let comparacaoPrevisao: ComparacaoPrevisaoFatura[] = []

  await Promise.all([
    notificarImportacao(supabase, 'sucesso', verdadeiramenteNovas, conflitos, cartao, nomeCartao, {
      purchaseDates,
      projetoFaturas: mesesNoArquivo,
      importTs,
      estornosAplicados,
      estornosRegistrados,
    }).catch(err => console.error('[nubank/importar] push sucesso falhou:', err)),

    (async () => {
      await Promise.all(mesesNoArquivo.map(async fatura => {
        const { count } = await supabase
          .from('transacoes_nubank')
          .select('*', { count: 'exact', head: true })
          .eq('projeto_fatura', fatura)
          .eq('cartao', cartao)
          .eq('is_estorno', false)
        faturaStats[fatura].totalNoBanco = count ?? 0
      }))
      await validarDivergenciaFatura(supabase, faturaStats, transacoes, cartao, nomeCartao)
    })().catch(err => {
      // Falha aqui não deve derrubar a resposta HTTP nem disparar um push de erro
      // contraditório — o push de sucesso acima já foi (ou está sendo) enviado.
      console.error('[nubank/importar] Falha pós-import (recontagem/validação):', err)
    }),

    sincronizarAssinaturasMoedaEstrangeira(supabase, cartao, mesesNoArquivo)
      .then(resultado => { assinaturasAtualizadas = resultado })
      .catch(err => console.error('[nubank/importar] Falha pós-import (assinaturas):', err)),

    compararPrevisoes(supabase, previsoes, origensResponsavel)
      .then(resultado => { comparacaoPrevisao = resultado }),
  ])

  return {
    totalLidas: transacoes.length,
    novas: verdadeiramenteNovas,
    conciliados,
    conflitos,
    duplicatasNoArquivo: duplicatasIgnoradas,
    matheus: novosMatheus,
    jeniffer: novosJeniffer,
    total: totalValor.toFixed(2),
    mesesReprocessados: mesesNoArquivo,
    resumoPorFatura: faturaStats,
    hashesImportados,
    purchaseDates,
    estornosAplicados,
    estornosRegistrados,
    assinaturasAtualizadas,
    comparacaoPrevisao,
    linhas,
  }
}

export async function POST(req: NextRequest) {
  const inicioRequisicao = Date.now()
  const auth = await autenticar(req)
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status })
  }

  const supabase = criarSupabaseServer(req)

  const url = new URL(req.url)
  let cartao: string = url.searchParams.get('cartao') ?? 'nubank'
  if (!CARTOES_VALIDOS.includes(cartao as CartaoValido)) {
    return NextResponse.json(
      { error: `Cartão inválido: "${cartao}". Use um de: ${CARTOES_VALIDOS.join(', ')}.` },
      { status: 400 }
    )
  }

  async function registrarLog(descricao: string, valor?: number): Promise<string | null> {
    try {
      const { data, error } = await supabase.from('activity_logs').insert({
        acao: 'importar',
        tabela: 'transacoes_nubank',
        descricao,
        valor: valor ?? null,
      }).select('id').single()
      if (error) {
        console.error('[nubank/importar] registrarLog: insert/select falhou:', error.message, error.details, error.hint)
        return null
      }
      return data?.id ?? null
    } catch (err) {
      /* falha no log nunca deve interromper a resposta */
      console.error('[nubank/importar] registrarLog: exceção:', err)
      return null
    }
  }

  try {
    const { data: configs } = await supabase.from('configuracoes').select('chave, valor')
    const get = (chave: string, fallback: string) =>
      configs?.find((c: { chave: string; valor: string }) => c.chave === chave)?.valor ?? fallback

    const diaVencimento = parseInt(get(`dia_vencimento_${cartao}`, get('dia_vencimento', '10')))
    const ajusteFechamento = parseInt(get(`ajuste_fechamento_${cartao}`, get('ajuste_fechamento', '0')))

    const contentType = req.headers.get('content-type') ?? ''
    let transacoes: TransacaoNubank[]
    let faturaDoArquivo: string | null = null

    if (contentType.includes('multipart/form-data')) {
      const formData = await req.formData()
      const cartaoField = formData.get('cartao')
      if (typeof cartaoField === 'string' && cartaoField) {
        if (!CARTOES_VALIDOS.includes(cartaoField as CartaoValido)) {
          return NextResponse.json(
            { error: `Cartão inválido: "${cartaoField}". Use um de: ${CARTOES_VALIDOS.join(', ')}.` },
            { status: 400 }
          )
        }
        cartao = cartaoField
      }
      const file = formData.get('file') as File | null
      if (!file) {
        const msg = 'Campo "file" ausente no formulário.'
        await registrarLog(`ERRO: ${msg}`)
        await notificarImportacao(supabase, 'erro', undefined, undefined, cartao)
        return NextResponse.json({ error: msg }, { status: 400 })
      }
      const csvText = await file.text()
      transacoes = processarExtrato(csvText, diaVencimento, ajusteFechamento, cartao)
      const faturaField = formData.get('fatura')
      faturaDoArquivo = extrairFaturaDoArquivo(typeof faturaField === 'string' && faturaField ? faturaField : file.name)
    } else {
      let body: Record<string, unknown>
      try {
        body = await req.json()
      } catch {
        const msg = 'Body inválido: esperado JSON ou multipart/form-data com campo "file".'
        await registrarLog(`ERRO: ${msg}`)
        await notificarImportacao(supabase, 'erro', undefined, undefined, cartao)
        return NextResponse.json({ error: msg }, { status: 400 })
      }

      if (typeof body?.cartao === 'string' && body.cartao) {
        if (!CARTOES_VALIDOS.includes(body.cartao as CartaoValido)) {
          return NextResponse.json(
            { error: `Cartão inválido: "${body.cartao}". Use um de: ${CARTOES_VALIDOS.join(', ')}.` },
            { status: 400 }
          )
        }
        cartao = body.cartao
      }

      // Fatura do extrato: campo "fatura" ('yyyy-MM' ou 'yyyy-MM-dd') ou o nome do arquivo
      // ("arquivo"/"nomeArquivo", ex.: "Nubank_2027-01-01.csv") — ver lib/faturaArquivo.ts.
      const indicacaoFatura = [body?.fatura, body?.arquivo, body?.nomeArquivo]
        .find((v): v is string => typeof v === 'string' && v.length > 0)
      faturaDoArquivo = extrairFaturaDoArquivo(indicacaoFatura)

      if (typeof body?.csv === 'string') {
        transacoes = processarExtrato(body.csv, diaVencimento, ajusteFechamento, cartao)
      } else if (Array.isArray(body?.transacoes)) {
        transacoes = processarTransacoesJSON(
          body.transacoes as TransacaoInputJSON[],
          diaVencimento,
          ajusteFechamento,
          cartao
        )
      } else {
        const msg = 'Body deve conter "csv" (string com conteúdo CSV ou OFX) ou "transacoes" (array de objetos).'
        await registrarLog(`ERRO: ${msg}`)
        await notificarImportacao(supabase, 'erro', undefined, undefined, cartao)
        return NextResponse.json({ error: msg }, { status: 400 })
      }
    }

    const nomeCartao = await buscarNomeCartao(supabase, cartao)

    if (transacoes.length === 0) {
      const msg = 'Nenhuma transação válida encontrada. Verifique o formato do CSV.'
      await registrarLog(`ERRO: ${msg}`)
      await notificarImportacao(supabase, 'erro', undefined, undefined, cartao, nomeCartao)
      return NextResponse.json({ success: false, error: msg }, { status: 422 })
    }

    const faturaAutoritativa = definirFaturaDoArquivo(transacoes, faturaDoArquivo, diaVencimento, ajusteFechamento)
    const resultadoImportacao = await salvarTransacoes(supabase, transacoes, cartao, nomeCartao, faturaAutoritativa)

    // purchaseDates e linhas são excluídos da resposta pública propositalmente: purchaseDates
    // só é usado pelo push (já disparado em background dentro de salvarTransacoes); linhas
    // carrega o payload interno de cada transação e vai só pra import_validacoes, não pro cliente.
    const { hashesImportados, purchaseDates, linhas, ...importacaoPublica } = resultadoImportacao

    const mesesStr = importacaoPublica.mesesReprocessados.map(m => m.substring(0, 7)).join(', ')
    const logId = await registrarLog(
      `${importacaoPublica.novas} novas via API (${importacaoPublica.matheus}M + ${importacaoPublica.jeniffer}J)${mesesStr ? ' · ' + mesesStr : ''}`,
      parseFloat(importacaoPublica.total)
    )

    console.log('[nubank/importar] logId:', logId, '| linhas coletadas:', linhas.length)

    await salvarComparacaoNoLog(supabase, logId, importacaoPublica.comparacaoPrevisao)

    if (logId && linhas.length > 0) {
      try {
        const { error: erroValidacoes } = await supabase.from('import_validacoes').insert(
          linhas.map(l => ({ ...l, log_id: logId }))
        )
        if (erroValidacoes) {
          console.error('[nubank/importar] Falha ao salvar detalhes de validação:', erroValidacoes.message, erroValidacoes.details, erroValidacoes.hint)
        } else {
          console.log('[nubank/importar] Detalhes de validação salvos com sucesso:', linhas.length, 'linha(s)')
        }
      } catch (err) {
        console.error('[nubank/importar] Exceção ao salvar detalhes de validação:', err)
      }
    }

    // Etapa 2 (assíncrona): o push de sucesso já foi disparado em background dentro de
    // salvarTransacoes (logo após o loop de estornos). A categorização por IA roda em
    // background após a resposta ser enviada.
    const deveCategorizar = url.searchParams.get('categorizar') !== 'false'
    let categorizacao: CategorizacaoResposta = null

    if (deveCategorizar) {
      const geminiKey = process.env.GEMINI_API_KEY
      if (!geminiKey) {
        categorizacao = { status: 'skipped', motivo: 'GEMINI_API_KEY não configurada no servidor.' }
      } else if (hashesImportados.length === 0) {
        categorizacao = { status: 'skipped', motivo: 'Nenhuma transação nova para categorizar.' }
      } else {
        const { data: job } = await supabase
          .from('categorization_jobs')
          .insert({ status: 'running', total: hashesImportados.length })
          .select('id')
          .single()
        const jobId: string | null = job?.id ?? null

        categorizacao = { status: 'queued', jobId, total: hashesImportados.length }

        after(async () => {
          try {
            const resultado = await categorizarTransacoes(supabase, geminiKey, {
              hashLinhas: hashesImportados,
              modo: 'novas',
              deadlineMs: inicioRequisicao + PRAZO_CATEGORIZACAO_MS,
            })
            if (jobId) {
              await supabase.from('categorization_jobs').update({
                status: 'done',
                categorized: resultado.categorized,
                cota_diaria_esgotada: resultado.cotaDiariaEsgotada,
                erros: resultado.erros ?? null,
                finished_at: new Date().toISOString(),
              }).eq('id', jobId)
            }
          } catch (err) {
            console.error('[nubank/importar] Erro na categorização assíncrona:', err)
            if (jobId) {
              await supabase.from('categorization_jobs').update({
                status: 'error',
                erros: [String(err)],
                finished_at: new Date().toISOString(),
              }).eq('id', jobId)
            }
          }
        })
      }
    }

    return NextResponse.json({
      success: true,
      importacao: importacaoPublica,
      categorizacao,
    })
  } catch (error) {
    console.error('[nubank/importar] Exceção:', error)
    const msg = error instanceof Error ? error.message : String(error)
    await registrarLog(`ERRO: ${msg}`)
    const nomeCartao = await buscarNomeCartao(supabase, cartao).catch(() => undefined)
    await notificarImportacao(supabase, 'erro', undefined, undefined, cartao, nomeCartao, { importTs: Date.now() })
    return NextResponse.json({ error: 'Erro interno: ' + msg }, { status: 500 })
  }
}
