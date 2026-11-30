'use client'

import { useCallback, useEffect, useState } from 'react'
import { CheckCircle2, Database, Plus, Target, Trash2 } from 'lucide-react'
import { formatBRL, mascaraMoeda, parseMoeda } from '@/lib/format'
import { InfoPopover } from '@/components/InfoPopover'
import type { ParcelaCalculada, ResultadoImovel } from '@/lib/imovel/correcao'
import { resumirPlanoBalao, type ItemPlanoBalao } from '@/lib/imovel/planoBalao'
import { CARD_CLASS, INPUT_CLASS, dataBr, mesCurto } from './formato'

interface Props {
  resultado: ResultadoImovel
  hoje: string
}

interface LinhaApi { id: string; parcela_id: string; descricao: string; valor: number | string; mes: string | null }

function paraItem(l: LinhaApi): ItemPlanoBalao {
  return { id: l.id, parcelaId: l.parcela_id, descricao: l.descricao, valor: Number(l.valor), mes: l.mes ? l.mes.slice(0, 7) : null }
}

export default function BaloesImovel({ resultado, hoje }: Props) {
  const [itens, setItens] = useState<ItemPlanoBalao[] | null>(null)
  const [semTabela, setSemTabela] = useState(false)
  const [erro, setErro] = useState<string | null>(null)

  const carregar = useCallback(async () => {
    try {
      const res = await fetch('/api/imovel/balao', { credentials: 'include', cache: 'no-store' })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error ?? 'Falha ao carregar')
      setSemTabela(Boolean(json.semTabela))
      setItens((json.itens as LinhaApi[]).map(paraItem))
      setErro(null)
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Falha ao carregar')
      setItens([])
    }
  }, [])

  useEffect(() => { carregar() }, [carregar])

  const baloes = resultado.parcelas.filter(p => p.tipo === 'balao')

  return (
    <div className="space-y-4">
      <div className={CARD_CLASS}>
        <div className="flex items-center gap-2 mb-1">
          <div className="w-8 h-8 rounded-full bg-orange-50 dark:bg-orange-900/30 flex items-center justify-center">
            <Target className="w-4 h-4 text-orange-600 dark:text-orange-400" />
          </div>
          <h2 className="text-base font-semibold text-gray-800 dark:text-gray-100 flex-1 flex items-center gap-1.5">
            Planejar os balões
            <InfoPopover texto="Lance de onde vai sair o dinheiro de cada balão (13º, bônus, reserva…). A tela soma o que foi previsto e mostra quanto ainda falta para o valor estimado do balão, já com a correção do cenário escolhido, e quanto guardar por mês até o vencimento. É só um planejamento: não cria nem altera despesas." />
          </h2>
        </div>
        <p className="text-xs text-gray-400 dark:text-gray-500 ml-10">
          Valores estimados no cenário {resultado.cenario.nome.toLowerCase()} · só informativo
        </p>
      </div>

      {semTabela && (
        <div className={`${CARD_CLASS} flex gap-3`}>
          <Database className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
          <p className="text-sm text-gray-700 dark:text-gray-200">
            Falta criar a tabela do planejamento: rode <code className="text-xs bg-gray-100 dark:bg-gray-800 px-1 rounded">supabase/migration_imovel_balao.sql</code> no Supabase.
          </p>
        </div>
      )}
      {erro && <div className={`${CARD_CLASS} text-sm text-red-600`}>Não foi possível carregar: {erro}</div>}

      {itens === null
        ? <div className="h-64 skeleton rounded-3xl" />
        : baloes.map(b => (
          <CardBalao
            key={b.id}
            balao={b}
            itens={itens.filter(i => i.parcelaId === b.id)}
            hoje={hoje}
            bloqueado={semTabela}
            onMudou={carregar}
          />
        ))}
    </div>
  )
}

function CardBalao({ balao, itens, hoje, bloqueado, onMudou }: {
  balao: ParcelaCalculada
  itens: ItemPlanoBalao[]
  hoje: string
  bloqueado: boolean
  onMudou: () => void
}) {
  const pago = balao.status === 'paga'
  const valorBalao = pago ? balao.pagamento!.valorPago : balao.valorCorrigido
  const r = resumirPlanoBalao(valorBalao, balao.vencimentoEfetivo, itens, hoje)

  const [descricao, setDescricao] = useState('')
  const [valor, setValor] = useState('')
  const [mes, setMes] = useState('')
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)

  async function adicionar() {
    setErro(null)
    const v = parseMoeda(valor)
    if (!descricao.trim()) { setErro('Informe a descrição.'); return }
    if (!(v > 0)) { setErro('Informe o valor.'); return }
    setSalvando(true)
    try {
      const res = await fetch('/api/imovel/balao', {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ parcelaId: balao.id, descricao, valor: v, mes: mes || null }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.error ?? 'Falha ao salvar')
      setDescricao(''); setValor(''); setMes('')
      onMudou()
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Falha ao salvar')
    } finally {
      setSalvando(false)
    }
  }

  async function remover(item: ItemPlanoBalao) {
    if (!confirm(`Remover "${item.descricao}" do planejamento?`)) return
    const res = await fetch(`/api/imovel/balao?id=${encodeURIComponent(item.id)}`, { method: 'DELETE', credentials: 'include' })
    if (res.ok) onMudou()
  }

  return (
    <div className={CARD_CLASS}>
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-base font-semibold text-gray-800 dark:text-gray-100">{balao.rotulo}</h3>
        <p className="text-xs text-gray-500 dark:text-gray-400">vence {dataBr(balao.vencimentoEfetivo)}</p>
      </div>

      {pago ? (
        <div className="mt-2 flex items-center gap-2 rounded-2xl bg-emerald-50 dark:bg-emerald-900/20 p-3">
          <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <p className="text-sm text-emerald-800 dark:text-emerald-300">
            Pago em {dataBr(balao.pagamento!.dataPagamento)} · {formatBRL(valorBalao)}
          </p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-2 mt-3">
            <Numero titulo={balao.projetado ? 'Valor estimado' : 'Valor do balão'} valor={formatBRL(r.valorBalao)} />
            <Numero titulo="Previsto" valor={formatBRL(r.planejado)} />
            <Numero
              titulo={r.excedente > 0 ? 'Sobra' : 'Falta'}
              valor={formatBRL(r.excedente > 0 ? r.excedente : r.restante)}
              destaque={r.excedente > 0 || r.restante === 0 ? 'ok' : 'falta'}
            />
          </div>

          <div className="mt-3 h-2 rounded-full bg-gray-100 dark:bg-gray-800 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all ${r.cobertura >= 1 ? 'bg-emerald-500' : 'bg-orange-500'}`}
              style={{ width: `${r.cobertura * 100}%` }}
            />
          </div>
          <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-1.5">
            {r.restante === 0
              ? 'Balão coberto pelo planejamento.'
              : r.porMes !== null
                ? <>Para cobrir o que falta: <b className="text-gray-700 dark:text-gray-200">{formatBRL(r.porMes)}/mês</b> nos próximos {r.mesesAteVencimento} {r.mesesAteVencimento === 1 ? 'mês' : 'meses'}.</>
                : 'Vence neste mês.'}
          </p>
        </>
      )}

      {itens.length > 0 && (
        <ul className="mt-3 divide-y divide-gray-100 dark:divide-gray-800">
          {itens.map(i => {
            const atrasado = r.depoisDoVencimento.includes(i)
            return (
              <li key={i.id} className="flex items-center gap-2 py-2">
                <div className="flex-1 min-w-0">
                  <p className="text-sm text-gray-700 dark:text-gray-200 truncate">{i.descricao}</p>
                  <p className={`text-[11px] ${atrasado ? 'text-amber-600' : 'text-gray-400 dark:text-gray-500'}`}>
                    {i.mes ? mesCurto(i.mes) : 'sem mês definido'}
                    {atrasado && ' · depois do vencimento, não entra na conta'}
                  </p>
                </div>
                <p className={`text-sm font-semibold ${atrasado ? 'text-gray-400 line-through' : 'text-gray-800 dark:text-gray-100'}`}>
                  {formatBRL(i.valor)}
                </p>
                <button onClick={() => remover(i)} aria-label={`Remover ${i.descricao}`} className="tap-scale p-1.5 text-gray-400 hover:text-red-500">
                  <Trash2 className="w-4 h-4" />
                </button>
              </li>
            )
          })}
        </ul>
      )}

      {!pago && !bloqueado && (
        <div className="mt-3 pt-3 border-t border-gray-100 dark:border-gray-800 space-y-2">
          <input value={descricao} onChange={e => setDescricao(e.target.value)} className={INPUT_CLASS} placeholder="De onde vem (ex.: 13º salário)" maxLength={120} />
          <div className="grid grid-cols-2 gap-2">
            <input inputMode="numeric" value={valor} onChange={e => setValor(mascaraMoeda(e.target.value))} className={INPUT_CLASS} placeholder="Valor (R$)" aria-label="Valor" />
            <input type="month" value={mes} onChange={e => setMes(e.target.value)} className={INPUT_CLASS} aria-label="Mês previsto" />
          </div>
          {erro && <p className="text-xs text-red-600">{erro}</p>}
          <button
            onClick={adicionar}
            disabled={salvando}
            className="tap-scale w-full flex items-center justify-center gap-1.5 py-2.5 rounded-xl text-sm font-semibold bg-orange-50 dark:bg-orange-900/20 text-orange-700 dark:text-orange-300 disabled:opacity-50"
          >
            <Plus className="w-4 h-4" /> {salvando ? 'Adicionando…' : 'Adicionar valor previsto'}
          </button>
        </div>
      )}
    </div>
  )
}

function Numero({ titulo, valor, destaque }: { titulo: string; valor: string; destaque?: 'ok' | 'falta' }) {
  const cor = destaque === 'ok' ? 'text-emerald-600 dark:text-emerald-400' : destaque === 'falta' ? 'text-orange-600 dark:text-orange-400' : 'text-gray-800 dark:text-gray-100'
  return (
    <div className="rounded-2xl bg-gray-50 dark:bg-gray-800/60 p-2.5 min-w-0">
      <p className="text-[10px] text-gray-500 dark:text-gray-400">{titulo}</p>
      <p className={`text-[13px] font-bold ${cor} whitespace-nowrap`}>{valor}</p>
    </div>
  )
}
