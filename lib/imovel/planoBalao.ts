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
  /** 'investimento' quando vem de um aporte (não pode ser removido aqui). */
  origem?: 'manual' | 'investimento'
}

/** Investimentos cujo nome contém isto viram valor planejado dos balões. */
export const TERMO_INVESTIMENTO_BALAO = 'giardini'

export function investimentoVaiParaBalao(descricao: string): boolean {
  return descricao.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().includes(TERMO_INVESTIMENTO_BALAO)
}

export interface AporteBalao {
  id: string
  investimento: string
  valor: number
  /** 'YYYY-MM-DD' */
  data: string
  observacao: string | null
}

export interface BalaoAlvo {
  id: string
  vencimento: string
  /** Data em que o balão foi pago, se já foi. */
  dataPagamento: string | null
  /** Valor do balão (corrigido, ou o pago). */
  valor: number
}

/** Balões que ainda podiam receber um aporte feito nesta data, do mais próximo ao mais distante. */
function baloesElegiveis(data: string, baloes: BalaoAlvo[]): BalaoAlvo[] {
  return [...baloes]
    .sort((a, b) => a.vencimento.localeCompare(b.vencimento))
    .filter(b => b.dataPagamento ? data <= b.dataPagamento : data <= b.vencimento)
}

/**
 * Balão que recebe um aporte: o próximo a vencer depois da data do aporte
 * que ainda não está 100% planejado. Um balão já pago só recebe aportes feitos
 * até a data do pagamento. Se todos estiverem cobertos, fica no mais próximo.
 */
export function balaoDoAporte(data: string, baloes: BalaoAlvo[], planejado: Record<string, number> = {}): string | null {
  const elegiveis = baloesElegiveis(data, baloes)
  const alvo = elegiveis.find(b => (planejado[b.id] ?? 0) < b.valor - 0.005) ?? elegiveis[0]
  return alvo?.id ?? null
}

/**
 * Converte os aportes em itens planejados, já no balão de cada um.
 * `manuais` são os valores lançados à mão, que contam para saber se o balão já está coberto.
 */
export function itensDosAportes(aportes: AporteBalao[], baloes: BalaoAlvo[], manuais: ItemPlanoBalao[] = []): ItemPlanoBalao[] {
  const planejado: Record<string, number> = {}
  for (const b of baloes) {
    const mesVenc = mesDe(b.vencimento)
    planejado[b.id] = manuais
      .filter(i => i.parcelaId === b.id && (i.mes === null || i.mes <= mesVenc))
      .reduce((s, i) => s + i.valor, 0)
  }

  const itens: ItemPlanoBalao[] = []
  const ordenados = [...aportes].sort((a, b) => a.data.localeCompare(b.data) || a.id.localeCompare(b.id))
  for (const a of ordenados) {
    if (!(a.valor > 0)) continue
    const parcelaId = balaoDoAporte(a.data, baloes, planejado)
    if (!parcelaId) continue
    planejado[parcelaId] += a.valor
    itens.push({
      id: `aporte:${a.id}`,
      parcelaId,
      descricao: a.observacao ? `Aporte ${a.investimento} · ${a.observacao}` : `Aporte ${a.investimento}`,
      valor: a.valor,
      mes: a.data.slice(0, 7),
      origem: 'investimento',
    })
  }
  return itens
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
