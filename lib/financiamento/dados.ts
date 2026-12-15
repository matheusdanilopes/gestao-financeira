/**
 * Conversão entre as linhas do Supabase e os tipos do cálculo do financiamento.
 */

import { CARGA_MONTICELLO, MONTICELLO, VALOR_DEVIDO_CAIXA, type ConfigFinanciamento, type FonteAporte, type FontesMeta } from './contrato'
import type { AporteExtra, PrestacaoRegistrada } from './calculo'

const num = (v: unknown): number | null => (v === null || v === undefined || v === '' ? null : Number(v))
const data = (v: unknown): string | null => (v ? String(v).slice(0, 10) : null)

export const FONTES_VALIDAS: FonteAporte[] = ['fgts', 'fgts_esposa', 'reserva', 'outro']

/**
 * Dados fixos do contrato vêm do código (MONTICELLO); do banco só os
 * parâmetros editáveis: TR, seguro, taxa, meta e fontes.
 */
export function configDaLinha(row: Record<string, unknown> | null): ConfigFinanciamento {
  if (!row) return MONTICELLO
  const fontes = (row.fontes && typeof row.fontes === 'object' ? row.fontes : {}) as Partial<FontesMeta>
  return {
    ...MONTICELLO,
    trPadraoMensal: num(row.tr_padrao_mensal) ?? MONTICELLO.trPadraoMensal,
    trAutomatica: row.tr_automatica === undefined || row.tr_automatica === null ? MONTICELLO.trAutomatica : Boolean(row.tr_automatica),
    seguro: num(row.seguro) ?? MONTICELLO.seguro,
    taxaAdministracao: num(row.taxa_administracao) ?? MONTICELLO.taxaAdministracao,
    metaQuitacao: row.meta_quitacao ? String(row.meta_quitacao).slice(0, 7) : null,
    fontes: { ...MONTICELLO.fontes, ...fontes },
  }
}

/**
 * Prestações 15 a 27 do extrato da Caixa (fixas, no código) e prestações
 * futuras com o valor devido já informado pela Caixa (só o total: o resto da
 * linha continua projetado).
 */
export const REGISTRADAS_MONTICELLO: PrestacaoRegistrada[] = [...CARGA_MONTICELLO.map(c => ({
  numero: c.numero,
  vencimento: c.vencimento,
  amortizacaoJuros: c.amortizacaoJuros,
  juros: c.juros ?? null,
  amortizacao: c.amortizacao ?? null,
  seguro: c.seguro,
  taxa: c.taxa,
  correcaoMonetaria: c.correcaoMonetaria ?? null,
  valorDevido: c.valorDevido,
  valorPago: c.valorPago,
  saldoApos: c.saldoApos ?? null,
})), ...Object.entries(VALOR_DEVIDO_CAIXA).map(([numero, v]) => ({
  numero: Number(numero),
  vencimento: v.vencimento,
  amortizacaoJuros: null,
  juros: null,
  amortizacao: null,
  seguro: null,
  taxa: null,
  correcaoMonetaria: null,
  valorDevido: v.valorDevido,
  valorPago: null,
  saldoApos: null,
}))]

export interface AporteRealizado extends AporteExtra {
  id: string
  observacao: string | null
}

export function aporteDaLinha(row: Record<string, unknown>): AporteRealizado {
  return {
    id: String(row.id),
    data: data(row.data)!,
    valor: Number(row.valor),
    fonte: FONTES_VALIDAS.includes(row.fonte as FonteAporte) ? (row.fonte as FonteAporte) : 'outro',
    observacao: (row.observacao as string | null) ?? null,
  }
}

export interface CenarioSalvo {
  id: string
  nome: string
  aportes: AporteExtra[]
  created_at: string
}

export function cenarioDaLinha(row: Record<string, unknown>): CenarioSalvo {
  const p = (row.parametros ?? {}) as { aportes?: unknown }
  const aportes = Array.isArray(p.aportes) ? p.aportes : []
  return {
    id: String(row.id),
    nome: String(row.nome ?? ''),
    aportes: aportes
      .map(a => a as Record<string, unknown>)
      .filter(a => typeof a.data === 'string' && Number(a.valor) > 0)
      .map(a => ({
        data: String(a.data).slice(0, 10),
        valor: Number(a.valor),
        fonte: FONTES_VALIDAS.includes(a.fonte as FonteAporte) ? (a.fonte as FonteAporte) : 'outro',
      })),
    created_at: String(row.created_at ?? ''),
  }
}

/** Valida e normaliza aportes vindos do cliente. */
export function aportesValidos(lista: unknown): AporteExtra[] {
  if (!Array.isArray(lista)) return []
  return lista
    .map(a => a as Record<string, unknown>)
    .map(a => ({
      data: String(a?.data ?? ''),
      valor: Math.round(Number(a?.valor) * 100) / 100,
      fonte: FONTES_VALIDAS.includes(a?.fonte as FonteAporte) ? (a.fonte as FonteAporte) : 'outro' as FonteAporte,
    }))
    .filter(a => /^\d{4}-\d{2}-\d{2}$/.test(a.data) && a.valor > 0)
    .slice(0, 50)
}
