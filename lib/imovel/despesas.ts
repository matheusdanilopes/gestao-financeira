/**
 * Ligação entre as parcelas do contrato e a despesa "Giardini" em
 * Finanças → Despesas (tabela `planejamento`).
 *
 * As despesas são a fonte do pagamento: uma parcela está paga quando a
 * despesa ligada a ela está paga, pelo valor real informado ali.
 *
 * Convenção das despesas: o mês de referência é o anterior ao do vencimento
 * (a despesa de ago/26 vence em 10/09/26). Por isso a ligação é feita pela
 * data de vencimento, e não pelo mês de referência.
 */

import type { ParcelaContrato, TipoParcela } from './contrato'
import type { PagamentoImovel, ParcelaCalculada } from './correcao'
import { mesDe, somarMeses } from './correcao'

/** Filtro (ilike) do nome das despesas do apartamento. */
export const FILTRO_DESPESA_GIARDINI = '%giardini%'
export const NOME_DESPESA_GIARDINI = 'Prestação Giardini'

export interface DespesaGiardini {
  id: string
  item: string
  mes_referencia: string
  categoria: string
  responsavel: string
  valor_previsto: number
  valor_real: number | null
  pago: boolean
  data_pagamento: string | null
  data_vencimento: string | null
}

export function normalizarDespesa(row: Record<string, unknown>): DespesaGiardini {
  const num = (v: unknown) => (v === null || v === undefined || v === '' ? null : Number(v))
  return {
    id: String(row.id),
    item: String(row.item ?? ''),
    mes_referencia: String(row.mes_referencia ?? '').slice(0, 10),
    categoria: String(row.categoria ?? ''),
    responsavel: String(row.responsavel ?? ''),
    valor_previsto: num(row.valor_previsto) ?? 0,
    valor_real: num(row.valor_real),
    pago: Boolean(row.pago),
    data_pagamento: row.data_pagamento ? String(row.data_pagamento).slice(0, 10) : null,
    data_vencimento: row.data_vencimento ? String(row.data_vencimento).slice(0, 10) : null,
  }
}

/** Vencimento da despesa; sem data, assume o mês seguinte ao de referência. */
export function vencimentoDaDespesa(d: DespesaGiardini): string {
  if (d.data_vencimento) return d.data_vencimento
  return `${somarMeses(mesDe(d.mes_referencia), 1)}-10`
}

/** Tipo de parcela indicado no nome da despesa ("… Balão 1/3", "… Entrada"). */
export function tipoPeloNome(item: string): TipoParcela | null {
  const n = item.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  if (n.includes('balao') || n.includes('intermediaria')) return 'balao'
  if (n.includes('entrada')) return 'entrada'
  if (n.includes('chave')) return 'chaves'
  return null
}

/**
 * Liga cada despesa a uma parcela: primeiro pela data de vencimento exata,
 * depois pelo mês do vencimento (preferindo o tipo indicado no nome; sem
 * indicação, a mensal). Cada parcela recebe no máximo uma despesa.
 */
export function vincularDespesas(parcelas: ParcelaContrato[], despesas: DespesaGiardini[]): Map<string, DespesaGiardini> {
  const vinculo = new Map<string, DespesaGiardini>()
  const restantes: DespesaGiardini[] = []
  const ordenadas = [...despesas].sort((a, b) => vencimentoDaDespesa(a).localeCompare(vencimentoDaDespesa(b)))

  for (const d of ordenadas) {
    const venc = vencimentoDaDespesa(d)
    const tipo = tipoPeloNome(d.item)
    const exata = parcelas.find(p => p.vencimento === venc && !vinculo.has(p.id) && (!tipo || p.tipo === tipo))
    if (exata) vinculo.set(exata.id, d)
    else restantes.push(d)
  }

  for (const d of restantes) {
    const mes = mesDe(vencimentoDaDespesa(d))
    const candidatas = parcelas.filter(p => mesDe(p.vencimento) === mes && !vinculo.has(p.id))
    const tipo = tipoPeloNome(d.item) ?? 'mensal'
    const escolhida = candidatas.find(p => p.tipo === tipo) ?? (candidatas.length === 1 ? candidatas[0] : undefined)
    if (escolhida) vinculo.set(escolhida.id, d)
  }

  return vinculo
}

/** Pagamentos das parcelas a partir das despesas pagas. */
export function pagamentosDasDespesas(vinculo: Map<string, DespesaGiardini>): PagamentoImovel[] {
  const out: PagamentoImovel[] = []
  for (const [parcelaId, d] of vinculo) {
    if (!d.pago) continue
    out.push({
      parcelaId,
      dataPagamento: d.data_pagamento ?? vencimentoDaDespesa(d),
      valorPago: d.valor_real ?? d.valor_previsto,
      valorEncargos: 0,
    })
  }
  return out
}

/** Mês de referência de uma nova despesa: o anterior ao do vencimento. */
export function mesReferenciaPara(vencimento: string): string {
  return `${somarMeses(mesDe(vencimento), -1)}-01`
}

/** Nome da despesa criada pela tela do apartamento. */
export function nomeDespesaPara(parcela: ParcelaContrato): string {
  return parcela.tipo === 'mensal' ? NOME_DESPESA_GIARDINI : `${NOME_DESPESA_GIARDINI} – ${parcela.rotulo}`
}

/**
 * Despesas em aberto cujo valor previsto difere do valor corrigido estimado
 * da parcela ligada (diferença de pelo menos 1 centavo).
 */
export function previstosParaAtualizar(
  parcelas: ParcelaCalculada[],
  vinculo: Map<string, DespesaGiardini>,
): { id: string; valor: number }[] {
  const out: { id: string; valor: number }[] = []
  for (const p of parcelas) {
    const d = vinculo.get(p.id)
    if (!d || d.pago) continue
    if (Math.abs(d.valor_previsto - p.valorCorrigido) >= 0.01) out.push({ id: d.id, valor: p.valorCorrigido })
  }
  return out
}
