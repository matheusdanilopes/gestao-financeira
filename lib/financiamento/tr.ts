/**
 * TR mensal do Banco Central (SGS 7811). O valor de um mês cobre o período do
 * dia 1º daquele mês ao dia 1º do seguinte: a TR de nov/26 corrige o saldo na
 * prestação que vence em 01/12/26.
 */

import { somarMeses } from '@/lib/imovel/correcao'

export const SERIE_TR = 7811

export interface LinhaTr {
  /** 'YYYY-MM' — início do período da TR. */
  mes: string
  /** % ao mês (0.12 = 0,12%). */
  tr: number
  fonte: 'bcb' | 'manual'
  updated_at: string
}

/** Mês da prestação ('YYYY-MM') → TR aplicada nela (decimal). */
export function trPorMesPrestacao(linhas: LinhaTr[]): Record<string, number> {
  const out: Record<string, number> = {}
  for (const l of linhas) out[somarMeses(l.mes, 1)] = l.tr / 100
  return out
}

/** Média geométrica mensal dos últimos 12 meses publicados (decimal), ou null sem dados. */
export function mediaTr12(linhas: LinhaTr[]): { media: number; meses: number; ultimoMes: string } | null {
  const ultimos = [...linhas].sort((a, b) => a.mes.localeCompare(b.mes)).slice(-12)
  if (ultimos.length === 0) return null
  const fator = ultimos.reduce((f, l) => f * (1 + l.tr / 100), 1)
  return { media: Math.pow(fator, 1 / ultimos.length) - 1, meses: ultimos.length, ultimoMes: ultimos.at(-1)!.mes }
}
