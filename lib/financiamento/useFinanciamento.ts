'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  historico, mesDe, projetar,
  type LinhaFinanciamento, type PagamentoPrestacao, type PrestacaoRegistrada, type Projecao,
} from './calculo'
import type { ConfigFinanciamento } from './contrato'
import {
  aporteDaLinha, cenarioDaLinha, configDaLinha, prestacaoDaLinha,
  type AporteRealizado, type CenarioSalvo,
} from './dados'
import {
  pagamentosPrestacoes, previstosParaAtualizar, vincularDespesas, type DespesaFinanciamento,
} from './despesas'

interface DadosApi {
  semTabelas?: boolean
  config: Record<string, unknown> | null
  prestacoes: Record<string, unknown>[]
  extras: Record<string, unknown>[]
  cenarios: Record<string, unknown>[]
  despesas: DespesaFinanciamento[]
}

export type StatusPrestacao = 'paga' | 'atrasada' | 'aberta'

export interface PrestacaoTela extends LinhaFinanciamento {
  status: StatusPrestacao
  pagamento: PagamentoPrestacao | null
  despesa: DespesaFinanciamento | null
  registrada: PrestacaoRegistrada | null
  /** Linha do histórico (até a âncora) ou da projeção. */
  realizada: boolean
}

export interface EstadoFinanciamento {
  carregando: boolean
  erro: string | null
  semTabelas: boolean
  config: ConfigFinanciamento
  registradas: PrestacaoRegistrada[]
  extras: AporteRealizado[]
  cenarios: CenarioSalvo[]
  projecao: Projecao
  /** Histórico + projeção, com status de pagamento. */
  prestacoes: PrestacaoTela[]
  atrasadas: PrestacaoTela[]
  proxima: PrestacaoTela | null
  /** Juros e amortização das prestações já pagas desde o início do histórico. */
  /** Saldo depois da última prestação paga (estimado se ela for projetada). */
  saldoAtual: { valor: number; numero: number; vencimento: string; estimado: boolean }
  /** Prestações ainda não pagas até a quitação e os juros delas. */
  mesesRestantes: number
  jurosAPagar: number
  jurosPagos: number
  amortizadoHistorico: number
  inicioHistorico: number | null
  recarregar: () => Promise<void>
}

export function useFinanciamento(hoje: string): EstadoFinanciamento {
  const [dados, setDados] = useState<DadosApi | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const ultimaSincronizacao = useRef('')

  const recarregar = useCallback(async () => {
    try {
      const res = await fetch('/api/financiamento', { credentials: 'include', cache: 'no-store' })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error ?? 'Falha ao carregar')
      setDados(json)
      setErro(null)
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Falha ao carregar')
    }
  }, [])

  useEffect(() => { recarregar() }, [recarregar])

  const config = useMemo(() => configDaLinha(dados?.config ?? null), [dados])
  const registradas = useMemo(() => (dados?.prestacoes ?? []).map(prestacaoDaLinha), [dados])
  const extras = useMemo(() => (dados?.extras ?? []).map(aporteDaLinha), [dados])
  const cenarios = useMemo(() => (dados?.cenarios ?? []).map(cenarioDaLinha), [dados])

  const projecao = useMemo(() => projetar({ config, registradas, extras }), [config, registradas, extras])
  const hist = useMemo(() => historico(config, registradas), [config, registradas])

  const vinculo = useMemo(() => vincularDespesas(config, dados?.despesas ?? []), [config, dados])
  const pagamentos = useMemo(() => pagamentosPrestacoes(vinculo, registradas), [vinculo, registradas])

  const prestacoes = useMemo(() => {
    const porNumero = new Map(registradas.map(r => [r.numero, r]))
    const montar = (l: LinhaFinanciamento, realizada: boolean): PrestacaoTela => {
      const pagamento = pagamentos.get(l.numero) ?? null
      const status: StatusPrestacao = pagamento ? 'paga' : l.vencimento < hoje ? 'atrasada' : 'aberta'
      return { ...l, status, pagamento, despesa: vinculo.get(l.numero) ?? null, registrada: porNumero.get(l.numero) ?? null, realizada }
    }
    return [...hist.map(l => montar(l, true)), ...projecao.linhas.map(l => montar(l, false))]
  }, [hist, projecao, pagamentos, vinculo, registradas, hoje])

  const atrasadas = prestacoes.filter(p => p.status === 'atrasada')
  const proxima = prestacoes.find(p => p.status !== 'paga') ?? null
  // Paga = histórico do extrato ou prestação projetada com a despesa paga.
  const pagas = prestacoes.filter(p => p.realizada || p.status === 'paga')
  const ultimaPaga = pagas.at(-1)
  const saldoAtual = ultimaPaga
    ? { valor: ultimaPaga.saldoFinal, numero: ultimaPaga.numero, vencimento: ultimaPaga.vencimento, estimado: !ultimaPaga.realizada }
    : { valor: projecao.ancora.saldoApos, numero: projecao.ancora.numero, vencimento: projecao.ancora.vencimento, estimado: false }
  const abertas = projecao.linhas.filter(l => l.numero > saldoAtual.numero)
  const mesesRestantes = abertas.length
  const jurosAPagar = abertas.reduce((s, l) => s + l.juros, 0)
  const jurosPagos = pagas.reduce((s, p) => s + p.juros, 0)
  const amortizadoHistorico = pagas.reduce((s, p) => s + p.amortizacao, 0)

  // Valor previsto das despesas Monticello em aberto = prestação projetada.
  useEffect(() => {
    if (!dados || dados.semTabelas) return
    const itens = previstosParaAtualizar(projecao.linhas, vinculo)
    const assinatura = JSON.stringify(itens)
    if (itens.length === 0 || assinatura === ultimaSincronizacao.current) return
    ultimaSincronizacao.current = assinatura
    fetch('/api/financiamento/previstos', {
      method: 'PUT', credentials: 'include', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ itens }),
    })
      .then(res => (res.ok ? recarregar() : null))
      .catch(() => {})
  }, [dados, projecao, vinculo, recarregar])

  return {
    carregando: !dados && !erro,
    erro,
    semTabelas: Boolean(dados?.semTabelas),
    config,
    registradas,
    extras,
    cenarios,
    projecao,
    prestacoes,
    atrasadas,
    proxima,
    saldoAtual,
    mesesRestantes,
    jurosAPagar,
    jurosPagos,
    amortizadoHistorico,
    inicioHistorico: hist[0]?.numero ?? null,
    recarregar,
  }
}

export { mesDe }
