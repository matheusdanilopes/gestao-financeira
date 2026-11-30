/**
 * Ligação entre as prestações do financiamento e a despesa "Prestação
 * Monticello" em Finanças → Despesas (tabela `planejamento`), no mesmo padrão
 * do Giardini: a despesa é a fonte do pagamento (valor real e data).
 *
 * Convenção das despesas: o mês de referência é o anterior ao do vencimento
 * (a despesa de nov/26 vence em 01/12/26). A ligação usa o mês do vencimento.
 */

import { normalizarDespesa, type DespesaGiardini } from '@/lib/imovel/despesas'
import type { ConfigFinanciamento } from './contrato'
import { mesDe, numeroDoMes, somarMeses, type LinhaFinanciamento, type PagamentoPrestacao } from './calculo'

/** Filtro (ilike) do nome das despesas do financiamento. */
export const FILTRO_DESPESA_MONTICELLO = '%monticello%'
export const NOME_DESPESA_MONTICELLO = 'Prestação Monticello'

export type DespesaFinanciamento = DespesaGiardini
export { normalizarDespesa }

/** Mês do vencimento da despesa; sem data, o mês seguinte ao de referência. */
export function mesVencimentoDespesa(d: DespesaFinanciamento): string {
  if (d.data_vencimento) return mesDe(d.data_vencimento)
  return somarMeses(mesDe(d.mes_referencia), 1)
}

/** Prestação → despesa (uma por prestação; a primeira do mês vence). */
export function vincularDespesas(config: ConfigFinanciamento, despesas: DespesaFinanciamento[]): Map<number, DespesaFinanciamento> {
  const out = new Map<number, DespesaFinanciamento>()
  const ordenadas = [...despesas].sort((a, b) => mesVencimentoDespesa(a).localeCompare(mesVencimentoDespesa(b)))
  for (const d of ordenadas) {
    const n = numeroDoMes(config, mesVencimentoDespesa(d))
    if (n >= 1 && !out.has(n)) out.set(n, d)
  }
  return out
}

/** Pagamentos das prestações: a despesa paga manda; sem ela, o valor do extrato. */
export function pagamentosPrestacoes(
  vinculo: Map<number, DespesaFinanciamento>,
  extrato: { numero: number; valorPago: number | null; dataPagamento: string | null; vencimento: string }[],
): Map<number, PagamentoPrestacao> {
  const out = new Map<number, PagamentoPrestacao>()
  for (const r of extrato) {
    if (r.valorPago !== null && r.valorPago > 0) {
      out.set(r.numero, { valor: r.valorPago, data: r.dataPagamento ?? r.vencimento, fonte: 'extrato' })
    }
  }
  for (const [n, d] of vinculo) {
    if (!d.pago) continue
    out.set(n, {
      valor: d.valor_real ?? d.valor_previsto,
      data: d.data_pagamento ?? d.data_vencimento ?? `${mesVencimentoDespesa(d)}-01`,
      fonte: 'despesa',
    })
  }
  return out
}

/** Mês de referência da despesa de uma prestação: o anterior ao do vencimento. */
export function mesReferenciaPara(vencimento: string): string {
  return `${somarMeses(mesDe(vencimento), -1)}-01`
}

/** Despesas em aberto cujo previsto difere da prestação projetada (≥ 1 centavo). */
export function previstosParaAtualizar(
  linhas: LinhaFinanciamento[],
  vinculo: Map<number, DespesaFinanciamento>,
): { id: string; valor: number }[] {
  const out: { id: string; valor: number }[] = []
  for (const l of linhas) {
    const d = vinculo.get(l.numero)
    if (!d || d.pago) continue
    if (Math.abs(d.valor_previsto - l.total) >= 0.01) out.push({ id: d.id, valor: l.total })
  }
  return out
}
