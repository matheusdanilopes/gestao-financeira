'use client'

import { useMemo, useState } from 'react'
import { AlertTriangle, Calculator, ChevronDown, Plus, Save, Trash2, X } from 'lucide-react'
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
  /** Campo de nome aberto: 'novo' (salvar como novo) ou null. */
  const [nomeando, setNomeando] = useState(false)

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
    setNomeando(false)
    setMsg(null)
  }

  async function salvar(comoNovo: boolean) {
    if (!nome.trim()) { setMsg({ tipo: 'erro', texto: 'Dê um nome ao cenário.' }); return }
    if (validos.length === 0) { setMsg({ tipo: 'erro', texto: 'Inclua ao menos um aporte com valor.' }); return }
    setSalvando(true); setMsg(null)
    try {
      const res = await fetch('/api/financiamento/cenario', {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: comoNovo ? null : cenarioId, nome: nome.trim(), aportes: validos }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.error ?? 'Falha ao salvar')
      setCenarioId(json.id ?? cenarioId)
      setNomeando(false)
      setMsg({ tipo: 'ok', texto: comoNovo ? `Cenário “${nome.trim()}” salvo.` : 'Alterações salvas.' })
      onMudou()
    } catch (e) {
      setMsg({ tipo: 'erro', texto: e instanceof Error ? e.message : 'Falha ao salvar' })
    } finally { setSalvando(false) }
  }

  async function excluir(cen: CenarioSalvo) {
    if (!confirm(`Excluir o cenário "${cen.nome}"?`)) return
    const res = await fetch(`/api/financiamento/cenario?id=${cen.id}`, { method: 'DELETE', credentials: 'include' })
    if (res.ok) {
      if (cen.id === cenarioId) limpar()
      onMudou()
    }
  }

  function limpar() {
    setAportes([novoAporte(mesHoje)])
    setNome('')
    setCenarioId(null)
    setNomeando(false)
    setMsg(null)
  }

  const cenarioAtual = cenarios.find(x => x.id === cenarioId) ?? null

  return (
    <div className={CARD_CLASS}>
      <div className="flex items-center gap-2 mb-3">
        <div className="w-8 h-8 rounded-full bg-violet-50 dark:bg-violet-900/30 flex items-center justify-center">
          <Calculator className="w-4 h-4 text-violet-600 dark:text-violet-400" />
        </div>
        <h2 className="text-base font-semibold text-gray-800 dark:text-gray-100 flex-1 flex items-center gap-1.5">
          Simular amortização extra
          <InfoPopover texto="Informe um ou mais aportes (valor, data e fonte). Cada um abate o saldo depois da prestação do mês, com a opção “reduzir prazo”: a prestação continua a mesma e o prazo encolhe. A comparação é com a projeção atual (que já inclui as amortizações realizadas). Juros economizados = juros que deixam de ser pagos até a quitação. O FGTS só pode ser usado 24 meses depois do último uso." />
        </h2>
      </div>

      {/* Cenários: troca com um toque */}
      <div className="-mx-4 px-4 flex gap-1.5 overflow-x-auto pb-1 mb-3 [scrollbar-width:none]" role="radiogroup" aria-label="Cenários">
        <Chip ativo={cenarioId === null} onClick={limpar}>
          <Plus className="w-3 h-3" /> Novo
        </Chip>
        {cenarios.map(cen => (
          <Chip key={cen.id} ativo={cen.id === cenarioId} onClick={() => carregar(cen)}>{cen.nome}</Chip>
        ))}
      </div>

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

      {/* Resultado logo abaixo dos campos */}
      {pos ? (
        <Resultado base={base} com={com} c={c} pos={pos} />
      ) : (
        <div className="mt-3 rounded-2xl bg-gray-50 dark:bg-gray-800/60 p-3">
          <p className="text-[11px] text-gray-500 dark:text-gray-400">Hoje, sem aporte</p>
          <p className="text-sm font-bold text-gray-800 dark:text-gray-100">
            quita {base.quitacao ? mesCurto(base.quitacao) : '—'} · {base.mesesRestantes} meses · {formatBRL(base.jurosTotal)} de juros
          </p>
          <p className="text-[11px] text-gray-400 dark:text-gray-500 mt-1">Informe um valor para ver o efeito do aporte.</p>
        </div>
      )}

      {pos && (
        <>
          <button onClick={() => setVerAnos(v => !v)} aria-expanded={verAnos} className="tap-scale w-full mt-3 flex items-center justify-between text-xs font-semibold text-gray-600 dark:text-gray-300 py-1.5">
            Saldo no fim de cada ano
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

      {/* Salvar: o nome só é pedido na hora */}
      {!bloqueado && validos.length > 0 && (
        nomeando ? (
          <div className="flex gap-2 mt-3">
            <input
              autoFocus
              value={nome}
              onChange={e => setNome(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') salvar(true) }}
              className={`${INPUT_CLASS} flex-1`}
              placeholder="Nome do cenário"
              maxLength={80}
            />
            <button onClick={() => salvar(true)} disabled={salvando} className="tap-scale px-4 rounded-xl text-sm font-semibold text-white bg-primary-600 disabled:opacity-50">
              {salvando ? '…' : 'Salvar'}
            </button>
            <button onClick={() => setNomeando(false)} aria-label="Cancelar" className="tap-scale px-2 text-gray-400">
              <X className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <div className="flex gap-2 mt-3">
            {cenarioAtual ? (
              <>
                <button onClick={() => salvar(false)} disabled={salvando} className="tap-scale flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-xl text-sm font-semibold text-white bg-primary-600 disabled:opacity-50">
                  <Save className="w-4 h-4" /> {salvando ? 'Salvando…' : 'Salvar alterações'}
                </button>
                <button onClick={() => { setNome(''); setNomeando(true); setMsg(null) }} className="tap-scale px-3 rounded-xl text-xs font-semibold text-primary-700 dark:text-primary-300 bg-primary-50 dark:bg-primary-900/30">
                  Salvar como novo
                </button>
                <button onClick={() => excluir(cenarioAtual)} aria-label="Excluir cenário" className="tap-scale px-2.5 rounded-xl text-gray-400 hover:text-red-500 bg-gray-50 dark:bg-gray-800/60">
                  <Trash2 className="w-4 h-4" />
                </button>
              </>
            ) : (
              <button onClick={() => { setNome(''); setNomeando(true); setMsg(null) }} className="tap-scale flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-xl text-sm font-semibold text-primary-700 dark:text-primary-300 bg-primary-50 dark:bg-primary-900/30">
                <Save className="w-4 h-4" /> Salvar cenário
              </button>
            )}
          </div>
        )
      )}
      {msg && <p className={`mt-2 text-xs ${msg.tipo === 'ok' ? 'text-emerald-600' : 'text-red-600'}`}>{msg.texto}</p>}

      {extras.length > 0 && (
        <p className="text-[10px] text-gray-400 dark:text-gray-500 mt-3">
          A base já considera {extras.length} amortização(ões) realizada(s), a última em {dataBr(extras.at(-1)!.data)}.
        </p>
      )}
    </div>
  )
}

function Chip({ ativo, onClick, children }: { ativo: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      role="radio"
      aria-checked={ativo}
      onClick={onClick}
      className={`tap-scale shrink-0 flex items-center gap-1 text-xs font-semibold px-3 py-1.5 rounded-full whitespace-nowrap ${ativo
        ? 'bg-violet-600 text-white'
        : 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300'}`}
    >
      {children}
    </button>
  )
}

function Resultado({ base, com, c, pos }: { base: Projecao; com: Projecao; c: ReturnType<typeof comparar>; pos: PosAmortizacao }) {
  const quitado = pos.saldoCom <= 0
  const reducao = pos.saldoSem > 0 ? 1 - pos.saldoCom / pos.saldoSem : 0
  const porReal = c.totalAportes > 0 ? (c.economiaLiquida + c.totalAportes) / c.totalAportes : 0
  return (
    <div className="mt-3 rounded-2xl border border-violet-100 dark:border-violet-900/40 bg-violet-50/40 dark:bg-violet-900/10 p-3">
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-lg font-bold text-gray-900 dark:text-white">
          Quita {com.quitacao ? mesCurto(com.quitacao) : '—'}
        </p>
        <p className="text-[11px] text-gray-500 dark:text-gray-400">era {base.quitacao ? mesCurto(base.quitacao) : '—'}</p>
      </div>
      <div className="flex flex-wrap gap-1.5 mt-1.5">
        <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300">
          −{c.mesesEconomizados} meses ({duracao(Math.max(0, c.mesesEconomizados))})
        </span>
        <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300">
          −{formatBRL(c.jurosEconomizados)} de juros
        </span>
      </div>

      <div className="border-t border-violet-100 dark:border-violet-900/40 mt-3 pt-3">
        <p className="text-[11px] font-semibold text-violet-700 dark:text-violet-300">Depois da amortização · {mesCurto(pos.mes)}</p>
        {quitado ? (
          <p className="text-sm font-bold text-emerald-600 dark:text-emerald-400 mt-1">Financiamento quitado com este aporte.</p>
        ) : (
          <>
            <p className="text-xl font-bold text-gray-900 dark:text-white mt-0.5">{formatBRL(pos.saldoCom)}</p>
            <p className="text-[11px] text-gray-500 dark:text-gray-400">
              saldo devedor · sem aporte seria {formatBRL(pos.saldoSem)} (<span className="font-semibold text-emerald-600 dark:text-emerald-400">−{pct(reducao, 1)}</span>)
            </p>
            <dl className="mt-2 divide-y divide-violet-100/70 dark:divide-violet-900/30">
              <PosLinha titulo="Próxima prestação" valor={pos.proxima ? formatBRL(pos.proxima.total) : '—'} antes="mesmo valor" />
              <PosLinha titulo="Meses restantes" valor={String(pos.mesesCom)} antes={`eram ${pos.mesesSem}`} />
              <PosLinha titulo="Juros a pagar" valor={formatBRL(pos.jurosCom)} antes={`eram ${formatBRL(pos.jurosSem)}`} />
            </dl>
          </>
        )}
        <p className="text-[10px] text-gray-500 dark:text-gray-400 mt-2">
          {formatBRL(c.totalAportes)} aportados evitam {formatBRL(porReal * c.totalAportes)} em prestações futuras ({formatBRL(porReal)} por real, com seguro e taxa).
        </p>
      </div>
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

function PosLinha({ titulo, valor, antes }: { titulo: string; valor: string; antes: string }) {
  return (
    <div className="flex items-baseline justify-between gap-2 py-1.5">
      <dt className="text-[11px] text-gray-500 dark:text-gray-400">{titulo}</dt>
      <dd className="text-right">
        <span className="text-sm font-bold text-gray-800 dark:text-gray-100">{valor}</span>
        <span className="ml-1.5 text-[10px] text-gray-400 dark:text-gray-500">{antes}</span>
      </dd>
    </div>
  )
}
