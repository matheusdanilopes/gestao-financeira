/**
 * Conversão entre as linhas do Supabase e os tipos do cálculo do financiamento.
 */

import { MONTICELLO, type ConfigFinanciamento, type FonteAporte, type FontesMeta } from './contrato'
import type { AporteExtra, PrestacaoRegistrada } from './calculo'

const num = (v: unknown): number | null => (v === null || v === undefined || v === '' ? null : Number(v))
const data = (v: unknown): string | null => (v ? String(v).slice(0, 10) : null)

export const FONTES_VALIDAS: FonteAporte[] = ['fgts', 'fgts_esposa', 'reserva', 'outro']

export function configDaLinha(row: Record<string, unknown> | null): ConfigFinanciamento {
  if (!row) return MONTICELLO
  const fontes = (row.fontes && typeof row.fontes === 'object' ? row.fontes : {}) as Partial<FontesMeta>
  return {
    ...MONTICELLO,
    id: String(row.id ?? MONTICELLO.id),
    nome: String(row.nome ?? MONTICELLO.nome),
    credor: String(row.credor ?? MONTICELLO.credor),
    contrato: String(row.contrato ?? MONTICELLO.contrato),
    valorFinanciado: num(row.valor_financiado) ?? MONTICELLO.valorFinanciado,
    prazoMeses: num(row.prazo_meses) ?? MONTICELLO.prazoMeses,
    jurosAA: num(row.juros_nominais_aa) ?? MONTICELLO.jurosAA,
    diaVencimento: num(row.dia_vencimento) ?? MONTICELLO.diaVencimento,
    trPadraoMensal: num(row.tr_padrao_mensal) ?? MONTICELLO.trPadraoMensal,
    trAutomatica: row.tr_automatica === undefined || row.tr_automatica === null ? MONTICELLO.trAutomatica : Boolean(row.tr_automatica),
    seguro: num(row.seguro) ?? MONTICELLO.seguro,
    taxaAdministracao: num(row.taxa_administracao) ?? MONTICELLO.taxaAdministracao,
    ancora: {
      numero: num(row.numero_prestacao_inicial) ?? MONTICELLO.ancora.numero,
      vencimento: data(row.data_saldo_inicial) ?? MONTICELLO.ancora.vencimento,
      amortizacaoJuros: num(row.amortizacao_juros_inicial) ?? MONTICELLO.ancora.amortizacaoJuros,
      saldoApos: num(row.saldo_inicial) ?? MONTICELLO.ancora.saldoApos,
    },
    metaQuitacao: row.meta_quitacao ? String(row.meta_quitacao).slice(0, 7) : null,
    fontes: { ...MONTICELLO.fontes, ...fontes },
  }
}

export function prestacaoDaLinha(row: Record<string, unknown>): PrestacaoRegistrada {
  return {
    numero: Number(row.numero),
    vencimento: data(row.vencimento)!,
    amortizacaoJuros: num(row.amortizacao_juros),
    juros: num(row.juros),
    amortizacao: num(row.amortizacao),
    seguro: num(row.seguro),
    taxa: num(row.taxa),
    correcaoMonetaria: num(row.correcao_monetaria),
    trMes: num(row.tr_mes),
    valorDevido: num(row.valor_devido),
    valorPago: num(row.valor_pago),
    dataPagamento: data(row.data_pagamento),
    saldoApos: num(row.saldo_devedor_apos),
    origem: row.origem === 'extrato' ? 'extrato' : 'manual',
  }
}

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
