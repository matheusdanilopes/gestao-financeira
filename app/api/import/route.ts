import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/serverAuth'
import { processarExtrato } from '@/lib/csvparser'
import { corrigirFaturaPeloFechamentoReal } from '@/lib/faturaVirada'
import { extrairFaturaDoArquivo, definirFaturaDoArquivo } from '@/lib/faturaArquivo'
import { notificarImportacao } from '@/lib/pushImportacao'
import {
  conciliarLote,
  conciliarEstornosLote,
  aplicarResponsavelDeParcelaAnterior,
} from '@/lib/conciliacao'
import { validarDivergenciaFatura } from '@/lib/validacaoFatura'
import { sincronizarAssinaturasMoedaEstrangeira, AssinaturaSincronizada } from '@/lib/assinaturasSync'
import { LinhaValidacaoInsert, linhaDeTransacao, linhaDeEstorno } from '@/lib/importValidacao'
import { capturarPrevisoes, compararPrevisoes, salvarComparacaoNoLog } from '@/lib/comparacaoPrevisao'

export async function POST(req: NextRequest) {
  const { supabase, unauthorized } = await requireAuth(req)
  if (unauthorized) return unauthorized

  try {
    const formData = await req.formData()
    const file = formData.get('file') as File
    if (!file) return NextResponse.json({ error: 'Nenhum arquivo' }, { status: 400 })

    // Validate file size (max 5 MB)
    if (file.size > 5 * 1024 * 1024) {
      return NextResponse.json({ error: 'Arquivo muito grande (máximo 5 MB)' }, { status: 413 })
    }

    const { data: configs } = await supabase.from('configuracoes').select('chave, valor')
    const diaVencimento = parseInt(configs?.find((c: { chave: string; valor: string }) => c.chave === 'dia_vencimento')?.valor || '10')
    const ajusteFechamento = parseInt(configs?.find((c: { chave: string; valor: string }) => c.chave === 'ajuste_fechamento')?.valor || '0')

    const csvText = await file.text()
    const transacoes = processarExtrato(csvText, diaVencimento, ajusteFechamento)

    // Fatura das linhas: quando o arquivo diz qual é (nome "Nubank_2027-01-01.csv" ou parcelas em andamento),
    // ela vale para todas — inclusive as já gravadas, que a conciliação move (ver
    // lib/faturaArquivo.ts). Sem isso, estimativa por data + fechamento real cadastrado.
    // Mexe só em projeto_fatura; o ajuste de responsável mexe só em responsavel — rodam juntos.
    const faturaAutoritativa = definirFaturaDoArquivo(
      transacoes, extrairFaturaDoArquivo(file.name), diaVencimento, ajusteFechamento
    )
    const [origensResponsavel] = await Promise.all([
      aplicarResponsavelDeParcelaAnterior(supabase, transacoes),
      faturaAutoritativa ? Promise.resolve() : corrigirFaturaPeloFechamentoReal(supabase, transacoes, 'nubank'),
    ])

    const transacoesNormais = transacoes.filter(t => !t.is_estorno)
    const estornos = transacoes.filter(t => t.is_estorno)

    if (transacoesNormais.length === 0 && estornos.length === 0) {
      return NextResponse.json({
        success: false,
        error: 'Nenhuma transacao valida. Verifique se e um CSV ou OFX do Nubank.',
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
    const previsoes = await capturarPrevisoes(supabase, 'nubank', mesesNoArquivo)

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
      notificarImportacao(supabase, 'sucesso', verdadeiramenteNovas, conflitos, 'nubank', undefined, {
        purchaseDates,
        projetoFaturas: mesesNoArquivo,
        importTs,
        estornosAplicados,
        estornosRegistrados,
      }).catch(err => console.error('[import] push sucesso falhou:', err)),

      // 2. Recontagem por fatura + alerta de divergência.
      (async () => {
        await Promise.all(mesesNoArquivo.map(async fatura => {
          const { count } = await supabase
            .from('transacoes_nubank')
            .select('*', { count: 'exact', head: true })
            .eq('projeto_fatura', fatura)
            .eq('cartao', 'nubank')
            .eq('is_estorno', false)
          faturaStats[fatura].totalNoBanco = count ?? 0
        }))
        await validarDivergenciaFatura(supabase, faturaStats, transacoes, 'nubank')
      })().catch(err => {
        // Falha aqui não deve derrubar a resposta HTTP nem disparar um push de erro
        // contraditório — o push de sucesso acima já foi (ou está sendo) enviado.
        console.error('[import] Falha pós-import (recontagem/validação):', err)
      }),

      // 3. Sincronização de assinaturas em moeda estrangeira.
      sincronizarAssinaturasMoedaEstrangeira(supabase, 'nubank', mesesNoArquivo)
        .then(resultado => { assinaturasAtualizadas = resultado })
        .catch(err => console.error('[import] Falha pós-import (assinaturas):', err)),

      // 4. Log de atividade + detalhes por linha (mesmo mecanismo do endpoint via API),
      //    pra essa importação aparecer em "Atividades Recentes" com os detalhes de
      //    validação por linha, igual à importação via API/Google Sheets.
      (async () => {
        const mesesStr = mesesNoArquivo.map(m => m.substring(0, 7)).join(', ')
        const { data: logRow, error: erroLog } = await supabase.from('activity_logs').insert({
          acao: 'importar',
          tabela: 'transacoes_nubank',
          descricao: `${verdadeiramenteNovas} novas via upload (${novosMatheus}M + ${novosJeniffer}J)${mesesStr ? ' · ' + mesesStr : ''}`,
          valor: totalValor,
        }).select('id').single()

        if (erroLog) {
          console.error('[import] Falha ao registrar log de atividade:', erroLog.message)
          return
        }
        await salvarComparacaoNoLog(supabase, logRow?.id, await compararPrevisoes(supabase, previsoes, origensResponsavel))

        if (!logRow?.id || linhas.length === 0) return

        const { error: erroValidacoes } = await supabase.from('import_validacoes').insert(
          linhas.map(l => ({ ...l, log_id: logRow.id }))
        )
        if (erroValidacoes) {
          console.error('[import] Falha ao salvar detalhes de validação:', erroValidacoes.message, erroValidacoes.details, erroValidacoes.hint)
        }
      })().catch(err => console.error('[import] Exceção ao registrar log/detalhes:', err)),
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
    console.error('[import] Excecao:', error instanceof Error ? error.message : 'unknown')
    await notificarImportacao(supabase, 'erro', undefined, undefined, 'nubank', undefined, { importTs: Date.now() })
    return NextResponse.json({ error: 'Erro interno no servidor' }, { status: 500 })
  }
}
