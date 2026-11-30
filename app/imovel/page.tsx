'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import dynamic from 'next/dynamic'
import { Building2, Database } from 'lucide-react'
import PageHeader from '@/components/PageHeader'
import ResumoImovel from '@/components/imovel/ResumoImovel'
import CenariosImovel from '@/components/imovel/CenariosImovel'
import CronogramaImovel from '@/components/imovel/CronogramaImovel'
import IndicesImovel from '@/components/imovel/IndicesImovel'
import PagamentoParcelaSheet from '@/components/imovel/PagamentoParcelaSheet'
import BaloesImovel from '@/components/imovel/BaloesImovel'
import { CARD_CLASS, hojeIso } from '@/components/imovel/formato'
import { CONTRATO_GIARDINI_303 as CONTRATO } from '@/lib/imovel/contrato'
import {
  calcularImovel, incc12Meses, mesDe, montarCenarios, somarMeses,
  type CenarioId, type Indices, type NomeIndice,
} from '@/lib/imovel/correcao'
import {
  pagamentosDasDespesas, previstosParaAtualizar, vincularDespesas, type DespesaGiardini,
} from '@/lib/imovel/despesas'

const GraficoEvolucaoImovel = dynamic(() => import('@/components/imovel/GraficoEvolucaoImovel'), {
  ssr: false,
  loading: () => <div className="h-80 skeleton rounded-3xl" />,
})

interface LinhaIndice { indice: NomeIndice; mes: string; variacao: number | string; fonte: 'bcb' | 'manual'; updated_at: string }
interface DadosApi {
  semTabelas?: boolean
  despesas: DespesaGiardini[]
  indices: LinhaIndice[]
  config: { habite_se: string | null } | null
}

type Aba = 'resumo' | 'parcelas' | 'baloes' | 'indices'
const ABAS: [Aba, string][] = [['resumo', 'Resumo'], ['parcelas', 'Parcelas'], ['baloes', 'Balões'], ['indices', 'Índices']]

/** Reconsulta o Banco Central se a última atualização tiver mais que isso. */
const INTERVALO_ATUALIZACAO_MS = 12 * 60 * 60 * 1000

export default function ImovelPage() {
  const [dados, setDados] = useState<DadosApi | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [atualizando, setAtualizando] = useState(false)
  const [erroAtualizacao, setErroAtualizacao] = useState<string | null>(null)
  const [cenarioId, setCenarioId] = useState<CenarioId>('base')
  const [aba, setAba] = useState<Aba>('resumo')
  // Permite abrir direto numa aba (ex.: /imovel?aba=baloes, vindo do aporte do investimento Giardini).
  useEffect(() => {
    const pedida = new URLSearchParams(window.location.search).get('aba')
    if (ABAS.some(([id]) => id === pedida)) setAba(pedida as Aba)
  }, [])
  const [parcelaAberta, setParcelaAberta] = useState<string | null>(null)
  const autoAtualizou = useRef(false)
  /** Índices conferidos no Banco Central — só depois disso o previsto das despesas é sincronizado. */
  const [indicesProntos, setIndicesProntos] = useState(false)
  const ultimaSincronizacao = useRef('')

  const hoje = hojeIso()
  const mesHoje = mesDe(hoje)

  const carregar = useCallback(async () => {
    try {
      const res = await fetch('/api/imovel', { credentials: 'include', cache: 'no-store' })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error ?? 'Falha ao carregar')
      setDados(json)
      setErro(null)
      return json as DadosApi
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Falha ao carregar')
      return null
    }
  }, [])

  const atualizarIndices = useCallback(async () => {
    setAtualizando(true)
    setErroAtualizacao(null)
    try {
      const res = await fetch('/api/imovel/indices', { method: 'POST', credentials: 'include' })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.error ?? 'Falha ao consultar o Banco Central')
      if (json.falhas?.length) setErroAtualizacao('parte dos índices não veio')
      await carregar()
    } catch (e) {
      setErroAtualizacao(e instanceof Error ? e.message : 'Falha ao consultar o Banco Central')
    } finally {
      setAtualizando(false)
    }
  }, [carregar])

  useEffect(() => {
    carregar().then(d => {
      if (!d || d.semTabelas || autoAtualizou.current) return
      autoAtualizou.current = true
      const ultima = d.indices.filter(i => i.fonte === 'bcb').reduce((m, i) => (i.updated_at > m ? i.updated_at : m), '')
      if (!ultima || Date.now() - new Date(ultima).getTime() > INTERVALO_ATUALIZACAO_MS) {
        atualizarIndices().finally(() => setIndicesProntos(true))
      } else {
        setIndicesProntos(true)
      }
    })
  }, [carregar, atualizarIndices])

  const { indices, fontes, ultimaAtualizacao } = useMemo(() => {
    const indices: Indices = { 'INCC-M': {}, 'IGP-M': {} }
    const fontes: Record<string, 'bcb' | 'manual'> = {}
    let ultima = ''
    for (const l of dados?.indices ?? []) {
      const mes = l.mes.slice(0, 7)
      indices[l.indice][mes] = Number(l.variacao)
      fontes[`${l.indice}|${mes}`] = l.fonte
      if (l.fonte === 'bcb' && l.updated_at > ultima) ultima = l.updated_at
    }
    return { indices, fontes, ultimaAtualizacao: ultima || null }
  }, [dados])

  // Pagamento de cada parcela = despesa Giardini ligada a ela (Finanças → Despesas).
  const vinculo = useMemo(() => vincularDespesas(CONTRATO.parcelas, dados?.despesas ?? []), [dados])
  const pagamentos = useMemo(() => pagamentosDasDespesas(vinculo), [vinculo])

  const habiteSe = dados?.config?.habite_se ?? null

  const resultados = useMemo(() => {
    const cenarios = montarCenarios(indices['INCC-M'], mesHoje)
    return cenarios.map(cenario => calcularImovel({ contrato: CONTRATO, indices, pagamentos, cenario, hoje, habiteSe }))
  }, [indices, pagamentos, habiteSe, hoje, mesHoje])

  const resultado = resultados.find(r => r.cenario.id === cenarioId) ?? resultados[1]
  const resultadoBase = resultados[1]

  // Valor previsto das despesas Giardini em aberto = valor corrigido estimado (cenário base).
  useEffect(() => {
    if (!indicesProntos || !dados || atualizando) return
    const itens = previstosParaAtualizar(resultadoBase.parcelas, vinculo)
    const assinatura = JSON.stringify(itens)
    if (itens.length === 0 || assinatura === ultimaSincronizacao.current) return
    ultimaSincronizacao.current = assinatura
    fetch('/api/imovel/previstos', {
      method: 'PUT', credentials: 'include', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ itens }),
    })
      .then(res => (res.ok ? carregar() : null))
      .catch(() => {})
  }, [indicesProntos, dados, atualizando, resultadoBase, vinculo, carregar])
  const base12m = incc12Meses(indices['INCC-M'], mesHoje)
  const pendentes = resultado.meses
    .filter(m => m.taxaProjetada && m.mes <= somarMeses(mesHoje, 1) && m.mesIndice)
    .map(m => m.mesIndice!)
  const parcelaSheet = parcelaAberta ? resultado.parcelas.find(p => p.id === parcelaAberta) ?? null : null

  async function salvarManual(indice: NomeIndice, mes: string, variacao: number) {
    const res = await fetch('/api/imovel/indices', {
      method: 'PUT', credentials: 'include', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ indice, mes, variacao }),
    })
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'Falha ao salvar')
    await carregar()
  }

  async function salvarHabiteSe(data: string | null) {
    const res = await fetch('/api/imovel', {
      method: 'PATCH', credentials: 'include', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ habiteSe: data }),
    })
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'Falha ao salvar')
    await carregar()
  }

  return (
    <div className="min-h-screen bg-gray-50 page-bottom-safe page-enter">
      <PageHeader
        title="Apartamento"
        icon={Building2}
        subtitle={`${CONTRATO.nome} · contrato de ${CONTRATO.assinatura.split('-').reverse().join('/')}`}
        info="Controle do apartamento na planta: cronograma do contrato, correção mensal pelo INCC-M (índice de 2 meses antes, aplicado no dia 1º sobre o saldo) e projeção do custo final em três cenários. O pagamento de cada parcela vem da despesa Giardini em Finanças → Despesas (ligada pela data de vencimento), e o valor previsto das despesas em aberto é atualizado com o valor corrigido estimado."
      >
        <div className="bg-white/15 rounded-full p-1 flex gap-1" role="tablist">
          {ABAS.map(([id, label]) => {
            const ativa = aba === id
            return (
              <button
                key={id}
                role="tab"
                aria-selected={ativa}
                onClick={() => setAba(id)}
                className={`flex-1 flex items-center justify-center py-2 px-2 rounded-full text-xs font-semibold transition-all duration-200 ease-smooth tap-scale min-h-[40px] ${ativa
                  ? 'bg-white text-gray-900 shadow-sm'
                  : 'text-white/80 hover:text-white hover:bg-white/10'}`}
              >
                {label}
              </button>
            )
          })}
        </div>
      </PageHeader>

      <div className="page-content space-y-4">
        {erro && (
          <div className={`${CARD_CLASS} text-sm text-red-600`}>Não foi possível carregar: {erro}</div>
        )}

        {dados?.semTabelas && (
          <div className={`${CARD_CLASS} flex gap-3`}>
            <Database className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
            <p className="text-sm text-gray-700 dark:text-gray-200">
              Falta criar as tabelas dos índices. Rode <code className="text-xs bg-gray-100 dark:bg-gray-800 px-1 rounded">supabase/migration_imovel.sql</code> no SQL Editor do Supabase e recarregue a tela. Enquanto isso, a correção usa só a taxa do cenário.
            </p>
          </div>
        )}

        {!dados && !erro ? (
          <div className="space-y-4">
            <div className="h-72 skeleton rounded-3xl" />
            <div className="h-40 skeleton rounded-3xl" />
          </div>
        ) : (
          <>
            {aba === 'resumo' && (
              <div key="resumo" className="tab-content-enter space-y-4">
                <ResumoImovel contrato={CONTRATO} resultado={resultado} onAbrirParcela={setParcelaAberta} />
                <CenariosImovel resultados={resultados} selecionado={cenarioId} onSelecionar={setCenarioId} base12m={base12m} />
                <GraficoEvolucaoImovel resultados={resultados} selecionado={cenarioId} mesHoje={mesHoje} />
              </div>
            )}
            {aba === 'parcelas' && (
              <div key="parcelas" className="tab-content-enter">
                <CronogramaImovel resultado={resultado} mesHoje={mesHoje} onAbrirParcela={setParcelaAberta} />
              </div>
            )}
            {aba === 'baloes' && (
              <div key="baloes" className="tab-content-enter">
                <BaloesImovel resultado={resultado} hoje={hoje} />
              </div>
            )}
            {aba === 'indices' && (
              <div key="indices" className="tab-content-enter">
                <IndicesImovel
                  key={habiteSe ?? 'sem-habite'}
                  indices={indices}
                  fontes={fontes}
                  ultimaAtualizacao={ultimaAtualizacao}
                  atualizando={atualizando}
                  erroAtualizacao={erroAtualizacao}
                  onAtualizar={atualizarIndices}
                  pendentes={pendentes}
                  habiteSe={habiteSe}
                  resumo={resultado.resumo}
                  onSalvarManual={salvarManual}
                  onSalvarHabiteSe={salvarHabiteSe}
                />
              </div>
            )}
          </>
        )}
      </div>

      {parcelaSheet && (
        <PagamentoParcelaSheet
          key={parcelaSheet.id}
          parcela={parcelaSheet}
          despesa={vinculo.get(parcelaSheet.id) ?? null}
          onClose={() => setParcelaAberta(null)}
          onSalvo={carregar}
        />
      )}
    </div>
  )
}
