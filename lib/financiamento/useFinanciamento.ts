'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  historico, mesDe, projetar,
  type LinhaFinanciamento, type PagamentoPrestacao, type PrestacaoRegistrada, type Projecao,
} from './calculo'
import type { ConfigFinanciamento } from './contrato'
import {
  REGISTRADAS_MONTICELLO, aporteDaLinha, cenarioDaLinha, configDaLinha,
  type AporteRealizado, type CenarioSalvo,
} from './dados'
import {
  pagamentosPrestacoes, previstosParaAtualizar, vincularDespesas, type DespesaFinanciamento,
} from './despesas'
import { fgtsDaLinha, fgtsPorParcela, valorAPagar, type FgtsParcela } from './fgts'
import { mediaTr12, trPorMesPrestacao, type LinhaTr } from './tr'

/** Reconsulta a TR no Banco Central se a última atualização tiver mais que isso. */
const INTERVALO_TR_MS = 12 * 60 * 60 * 1000

export interface InfoTr {
  /** Média dos últimos 12 meses publicados (decimal), null sem dados. */
  media12: number | null
  mesesMedia: number
  /** 'YYYY-MM' da última TR publicada. */
  ultimoMes: string | null
  /** ISO da última consulta ao Banco Central. */
  ultimaAtualizacao: string | null
  /** TR padrão em uso na projeção (decimal). */
  padraoEmUso: number
  automatica: boolean
  /** Valor manual gravado (decimal). */
  manual: number
  atualizando: boolean
  erro: string | null
  semTabela: boolean
}

interface DadosApi {
  semTabelas?: boolean
  config: Record<string, unknown> | null
  extras: Record<string, unknown>[]
  cenarios: Record<string, unknown>[]
  tr?: { mes: string; tr: number | string; updated_at: string }[]
  trSemTabela?: boolean
  fgts?: Record<string, unknown>[]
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
  /** Valor da parcela: devido informado pela Caixa ou o total calculado. */
  parcela: number
  /** FGTS usado para pagar a parcela (não abate o saldo). */
  fgts: FgtsParcela | null
  /** parcela − FGTS. */
  aPagar: number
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
  tr: InfoTr
  atualizarTr: () => Promise<void>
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

  const [trAtualizando, setTrAtualizando] = useState(false)
  const [trErro, setTrErro] = useState<string | null>(null)
  const autoTr = useRef(false)

  const atualizarTr = useCallback(async () => {
    setTrAtualizando(true)
    setTrErro(null)
    try {
      const res = await fetch('/api/financiamento/tr', { method: 'POST', credentials: 'include' })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.error ?? 'Falha ao consultar o Banco Central')
      await recarregar()
    } catch (e) {
      setTrErro(e instanceof Error ? e.message : 'Falha ao consultar o Banco Central')
    } finally {
      setTrAtualizando(false)
    }
  }, [recarregar])

  useEffect(() => { recarregar() }, [recarregar])

  const linhasTr: LinhaTr[] = useMemo(() => (dados?.tr ?? []).map(l => ({
    mes: String(l.mes).slice(0, 7), tr: Number(l.tr), updated_at: String(l.updated_at),
  })), [dados])
  const ultimaAtualizacaoTr = linhasTr.reduce((m, l) => (l.updated_at > m ? l.updated_at : m), '') || null

  // TR do Banco Central: consulta ao abrir se a última tiver mais de 12 h.
  useEffect(() => {
    if (!dados || dados.semTabelas || dados.trSemTabela || autoTr.current) return
    autoTr.current = true
    if (!ultimaAtualizacaoTr || Date.now() - new Date(ultimaAtualizacaoTr).getTime() > INTERVALO_TR_MS) atualizarTr()
  }, [dados, ultimaAtualizacaoTr, atualizarTr])

  const configBase = useMemo(() => configDaLinha(dados?.config ?? null), [dados])
  const media = useMemo(() => mediaTr12(linhasTr), [linhasTr])
  // Projeção: TR publicada nos meses que já têm; nos demais, a média de 12 meses (automática) ou o valor manual.
  const config = useMemo(() => ({
    ...configBase,
    trPadraoMensal: configBase.trAutomatica && media ? media.media : configBase.trPadraoMensal,
    trPorMes: trPorMesPrestacao(linhasTr),
  }), [configBase, media, linhasTr])
  const infoTr: InfoTr = {
    media12: media?.media ?? null,
    mesesMedia: media?.meses ?? 0,
    ultimoMes: media?.ultimoMes ?? null,
    ultimaAtualizacao: ultimaAtualizacaoTr,
    padraoEmUso: config.trPadraoMensal,
    automatica: configBase.trAutomatica,
    manual: configBase.trPadraoMensal,
    atualizando: trAtualizando,
    erro: trErro,
    semTabela: Boolean(dados?.trSemTabela),
  }
  const registradas = REGISTRADAS_MONTICELLO
  const extras = useMemo(() => (dados?.extras ?? []).map(aporteDaLinha), [dados])
  const cenarios = useMemo(() => (dados?.cenarios ?? []).map(cenarioDaLinha), [dados])
  const fgtsParcelas = useMemo(() => (dados?.fgts ?? []).map(fgtsDaLinha), [dados])
  const fgtsPorNumero = useMemo(() => new Map(fgtsParcelas.map(f => [f.parcela, f])), [fgtsParcelas])
  const valorDevido = useMemo(() => new Map(
    registradas.filter(r => r.valorDevido !== null).map(r => [r.numero, r.valorDevido!]),
  ), [registradas])

  const projecao = useMemo(() => projetar({ config, registradas, extras }), [config, registradas, extras])
  const hist = useMemo(() => historico(config, registradas), [config, registradas])

  const vinculo = useMemo(() => vincularDespesas(config, dados?.despesas ?? []), [config, dados])
  const pagamentos = useMemo(() => pagamentosPrestacoes(vinculo, registradas), [vinculo, registradas])

  const prestacoes = useMemo(() => {
    const porNumero = new Map(registradas.map(r => [r.numero, r]))
    const montar = (l: LinhaFinanciamento, realizada: boolean): PrestacaoTela => {
      const pagamento = pagamentos.get(l.numero) ?? null
      const status: StatusPrestacao = pagamento ? 'paga' : l.vencimento < hoje ? 'atrasada' : 'aberta'
      const registrada = porNumero.get(l.numero) ?? null
      const parcela = registrada?.valorDevido ?? l.total
      const fgts = fgtsPorNumero.get(l.numero) ?? null
      return {
        ...l, status, pagamento, despesa: vinculo.get(l.numero) ?? null, registrada, realizada,
        parcela, fgts, aPagar: valorAPagar(parcela, fgts?.valor ?? 0),
      }
    }
    return [...hist.map(l => montar(l, true)), ...projecao.linhas.map(l => montar(l, false))]
  }, [hist, projecao, pagamentos, vinculo, registradas, fgtsPorNumero, hoje])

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

  // Valor previsto das despesas Monticello em aberto = prestação a pagar (parcela − FGTS).
  useEffect(() => {
    if (!dados || dados.semTabelas) return
    const itens = previstosParaAtualizar(projecao.linhas, vinculo, { valorDevido, fgts: fgtsPorParcela(fgtsParcelas) })
    const assinatura = JSON.stringify(itens)
    if (itens.length === 0 || assinatura === ultimaSincronizacao.current) return
    ultimaSincronizacao.current = assinatura
    fetch('/api/financiamento/previstos', {
      method: 'PUT', credentials: 'include', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ itens }),
    })
      .then(res => (res.ok ? recarregar() : null))
      .catch(() => {})
  }, [dados, projecao, vinculo, valorDevido, fgtsParcelas, recarregar])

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
    tr: infoTr,
    atualizarTr,
    recarregar,
  }
}

export { mesDe }
