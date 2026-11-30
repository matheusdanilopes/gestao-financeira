/**
 * Planejamento informativo dos balões: valores previstos lançados pelo
 * usuário (13º, bônus, reserva…) e quanto ainda falta para o valor corrigido.
 */

import { mesDe } from './correcao'

export interface ItemPlanoBalao {
  id: string
  parcelaId: string
  descricao: string
  valor: number
  /** 'YYYY-MM' ou null (sem mês definido) */
  mes: string | null
}

export interface ResumoPlanoBalao {
  valorBalao: number
  planejado: number
  /** Quanto ainda falta planejar (0 se já coberto). */
  restante: number
  /** Quanto o planejado passa do valor do balão. */
  excedente: number
  /** 0 a 1 */
  cobertura: number
  /** Meses entre o mês atual (exclusive) e o do vencimento (inclusive). */
  mesesAteVencimento: number
  /** Quanto guardar por mês para cobrir o restante até o vencimento. */
  porMes: number | null
  /** Itens com mês depois do vencimento (não chegam a tempo). */
  depoisDoVencimento: ItemPlanoBalao[]
}

export function diferencaMeses(de: string, ate: string): number {
  const [a1, m1] = de.split('-').map(Number)
  const [a2, m2] = ate.split('-').map(Number)
  return (a2 * 12 + m2) - (a1 * 12 + m1)
}

const round2 = (v: number) => Math.round(v * 100) / 100

export function resumirPlanoBalao(valorBalao: number, vencimento: string, itens: ItemPlanoBalao[], hoje: string): ResumoPlanoBalao {
  const mesVenc = mesDe(vencimento)
  const depoisDoVencimento = itens.filter(i => i.mes !== null && i.mes > mesVenc)
  const planejado = round2(itens.filter(i => !depoisDoVencimento.includes(i)).reduce((s, i) => s + i.valor, 0))
  const restante = round2(Math.max(0, valorBalao - planejado))
  const excedente = round2(Math.max(0, planejado - valorBalao))
  const mesesAteVencimento = Math.max(0, diferencaMeses(mesDe(hoje), mesVenc))
  return {
    valorBalao,
    planejado,
    restante,
    excedente,
    cobertura: valorBalao > 0 ? Math.min(1, planejado / valorBalao) : 0,
    mesesAteVencimento,
    porMes: restante > 0 && mesesAteVencimento > 0 ? round2(restante / mesesAteVencimento) : null,
    depoisDoVencimento,
  }
}
