'use client'

import { useMemo, useState } from 'react'
import { AlertTriangle, Calculator, ChevronDown, FolderOpen, Plus, Save, Trash2, X } from 'lucide-react'
import { formatBRL, mascaraMoeda, parseMoeda } from '@/lib/format'
import { InfoPopover } from '@/components/InfoPopover'
import { alertasFgts, comparar, projetar, somarMeses, type AporteExtra, type Projecao } from '@/lib/financiamento/calculo'
import { FONTE_LABEL, type ConfigFinanciamento, type FonteAporte } from '@/lib/financiamento/contrato'
import type { AporteRealizado, CenarioSalvo } from '@/lib/financiamento/dados'
import type { PrestacaoRegistrada } from '@/lib/financiamento/calculo'
import { CARD_CLASS, INPUT_CLASS, dataBr, mesCurto, pct } from '@/components/imovel/formato'
import { duracao } from './ResumoFinanciamento'

interface Props {
  config: ConfigFinanciamento
  registradas: PrestacaoRegistrada[]
  extras: AporteRealizado[]
  base: Projecao
  cenarios: CenarioSalvo[]
  mesHoje: string
  bloqueado: boolean
  onMudou: () => void
}

interface AporteForm { data: string; valor: string; fonte: FonteAporte }

const novoAporte = (mesHoje: string): AporteForm => ({ data: `${somarMeses(mesHoje, 1)}-15`, valor: '', fonte: 'reserva' })

export default function SimuladorFinanciamento({ config, registradas, extras, base, cenarios, mesHoje, bloqueado, onMudou }: Props) {
  const [aportes, setAportes] = useState<AporteForm[]>(() => [novoAporte(mesHoje)])
  const [nome, setNome] = useState('')
  const [cenarioId, setCenarioId] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)
  const [msg, setMsg] = useState<{ tipo: 'ok' | 'erro'; texto: string } | null>(null)
  const [verAnos, setVerAnos] = useState(false)

  const validos: AporteExtra[] = useMemo(() => aportes
    .map(a => ({ data: a.data, valor: parseMoeda(a.valor), fonte: a.fonte }))
    .filter(a => a.valor > 0 && /^\d{4}-\d{2}-\d{2}$/.test(a.data)), [aportes])

  const com = useMemo(
    () => projetar({ config, registradas, extras: [...extras, ...validos] }),
    [config, registradas, extras, validos],
  )
  const c = comparar(base, com)
  const alertas = useMemo(() => {
    const porIndice = new Map<number, string>()
    const indices = aportes.map((a, i) => ({ a, i })).filter(({ a }) => parseMoeda(a.valor) > 0)
    const lista = indices.map(({ a }) => ({ data: a.data, valor: parseMoeda(a.valor), fonte: a.fonte }))
    for (const al of alertasFgts(lista, config.fontes)) porIndice.set(indices[al.indice].i, al.mensagem)
    return porIndice
  }, [aportes, config.fontes])

  const pos = useMemo(() => (validos.length ? posAmortizacao(base, com, validos) : null), [base, com, validos])

  const anos = useMemo(() => {
    const fim = (p: Projecao) => {
      const m = new Map<string, number>()
      for (const l of p.linhas) m.set(l.mes.slice(0, 4), l.saldoFinal)
      return m
    }
    const b = fim(base), k = fim(com)
    return [...b.keys()].map(ano => ({ ano, sem: b.get(ano)!, com: k.get(ano) ?? 0 }))
  }, [base, com])

  const mudar = (i: number, patch: Partial<AporteForm>) => setAportes(l => l.map((a, j) => (j === i ? { ...a, ...patch } : a)))

  function carregar(cen: CenarioSalvo) {
    setAportes(cen.aportes.map(a => ({ data: a.data, valor: mascaraMoeda(String(Math.round(a.valor * 100))), fonte: a.fonte })))
    setNome(cen.nome)
    setCenarioId(cen.id)
    setMsg(null)
  }

  async function salvar() {
    if (!nome.trim()) { setMsg({ tipo: 'erro', texto: 'Dê um nome ao cenário.' }); return }
    if (validos.length === 0) { setMsg({ tipo: 'erro', texto: 'Inclua ao menos um aporte com valor.' }); return }
    setSalvando(true); setMsg(null)
    try {
      const res = await fetch('/api/financiamento/cenario', {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: cenarioId, nome: nome.trim(), aportes: validos }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.error ?? 'Falha ao salvar')
      setCenarioId(json.id ?? cenarioId)
      setMsg({ tipo: 'ok', texto: 'Cenário salvo.' })
      onMudou()
    } catch (e) {
      setMsg({ tipo: 'erro', texto: e instanceof Error ? e.message : 'Falha ao salvar' })
    } finally { setSalvando(false) }
  }

  async function excluir(cen: CenarioSalvo) {
    if (!confirm(`Excluir o cenário "${cen.nome}"?`)) return
    const res = await fetch(`/api/financiamento/cenario?id=${cen.id}`, { method: 'DELETE', credentials: 'include' })
    if (res.ok) {
      if (cen.id === cenarioId) setCenarioId(null)
      onMudou()
    }
  }

  function limpar() {
    setAportes([novoAporte(mesHoje)])
    setNome('')
    setCenarioId(null)
    setMsg(null)
  }

  return (
    <div className={CARD_CLASS}>
      <div className="flex items-center gap-2 mb-1">
        <div className="w-8 h-8 rounded-full bg-violet-50 dark:bg-violet-900/30 flex items-center justify-center">
          <Calculator className="w-4 h-4 text-violet-600 dark:text-violet-400" />
        </div>
        <h2 className="text-base font-semibold text-gray-800 dark:text-gray-100 flex-1 flex items-center gap-1.5">
          Simular amortização extra
          <InfoPopover texto="Informe um ou mais aportes (valor, data e fonte). Cada um abate o saldo depois da prestação do mês, com a opção “reduzir prazo”: a prestação continua a mesma e o prazo encolhe. A comparação é com a projeção atual (que já inclui as amortizações realizadas). Juros economizados = juros que deixam de ser pagos até a quitação. O FGTS só pode ser usado 24 meses depois do último uso." />
        </h2>
        {(cenarioId || validos.length > 0) && (
          <button onClick={limpar} className="tap-scale text-[11px] font-semibold text-gray-400 px-2 py-1">Limpar</button>
        )}
      </div>
      <p className="text-xs text-gray-400 dark:text-gray-500 ml-10 mb-3">
        {cenarioId ? `Cenário “${nome}”` : 'Novo cenário'} · reduzir prazo
      </p>

      <div className="space-y-2">
        {aportes.map((a, i) => (
          <div key={i} className="rounded-2xl bg-gray-50 dark:bg-gray-800/60 p-2.5">
            <div className="grid grid-cols-[1fr_1fr_auto] gap-2 items-end">
              <label className="block min-w-0">
                <span className="text-[10px] text-gray-500 dark:text-gray-400">Valor (R$)</span>
                <input inputMode="numeric" value={a.valor} onChange={e => mudar(i, { valor: mascaraMoeda(e.target.value) })} className={`${INPUT_CLASS} mt-0.5`} placeholder="0,00" />
              </label>
              <label className="block min-w-0">
                <span className="text-[10px] text-gray-500 dark:text-gray-400">Data</span>
                <input type="date" value={a.data} onChange={e => mudar(i, { data: e.target.value })} className={`${INPUT_CLASS} mt-0.5`} />
              </label>
              <button
                onClick={() => setAportes(l => (l.length > 1 ? l.filter((_, j) => j !== i) : [novoAporte(mesHoje)]))}
                aria-label="Remover aporte"
                className="tap-scale p-2.5 text-gray-400 hover:text-red-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex gap-1 mt-2 flex-wrap">
              {(Object.keys(FONTE_LABEL) as FonteAporte[]).map(f => (
                <button
                  key={f}
                  onClick={() => mudar(i, { fonte: f })}
                  className={`tap-scale text-[10px] font-semibold px-2 py-1 rounded-full ${a.fonte === f
                    ? 'bg-violet-600 text-white'
                    : 'bg-white dark:bg-gray-900 text-gray-500 dark:text-gray-400'}`}
                >
                  {FONTE_LABEL[f]}
                </button>
              ))}
            </div>
            {alertas.get(i) && (
              <p className="flex gap-1.5 mt-2 text-[11px] text-amber-700 dark:text-amber-400">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" /> {alertas.get(i)}
              </p>
            )}
          </div>
        ))}
        <button
          onClick={() => setAportes(l => [...l, novoAporte(mesHoje)])}
          className="tap-scale w-full flex items-center justify-center gap-1.5 py-2 rounded-xl border border-dashed border-gray-200 dark:border-gray-700 text-xs font-semibold text-gray-500 dark:text-gray-400"
        >
          <Plus className="w-3.5 h-3.5" /> Outro aporte
        </button>
      </div>

      <div className="grid grid-cols-2 gap-2 mt-4">
        <Comparativo titulo="Sem aporte" quitacao={base.quitacao} meses={base.mesesRestantes} juros={base.jurosTotal} />
        <Comparativo titulo="Com aporte" quitacao={com.quitacao} meses={com.mesesRestantes} juros={com.jurosTotal} destaque />
      </div>

      {validos.length > 0 && (
        <div className="mt-3 rounded-2xl bg-emerald-50 dark:bg-emerald-900/20 p-3">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <p className="text-[11px] text-emerald-700 dark:text-emerald-300">Meses economizados</p>
              <p className="text-lg font-bold text-gray-900 dark:text-white">{c.mesesEconomizados}</p>
              <p className="text-[10px] text-gray-500 dark:text-gray-400">{duracao(Math.max(0, c.mesesEconomizados))}</p>
            </div>
            <div>
              <p className="text-[11px] text-emerald-700 dark:text-emerald-300">Juros economizados</p>
              <p className="text-lg font-bold text-gray-900 dark:text-white">{formatBRL(c.jurosEconomizados)}</p>
              <p className="text-[10px] text-gray-500 dark:text-gray-400">com {formatBRL(c.totalAportes)} de aportes</p>
            </div>
          </div>
          <p className="text-[11px] text-gray-600 dark:text-gray-300 mt-2">
            Cada R$ 1 aportado evita {c.totalAportes > 0 ? formatBRL((c.economiaLiquida + c.totalAportes) / c.totalAportes) : 'R$ 0,00'} em prestações futuras
            (juros, seguro e taxa incluídos).
          </p>
        </div>
      )}

      {pos && <CardPosAmortizacao pos={pos} quitacaoBase={base.quitacao} quitacaoCom={com.quitacao} />}

      {validos.length > 0 && (
        <>
          <button onClick={() => setVerAnos(v => !v)} aria-expanded={verAnos} className="tap-scale w-full mt-3 flex items-center justify-between text-xs font-semibold text-gray-600 dark:text-gray-300 py-1.5">
            Novo cronograma (saldo no fim de cada ano)
            <ChevronDown className={`w-4 h-4 text-gray-400 transition-transform ${verAnos ? 'rotate-180' : ''}`} />
          </button>
          {verAnos && (
            <table className="w-full text-[11px] tabular-nums mt-1">
              <thead className="text-gray-400">
                <tr><th className="text-left font-medium py-1">Ano</th><th className="text-right font-medium">Sem aporte</th><th className="text-right font-medium">Com aporte</th></tr>
              </thead>
              <tbody>
                {anos.map(a => (
                  <tr key={a.ano} className="border-t border-gray-50 dark:border-gray-800">
                    <td className="py-1 text-gray-700 dark:text-gray-200">{a.ano}</td>
                    <td className="text-right text-gray-500 dark:text-gray-400">{formatBRL(a.sem)}</td>
                    <td className={`text-right font-semibold ${a.com === 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-gray-800 dark:text-gray-100'}`}>
                      {a.com === 0 ? 'quitado' : formatBRL(a.com)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}

      {!bloqueado && (
        <div className="flex gap-2 mt-4">
          <input value={nome} onChange={e => setNome(e.target.value)} className={`${INPUT_CLASS} flex-1`} placeholder="Nome do cenário" maxLength={80} />
          <button onClick={salvar} disabled={salvando} className="tap-scale flex items-center gap-1.5 px-4 rounded-xl text-sm font-semibold text-white bg-primary-600 disabled:opacity-50">
            <Save className="w-4 h-4" /> {salvando ? '…' : cenarioId ? 'Atualizar' : 'Salvar'}
          </button>
        </div>
      )}
      {msg && <p className={`mt-2 text-xs ${msg.tipo === 'ok' ? 'text-emerald-600' : 'text-red-600'}`}>{msg.texto}</p>}

      {cenarios.length > 0 && (
        <div className="mt-4">
          <p className="text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1.5">Cenários salvos</p>
          <ul className="space-y-1.5">
            {cenarios.map(cen => {
              const r = comparar(base, projetar({ config, registradas, extras: [...extras, ...cen.aportes] }))
              return (
                <li key={cen.id} className={`flex items-center gap-2 rounded-xl px-2.5 py-2 ${cen.id === cenarioId ? 'bg-violet-50 dark:bg-violet-900/20' : 'bg-gray-50 dark:bg-gray-800/60'}`}>
                  <button onClick={() => carregar(cen)} className="tap-scale flex-1 min-w-0 flex items-center gap-2 text-left">
                    <FolderOpen className="w-4 h-4 text-violet-500 shrink-0" />
                    <span className="min-w-0">
                      <span className="block text-xs font-semibold text-gray-700 dark:text-gray-200 truncate">{cen.nome}</span>
                      <span className="block text-[10px] text-gray-400 dark:text-gray-500 truncate">
                        {cen.aportes.length} aporte{cen.aportes.length > 1 ? 's' : ''} · {formatBRL(r.totalAportes)} · quita {r.quitacaoCom ? mesCurto(r.quitacaoCom) : '—'} · −{r.mesesEconomizados} meses
                      </span>
                    </span>
                  </button>
                  {!bloqueado && (
                    <button onClick={() => excluir(cen)} aria-label="Excluir cenário" className="tap-scale p-1.5 text-gray-400 hover:text-red-500">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
        </div>
      )}
      {extras.length > 0 && (
        <p className="text-[10px] text-gray-400 dark:text-gray-500 mt-3">
          A base já considera {extras.length} amortização(ões) realizada(s), a última em {dataBr(extras.at(-1)!.data)}.
        </p>
      )}
    </div>
  )
}

function Comparativo({ titulo, quitacao, meses, juros, destaque }: { titulo: string; quitacao: string | null; meses: number; juros: number; destaque?: boolean }) {
  return (
    <div className={`rounded-2xl p-3 min-w-0 ${destaque ? 'bg-violet-50 dark:bg-violet-900/20' : 'bg-gray-50 dark:bg-gray-800/60'}`}>
      <p className={`text-[11px] font-semibold ${destaque ? 'text-violet-700 dark:text-violet-300' : 'text-gray-500 dark:text-gray-400'}`}>{titulo}</p>
      <p className="text-sm font-bold text-gray-800 dark:text-gray-100 mt-0.5">quita {quitacao ? mesCurto(quitacao) : '—'}</p>
      <p className="text-[10px] text-gray-500 dark:text-gray-400">{meses} meses · juros {formatBRL(juros)}</p>
    </div>
  )
}

interface PosAmortizacao {
  /** Mês do último aporte simulado ('YYYY-MM'). */
  mes: string
  saldoCom: number
  saldoSem: number
  proxima: { vencimento: string; total: number } | null
  mesesCom: number
  mesesSem: number
  jurosCom: number
  jurosSem: number
}

/** Situação logo depois do último aporte simulado, comparada com a mesma data sem aporte. */
function posAmortizacao(base: Projecao, com: Projecao, aportes: AporteExtra[]): PosAmortizacao {
  const mes = aportes.map(a => a.data.slice(0, 7)).sort().at(-1)!
  const saldoEm = (p: Projecao) => {
    const linha = p.linhas.find(l => l.mes === mes)
    if (linha) return linha.saldoFinal
    const primeira = p.linhas[0]
    return primeira && primeira.mes > mes ? primeira.saldoInicial : 0
  }
  const depois = (p: Projecao) => p.linhas.filter(l => l.mes > mes)
  const comDepois = depois(com)
  const semDepois = depois(base)
  return {
    mes,
    saldoCom: saldoEm(com),
    saldoSem: saldoEm(base),
    proxima: comDepois[0] ? { vencimento: comDepois[0].vencimento, total: comDepois[0].total } : null,
    mesesCom: comDepois.length,
    mesesSem: semDepois.length,
    jurosCom: comDepois.reduce((t, l) => t + l.juros, 0),
    jurosSem: semDepois.reduce((t, l) => t + l.juros, 0),
  }
}

function CardPosAmortizacao({ pos, quitacaoBase, quitacaoCom }: { pos: PosAmortizacao; quitacaoBase: string | null; quitacaoCom: string | null }) {
  const reducao = pos.saldoSem > 0 ? 1 - pos.saldoCom / pos.saldoSem : 0
  const quitado = pos.saldoCom <= 0
  return (
    <div className="mt-3 rounded-2xl border border-violet-100 dark:border-violet-900/40 p-3">
      <p className="text-xs font-semibold text-violet-700 dark:text-violet-300">Depois da amortização · {mesCurto(pos.mes)}</p>
      {quitado ? (
        <p className="text-sm font-bold text-emerald-600 dark:text-emerald-400 mt-1">Financiamento quitado com este aporte.</p>
      ) : (
        <>
          <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-1">Saldo devedor</p>
          <p className="text-2xl font-bold text-gray-900 dark:text-white tracking-tight">{formatBRL(pos.saldoCom)}</p>
          <p className="text-[11px] text-gray-500 dark:text-gray-400">
            sem aporte seria {formatBRL(pos.saldoSem)} · <span className="font-semibold text-emerald-600 dark:text-emerald-400">−{pct(reducao, 1)}</span>
          </p>
          <div className="grid grid-cols-2 gap-2 mt-3">
            <PosTile
              titulo="Próxima prestação"
              valor={pos.proxima ? formatBRL(pos.proxima.total) : '—'}
              sub={pos.proxima ? `${dataBr(pos.proxima.vencimento)} · mesmo valor, prazo menor` : undefined}
            />
            <PosTile titulo="Meses restantes" valor={String(pos.mesesCom)} sub={`eram ${pos.mesesSem}`} />
            <PosTile
              titulo="Quitação"
              valor={quitacaoCom ? mesCurto(quitacaoCom) : '—'}
              sub={quitacaoBase ? `era ${mesCurto(quitacaoBase)}` : undefined}
            />
            <PosTile titulo="Juros a pagar" valor={formatBRL(pos.jurosCom)} sub={`eram ${formatBRL(pos.jurosSem)}`} />
          </div>
        </>
      )}
    </div>
  )
}

function PosTile({ titulo, valor, sub }: { titulo: string; valor: string; sub?: string }) {
  return (
    <div className="rounded-xl bg-gray-50 dark:bg-gray-800/60 p-2.5 min-w-0">
      <p className="text-[10px] text-gray-500 dark:text-gray-400">{titulo}</p>
      <p className="text-sm font-bold text-gray-800 dark:text-gray-100 mt-0.5 truncate">{valor}</p>
      {sub && <p className="text-[10px] text-gray-400 dark:text-gray-500 leading-tight">{sub}</p>}
    </div>
  )
}
