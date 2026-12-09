/**
 * Acompanhamento CDI × INCC-M.
 *
 * Os dois vêm do SGS do Banco Central como variação mensal em %:
 * CDI acumulado no mês (série 4391) e INCC-M/FGV (série 7456). O alerta
 * compara o último mês em que os dois foram divulgados: INCC-M acima do CDI
 * quer dizer que a obra encareceu mais do que o dinheiro rendeu no CDI.
 *
 * Sem dependências de servidor: o gráfico do Dashboard também importa isto.
 */

import type { PontoIndice } from '@/lib/imovel/bcb'

export const SERIE_CDI_MENSAL = 4391
export const SERIE_INCC_M = 7456

/** Janela do alerta e período padrão do gráfico do Resumo. */
export const MESES_COMPARATIVO = 6

/** Períodos do seletor do gráfico (em meses) — a API devolve o maior. */
export const PERIODOS_GRAFICO = [
  { meses: 6, rotulo: '6M' },
  { meses: 12, rotulo: '1A' },
  { meses: 24, rotulo: '2A' },
  { meses: 60, rotulo: '5A' },
] as const
export const MESES_HISTORICO_GRAFICO = 60

export interface PontoComparativo {
  /** 'YYYY-MM' */
  mes: string
  /** % ao mês */
  cdi: number
  /** % ao mês */
  incc: number
}

export interface ComparativoCdiIncc {
  pontos: PontoComparativo[]
  /** Último mês com os dois índices — o que decide o alerta. */
  ultimo: PontoComparativo | null
  inccAcima: boolean
  /** Acumulado composto da janela, em %. */
  acumulado: { cdi: number; incc: number } | null
}

/**
 * Junta as séries pelo mês e devolve os `meses` mais recentes em que os dois
 * índices existem (o INCC-M sai antes do CDI fechado do mês, então o mês
 * corrente costuma ficar de fora até o CDI fechar).
 */
export function montarComparativo(
  cdi: PontoIndice[],
  incc: PontoIndice[],
  meses = MESES_COMPARATIVO
): ComparativoCdiIncc {
  const cdiPorMes = new Map(cdi.map(p => [p.mes, p.variacao]))
  const pontos = incc
    .filter(p => cdiPorMes.has(p.mes))
    .map(p => ({ mes: p.mes, cdi: cdiPorMes.get(p.mes)!, incc: p.variacao }))
    .sort((a, b) => a.mes.localeCompare(b.mes))
    // Duplicatas do mesmo mês: fica a última.
    .filter((p, i, arr) => arr[i + 1]?.mes !== p.mes)
    .slice(-meses)

  const ultimo = pontos.at(-1) ?? null
  return {
    pontos,
    ultimo,
    inccAcima: ultimo !== null && inccAcimaDoCdi(ultimo),
    acumulado: pontos.length
      ? { cdi: acumular(pontos.map(p => p.cdi)), incc: acumular(pontos.map(p => p.incc)) }
      : null,
  }
}

export function inccAcimaDoCdi(p: PontoComparativo): boolean {
  // Arredonda a 2 casas (como os índices são divulgados) para não alertar por ruído.
  return Math.round(p.incc * 100) > Math.round(p.cdi * 100)
}

/** Variações mensais em % → acumulado composto em %. */
export function acumular(variacoes: number[]): number {
  const fator = variacoes.reduce((f, v) => f * (1 + v / 100), 1)
  return Math.round((fator - 1) * 10000) / 100
}

/** Variações mensais em % → acumulado composto mês a mês, em %. */
export function serieAcumulada(variacoes: number[]): number[] {
  let fator = 1
  return variacoes.map(v => {
    fator *= 1 + v / 100
    return Math.round((fator - 1) * 10000) / 100
  })
}

const NOMES_MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']

/** '2026-09' → 'set/26' */
export function rotuloMes(mes: string): string {
  const [a, m] = mes.split('-')
  return `${NOMES_MES[Number(m) - 1] ?? m}/${a.slice(2)}`
}

/** 0.4567 → '0,46%' */
export function formatarPct(v: number): string {
  return `${v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`
}

/** Texto do alerta (sino, push e Telegram). */
export function textoAlerta(p: PontoComparativo): { titulo: string; corpo: string; resumo: string } {
  const diferenca = Math.round((p.incc - p.cdi) * 100) / 100
  return {
    titulo: `📈 INCC-M acima do CDI em ${rotuloMes(p.mes)}`,
    resumo: `INCC-M ${formatarPct(p.incc)} × CDI ${formatarPct(p.cdi)} em ${rotuloMes(p.mes)}`,
    corpo: `INCC-M ${formatarPct(p.incc)} × CDI ${formatarPct(p.cdi)} no mês (${diferenca.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} p.p. acima). O custo da construção subiu mais do que o CDI rendeu.`,
  }
}
