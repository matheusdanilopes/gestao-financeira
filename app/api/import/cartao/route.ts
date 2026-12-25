import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/serverAuth'
import { processarExtrato } from '@/lib/csvparser'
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
import { capturarPrevisoes, compararPrevisoes, salvarComparacaoNoLog } from '@/lib/comparacaoPrevisao'

const CARTOES_VALIDOS = ['cartao1', 'cartao2'] as const
type CartaoValido = typeof CARTOES_VALIDOS[number]

export async function POST(req: NextRequest) {
  const { supabase, unauthorized } = await requireAuth(req)
  if (unauthorized) return unauthorized
  let cartao = 'cartao1'
  let nomeCartao: string | undefined

  try {
    const formData = await req.formData()
    const file = formData.get('file') as File
    cartao = (formData.get('cartao') as string) || 'cartao1'

    if (!file) return NextResponse.json({ error: 'Nenhum arquivo' }, { status: 400 })
    if (!CARTOES_VALIDOS.includes(cartao as CartaoValido)) {
      return NextResponse.json(
        { error: 'Cartão inválido. Use "cartao1" ou "cartao2".' },
        { status: 400 }
      )
    }

    // Busca o responsável padrão cadastrado no planejamento para este cartão.
    // Se todos os itens [CARTAOx] apontarem para a mesma pessoa, usa como padrão;
    // caso contrário (cartão compartilhado ou sem cadastro), mantém a lógica pela descrição.
    const prefixoPlanejamento = cartao === 'cartao1' ? '[CARTAO1]' : '[CARTAO2]'

    // Duas leituras independentes — vão juntas em vez de uma esperar a outra.
    const [{ data: configs }, { data: planos }] = await Promise.all([
      supabase.from('configuracoes').select('chave, valor'),
      supabase.from('planejamento').select('item, responsavel').ilike('item', `${prefixoPlanejamento}%`),
    ])

    const get = (chave: string, fallback: string) =>
      configs?.find((c: { chave: string; valor: string }) => c.chave === chave)?.valor ?? fallback

    // Usa configurações específicas do cartão quando disponíveis; senão, cai no padrão global
    const diaVencimento = parseInt(
      get(`dia_vencimento_${cartao}`, get('dia_vencimento', '10'))
    )
    const ajusteFechamento = parseInt(
      get(`ajuste_fechamento_${cartao}`, get('ajuste_fechamento', '0'))
    )

    const responsaveisUnicos = [
      ...new Set((planos ?? []).map((p: { item: string; responsavel: string | null }) => p.responsavel).filter(Boolean))
    ]
    const responsavelPadrao: 'Matheus' | 'Jeniffer' | undefined =
      responsaveisUnicos.length === 1 &&
      (responsaveisUnicos[0] === 'Matheus' || responsaveisUnicos[0] === 'Jeniffer')
        ? (responsaveisUnicos[0] as 'Matheus' | 'Jeniffer')
        : undefined

    nomeCartao = (planos ?? [])
      .map((p: { item: string; responsavel: string | null }) => p.item?.replace(prefixoPlanejamento, '').trim())
      .find(Boolean) || undefined

    const csvText = await file.text()
    const transacoes = processarExtrato(csvText, diaVencimento, ajusteFechamento, cartao, responsavelPadrao)

    const transacoesNormais = transacoes.filter(t => !t.is_estorno)
    const estornos = transacoes.filter(t => t.is_estorno)

    // Fatura das linhas: quando o arquivo diz qual é (nome "Nubank_2027-01-01.csv" ou parcelas em andamento),
    // ela vale para todas — inclusive as já gravadas, que a conciliação move (ver
    // lib/faturaArquivo.ts). Sem isso, estimativa por data + fechamento real cadastrado.
    // Mexe só em projeto_fatura; o ajuste de responsável mexe só em responsavel — rodam juntos.
    const faturaAutoritativa = definirFaturaDoArquivo(
      transacoes, extrairFaturaDoArquivo(file.name), diaVencimento, ajusteFechamento
    )
    const [origensResponsavel] = await Promise.all([
      aplicarResponsavelDeParcelaAnterior(supabase, transacoes),
      faturaAutoritativa ? Promise.resolve() : corrigirFaturaPeloFechamentoReal(supabase, transacoes, cartao),
    ])

    if (transacoesNormais.length === 0 && estornos.length === 0) {
      return NextResponse.json({
        success: false,
        error: 'Nenhuma transação válida. Verifique se o arquivo é um OFX ou um CSV no formato correto (date, title, amount).',
      }, { status: 422 })
    }

    const mesesNoArquivo = [...new Set(transacoes.map(t => t.projeto_fatura))].sort()

    let novosMatheus = 0
    let novosJeniffer = 0
    let totalValor = 0
    let verdadeiramenteNovas = 0
    let duplicatasIgnoradas = 0
    let conciliados = 0
    let conflitos = 0
    let estornosAplicados = 0
    let estornosRegistrados = 0
    const importTs = Date.now()
    const purchaseDates: string[] = []
    const linhas: LinhaValidacaoInsert[] = []

    type StatsFatura = { noCSV: number; inseridas: number; ignoradas: number; totalNoBanco: number }
    const faturaStats: Record<string, StatsFatura> = {}
    for (const f of mesesNoArquivo) faturaStats[f] = { noCSV: 0, inseridas: 0, ignoradas: 0, totalNoBanco: 0 }

    // Primeira importação de uma fatura: guarda o que a projeção esperava dela, antes
    // de gravar, para comparar com o importado no fim (ver lib/comparacaoPrevisao.ts).
    const previsoes = await capturarPrevisoes(supabase, cartao, mesesNoArquivo)

    // Decide e grava o lote inteiro de uma vez: as decisões saem de um contexto
    // pré-carregado (nenhuma ida ao banco por linha) e as escritas vão agrupadas
    // em poucos comandos — ver lib/conciliacao.ts.
    const resultados = await conciliarLote(supabase, transacoesNormais, 'csv', { faturaAutoritativa })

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
          stats.inseridas++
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

    // Etapas pós-importação, todas em paralelo: nenhuma depende do resultado da
    // outra e juntas custavam meia dúzia de round-trips em série no fim do request.
    // O push continua sendo disparado aqui (e não em after(), que só roda depois da
    // resposta inteira ser processada) — agora ele apenas divide o tempo de espera
    // com a recontagem, a validação de divergência e a sincronização de assinaturas.
    let assinaturasAtualizadas: AssinaturaSincronizada[] = []

    await Promise.all([
      // 1. Push de sucesso.
      notificarImportacao(supabase, 'sucesso', verdadeiramenteNovas, conflitos, cartao, nomeCartao, {
        purchaseDates,
        projetoFaturas: mesesNoArquivo,
        importTs,
        estornosAplicados,
        estornosRegistrados,
      }).catch(err => console.error('[import/cartao] push sucesso falhou:', err)),

      // 2. Recontagem por fatura + alerta de divergência.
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
        console.error('[import/cartao] Falha pós-import (recontagem/validação):', err)
      }),

      // 3. Sincronização de assinaturas em moeda estrangeira.
      sincronizarAssinaturasMoedaEstrangeira(supabase, cartao, mesesNoArquivo)
        .then(resultado => { assinaturasAtualizadas = resultado })
        .catch(err => console.error('[import/cartao] Falha pós-import (assinaturas):', err)),

      // 4. Log de atividade + detalhes por linha (mesmo mecanismo do endpoint via API),
      //    pra essa importação aparecer em "Atividades Recentes" com os detalhes de
      //    validação por linha, igual à importação via API/Google Sheets.
      (async () => {
        const mesesStr = mesesNoArquivo.map(m => m.substring(0, 7)).join(', ')
        const { data: logRow, error: erroLog } = await supabase.from('activity_logs').insert({
          acao: 'importar',
          tabela: 'transacoes_nubank',
          descricao: `${verdadeiramenteNovas} novas em ${nomeCartao ?? cartao} via upload (${novosMatheus}M + ${novosJeniffer}J)${mesesStr ? ' · ' + mesesStr : ''}`,
          valor: totalValor,
        }).select('id').single()

        if (erroLog) {
          console.error('[import/cartao] Falha ao registrar log de atividade:', erroLog.message)
          return
        }
        await salvarComparacaoNoLog(supabase, logRow?.id, await compararPrevisoes(supabase, previsoes, origensResponsavel))

        if (!logRow?.id || linhas.length === 0) return

        const { error: erroValidacoes } = await supabase.from('import_validacoes').insert(
          linhas.map(l => ({ ...l, log_id: logRow.id }))
        )
        if (erroValidacoes) {
          console.error('[import/cartao] Falha ao salvar detalhes de validação:', erroValidacoes.message, erroValidacoes.details, erroValidacoes.hint)
        }
      })().catch(err => console.error('[import/cartao] Exceção ao registrar log/detalhes:', err)),
    ])

    return NextResponse.json({
      success: true,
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
      estornos: estornos.length,
      estornosAplicados,
      estornosRegistrados,
      assinaturasAtualizadas,
    })
  } catch (error) {
    console.error('[import/cartao] Exceção:', error)
    const msg = error instanceof Error ? error.message : String(error)
    await notificarImportacao(supabase, 'erro', undefined, undefined, cartao, nomeCartao, { importTs: Date.now() })
    return NextResponse.json({ error: 'Erro interno: ' + msg }, { status: 500 })
  }
}
