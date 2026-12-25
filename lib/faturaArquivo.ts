import { TransacaoNubank } from '@/lib/csvparser'
import { calcularProjetoFatura } from '@/lib/fatura'

/**
 * Fatura (mes_referencia 'yyyy-MM-01') indicada pelo próprio arquivo exportado.
 *
 * O NuBank nomeia o CSV/OFX de cada fatura com a data de vencimento
 * (ex.: "Nubank_2027-01-01.csv" = fatura de janeiro/2027). É a única fonte
 * confiável de em qual fatura cada compra entrou: o NuBank não separa as faturas
 * por uma data de corte fixa (no mesmo dia 23/11, uma compra ficou em dezembro e
 * outra foi para janeiro) e as datas do extrato podem diferir 1 dia das do app.
 *
 * Aceita o nome do arquivo (inclusive cópia baixada de novo, "... (1).csv") ou um valor explícito ('yyyy-MM' ou 'yyyy-MM-dd').
 */
export function extrairFaturaDoArquivo(nomeOuFatura: string | null | undefined): string | null {
  if (!nomeOuFatura) return null
  const m = nomeOuFatura.match(/(\d{4})-(\d{2})(?:-\d{2})?(?:\s*\(\d+\))?(?:\.(?:csv|ofx))?\s*$/i)
  if (!m) return null
  const ano = Number(m[1])
  const mes = Number(m[2])
  if (ano < 2000 || ano > 2100 || mes < 1 || mes > 12) return null
  return `${m[1]}-${m[2]}-01`
}

function diferencaEmMeses(a: string, b: string): number {
  const [anoA, mesA] = a.split('-').map(Number)
  const [anoB, mesB] = b.split('-').map(Number)
  return (anoA - anoB) * 12 + (mesA - mesB)
}

/**
 * Coloca todas as transações do arquivo na fatura indicada por ele.
 *
 * Proteção contra um nome de arquivo que não seja a fatura (ex.: data de
 * exportação): só aplica se a fatura calculada pela fórmula de TODAS as linhas
 * estiver a no máximo 1 mês de distância da fatura do arquivo — que é o que
 * acontece num extrato de fatura de verdade (só as compras da virada mudam de mês).
 *
 * Devolve true quando aplicou. Muda apenas `projeto_fatura` (in-place);
 * data_compra e hash não são tocados.
 */
export function aplicarFaturaDoArquivo(transacoes: TransacaoNubank[], fatura: string | null): boolean {
  if (!fatura || transacoes.length === 0) return false
  const compativel = transacoes.every(t => Math.abs(diferencaEmMeses(t.projeto_fatura, fatura)) <= 1)
  if (!compativel) {
    console.warn(`[faturaArquivo] fatura do arquivo ${fatura} ignorada: linhas fora de ±1 mês da fórmula`)
    return false
  }
  for (const t of transacoes) t.projeto_fatura = fatura
  return true
}

/** Folga, em dias, entre a virada real da fatura e a estimada pela fórmula. */
const FOLGA_VIRADA_DIAS = 3

function deslocarData(dataISO: string, dias: number, meses = 0): Date {
  const [ano, mes, dia] = dataISO.split('-').map(Number)
  return new Date(ano, mes - 1 + meses, dia + dias, 12)
}

/**
 * Descobre a fatura pelo conteúdo, quando o arquivo não diz qual é (CSV ou OFX).
 *
 * O NuBank lança as parcelas em andamento (2/X em diante) no dia em que a fatura
 * abre. Se todas caem numa virada e apontam para a mesma fatura, o arquivo é dela —
 * inclusive as compras feitas na véspera e cobradas nela com a data original.
 *
 * Só infere com segurança: devolve null se não há parcelas em andamento, se alguma
 * está fora da virada ou se há linhas fora do ciclo aberto por elas (ex.: lista com
 * mais de uma fatura).
 */
export function inferirFaturaPelasParcelas(
  transacoes: TransacaoNubank[],
  diaVencimento: number,
  ajusteFechamento: number = 0
): string | null {
  const datas = [...new Set(
    transacoes.filter(t => !t.is_estorno && (t.parcela_atual ?? 0) > 1).map(t => t.data_compra)
  )].sort()
  if (datas.length === 0) return null

  const faturaEm = (data: Date) => calcularProjetoFatura(data, diaVencimento, ajusteFechamento)
  // Um dia além da folga: a data do próprio fechamento já pertence à fatura seguinte.
  const faturas = new Set(datas.map(d => faturaEm(deslocarData(d, FOLGA_VIRADA_DIAS + 1))))
  const todasNaVirada = datas.every(
    d => faturaEm(deslocarData(d, -FOLGA_VIRADA_DIAS - 1)) !== faturaEm(deslocarData(d, FOLGA_VIRADA_DIAS + 1))
  )
  if (faturas.size !== 1 || !todasNaVirada) return null

  const inicio = deslocarData(datas[0], -FOLGA_VIRADA_DIAS)
  const fim = deslocarData(datas[0], FOLGA_VIRADA_DIAS, 1)
  const cabeNoCiclo = transacoes.every(t => {
    const data = deslocarData(t.data_compra, 0)
    return data >= inicio && data <= fim
  })
  return cabeNoCiclo ? [...faturas][0] : null
}

/**
 * Coloca as transações na fatura do arquivo: a indicada por ele (nome ou campo) ou,
 * na falta dela, a inferida pelas parcelas em andamento. Devolve false quando nenhuma
 * das duas serve — aí vale a estimativa por data.
 */
export function definirFaturaDoArquivo(
  transacoes: TransacaoNubank[],
  faturaIndicada: string | null,
  diaVencimento: number,
  ajusteFechamento: number = 0
): boolean {
  if (aplicarFaturaDoArquivo(transacoes, faturaIndicada)) return true
  const inferida = inferirFaturaPelasParcelas(transacoes, diaVencimento, ajusteFechamento)
  if (!aplicarFaturaDoArquivo(transacoes, inferida)) return false
  console.log(`[faturaArquivo] fatura ${inferida} inferida pelas parcelas em andamento`)
  return true
}
