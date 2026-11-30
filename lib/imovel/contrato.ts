/**
 * Cronograma contratual do apartamento (Compromisso de Venda e Compra —
 * Giardini, unidade 303, assinado em 17/08/2026).
 *
 * Os valores são os NOMINAIS do contrato (Quadro Resumo, item C). A correção
 * monetária é aplicada por lib/imovel/correcao.ts.
 */

export type TipoParcela = 'entrada' | 'mensal' | 'balao' | 'chaves'

export interface ParcelaContrato {
  /** Identificador estável (gravado em imovel_pagamentos.parcela_id). */
  id: string
  tipo: TipoParcela
  rotulo: string
  /** 'YYYY-MM-DD' */
  vencimento: string
  /** Valor nominal do contrato. */
  valor: number
  /** Entrada não é corrigida (C1); mensais, balões e saldo chaves são (C2/C3). */
  corrigida: boolean
}

export interface ContratoImovel {
  id: string
  nome: string
  descricao: string
  precoTotal: number
  /** 'YYYY-MM-DD' — início do reajuste (cláusula 2.2). */
  assinatura: string
  /** Índice do 2º mês anterior ao do vencimento (cláusula 2.7.1). */
  defasagemMeses: number
  /** Juros remuneratórios após o Habite-se (Item D): 1% a.m. */
  jurosPosHabiteSe: number
  /** Prazo para quitar o saldo após o Habite-se (Quadro Resumo C). */
  diasQuitacaoPosHabiteSe: number
  parcelas: ParcelaContrato[]
}

const pad = (n: number) => String(n).padStart(2, '0')

function mensais(inicio: { ano: number; mes: number }, quantidade: number, valor: number, offset: number, total: number): ParcelaContrato[] {
  return Array.from({ length: quantidade }, (_, i) => {
    const m0 = inicio.mes - 1 + i
    const ano = inicio.ano + Math.floor(m0 / 12)
    const mes = (m0 % 12) + 1
    const n = offset + i + 1
    return {
      id: `M${pad(n)}`,
      tipo: 'mensal' as const,
      rotulo: `Mensal ${n}/${total}`,
      vencimento: `${ano}-${pad(mes)}-10`,
      valor,
      corrigida: true,
    }
  })
}

export const CONTRATO_GIARDINI_303: ContratoImovel = {
  id: 'giardini-303',
  nome: 'Giardini 303',
  descricao: '1 suíte + 2 quartos · 76,88 m² · vaga 27',
  precoTotal: 779185,
  assinatura: '2026-08-17',
  defasagemMeses: 2,
  jurosPosHabiteSe: 0.01,
  diasQuitacaoPosHabiteSe: 90,
  parcelas: ([
    { id: 'E1', tipo: 'entrada', rotulo: 'Entrada', vencimento: '2026-08-19', valor: 50647.03, corrigida: false },
    ...mensais({ ano: 2026, mes: 9 }, 10, 2000, 0, 33),
    ...mensais({ ano: 2027, mes: 7 }, 23, 3500, 10, 33),
    { id: 'B1', tipo: 'balao', rotulo: 'Balão 1/3', vencimento: '2027-04-25', valor: 28000, corrigida: true },
    { id: 'B2', tipo: 'balao', rotulo: 'Balão 2/3', vencimento: '2028-04-25', valor: 28000, corrigida: true },
    { id: 'B3', tipo: 'balao', rotulo: 'Balão 3/3', vencimento: '2029-04-25', valor: 28000, corrigida: true },
    { id: 'C1', tipo: 'chaves', rotulo: 'Saldo chaves', vencimento: '2029-05-10', valor: 544037.98, corrigida: true },
  ] satisfies ParcelaContrato[]).sort((a, b) => a.vencimento.localeCompare(b.vencimento)),
}

export const TIPO_PARCELA_LABEL: Record<TipoParcela, string> = {
  entrada: 'Entrada',
  mensal: 'Mensal',
  balao: 'Balão',
  chaves: 'Chaves',
}
