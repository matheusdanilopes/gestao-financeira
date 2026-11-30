/**
 * Índices de correção no SGS do Banco Central (variação mensal em %).
 * INCC-M/FGV: série 7456 · IGP-M/FGV: série 189.
 */

import type { NomeIndice } from './correcao'

export const SERIES_BCB: Record<NomeIndice, number> = {
  'INCC-M': 7456,
  'IGP-M': 189,
}

export interface PontoIndice {
  /** 'YYYY-MM' */
  mes: string
  /** % ao mês */
  variacao: number
}

/** [{ data: '01/09/2026', valor: '0.25' }] → [{ mes: '2026-09', variacao: 0.25 }] */
export function parseSerieBcb(json: unknown): PontoIndice[] {
  if (!Array.isArray(json)) return []
  const out: PontoIndice[] = []
  for (const item of json) {
    const data = String((item as { data?: unknown })?.data ?? '')
    const valor = Number(String((item as { valor?: unknown })?.valor ?? '').replace(',', '.'))
    const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(data)
    if (!m || !Number.isFinite(valor)) continue
    out.push({ mes: `${m[3]}-${m[2]}`, variacao: valor })
  }
  return out
}

function dataBr(iso: string): string {
  const [a, m, d] = iso.split('-')
  return `${d}/${m}/${a}`
}

export async function buscarSerieBcb(indice: NomeIndice, de: string, ate: string): Promise<PontoIndice[]> {
  return buscarSerieSgs(SERIES_BCB[indice], de, ate, indice)
}

/** Série mensal do SGS por código (ex.: 7811 = TR mensal). */
export async function buscarSerieSgs(codigo: number, de: string, ate: string, nome = `série ${codigo}`): Promise<PontoIndice[]> {
  const url = `https://api.bcb.gov.br/dados/serie/bcdata.sgs.${codigo}/dados?formato=json&dataInicial=${dataBr(de)}&dataFinal=${dataBr(ate)}`
  const res = await fetch(url, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(12_000),
    cache: 'no-store',
  })
  if (!res.ok) throw new Error(`Banco Central respondeu ${res.status} para ${nome}`)
  return parseSerieBcb(await res.json())
}
