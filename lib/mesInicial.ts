import { ehLinhaDeReceita, tipoCartaoPorItem } from '@/lib/tipoCartao'

export interface LinhaPagamento {
  item: string | null
  valor_previsto: number | null
  valor_real?: number | null
  pago: boolean | null
}

const linhasDaFaturaPrincipal = (linhas: LinhaPagamento[]) =>
  linhas.filter(p => tipoCartaoPorItem(p.item) === 'principal' && Number(p.valor_previsto ?? 0) > 0)

/**
 * A fatura do NuBank do mês está paga quando todas as despesas do cartão principal
 * (com valor previsto) foram marcadas como pagas na tela de Despesas.
 */
export function faturaPrincipalPaga(linhas: LinhaPagamento[]): boolean {
  const fatura = linhasDaFaturaPrincipal(linhas)
  return fatura.length > 0 && fatura.every(p => p.pago === true)
}

/**
 * O app deve abrir no mês seguinte? Sim, assim que a fatura do NuBank do mês é paga,
 * mesmo com outras contas em aberto. Num mês sem fatura cadastrada vale a regra
 * geral: 90% do valor das despesas já pago.
 */
export function abrirNoProximoMes(linhas: LinhaPagamento[]): boolean {
  if (linhasDaFaturaPrincipal(linhas).length > 0) return faturaPrincipalPaga(linhas)

  const despesas = linhas.filter(p => !ehLinhaDeReceita(p.item))
  const total = despesas.reduce((acc, p) => acc + (p.valor_previsto || 0), 0)
  if (total === 0) return false
  const pago = despesas
    .filter(p => p.pago)
    .reduce((acc, p) => acc + (p.valor_real ?? p.valor_previsto ?? 0), 0)
  return pago / total >= 0.9
}
