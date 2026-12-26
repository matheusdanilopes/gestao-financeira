'use client'

import MonthField from '@/components/MonthField'
import { useMemo, useState } from 'react'
import { AlertTriangle, CheckCircle2, Pencil } from 'lucide-react'
import { formatBRL, formatarMoedaInput, mascaraMoeda, parseMoeda } from '@/lib/format'
import { InfoPopover } from '@/components/InfoPopover'
import { planejarMeta, type PrestacaoRegistrada } from '@/lib/financiamento/calculo'
import type { ConfigFinanciamento, FontesMeta } from '@/lib/financiamento/contrato'
import type { AporteRealizado } from '@/lib/financiamento/dados'
import { CARD_CLASS, INPUT_CLASS, mesCurto, pct } from '@/components/imovel/formato'
import { parsePct, pctInput } from './ParametrosSheet'

interface Props {
  config: ConfigFinanciamento
  registradas: PrestacaoRegistrada[]
  extras: AporteRealizado[]
  mesHoje: string
  bloqueado: boolean
  onMudou: () => void
}

export default function MetaFinanciamento({ config, registradas, extras, mesHoje, bloqueado, onMudou }: Props) {
  const f = config.fontes
  const alvo = config.metaQuitacao ?? '2028-12'
  const [editando, setEditando] = useState(false)

  const plano = useMemo(
    () => planejarMeta({ config, registradas, extras, mesAtual: mesHoje, alvo }),
    [config, registradas, extras, mesHoje, alvo],
  )
  const semFontes = f.fgtsSaldo <= 0 && f.fgtsEsposaSaldo <= 0 && f.reservaSaldo <= 0 && f.reservaAporteMensal <= 0
  const atingida = plano.falta <= 0

  return (
    <div className={CARD_CLASS}>
      <div className="flex items-center gap-2 mb-1">
        <h2 className="text-base font-semibold text-gray-800 dark:text-gray-100 flex-1 flex items-center gap-1.5">
          Meta de quitação · {mesCurto(alvo)}
          <InfoPopover texto={`O plano usa o FGTS de cada um assim que estiver liberado (24 meses depois do último uso), rendendo ${pct(f.fgtsJurosAA, 0)} a.a. + TR até lá, e abate do saldo com “reduzir prazo”. A reserva rende ${pct(f.reservaPctCdi, 0)} do CDI (${pct(f.cdiAA, 2)} a.a., bruto) com os aportes mensais e é usada para quitar no mês-alvo. Falta = saldo devedor no mês-alvo − reserva acumulada. Valores do saque-aniversário ficam fora: informe só o saldo disponível para amortizar.`} />
        </h2>
        {!bloqueado && (
          <button onClick={() => setEditando(v => !v)} aria-label="Editar meta e fontes" className="tap-scale p-2 -m-1 rounded-full text-gray-400 hover:text-gray-600">
            <Pencil className="w-4 h-4" />
          </button>
        )}
      </div>

      {editando && <FormFontes config={config} alvo={alvo} onFechar={() => setEditando(false)} onSalvo={onMudou} />}

      {!editando && semFontes && (
        <p className="text-xs text-gray-500 dark:text-gray-400 mt-2">
          Cadastre o saldo do FGTS e da reserva (lápis acima) para ver quanto falta para quitar em {mesCurto(alvo)}.
        </p>
      )}

      <div className="grid grid-cols-2 gap-2 mt-3">
        <Tile titulo={`Saldo devedor em ${mesCurto(alvo)}`} valor={formatBRL(plano.saldoNoAlvo)} sub={plano.usoFgts || plano.usoFgtsEsposa ? 'já com o FGTS abatido' : 'sem FGTS no plano'} />
        <Tile titulo="Reserva no mês-alvo" valor={formatBRL(plano.reservaNoAlvo)} sub={`${formatBRL(f.reservaSaldo)} hoje + ${formatBRL(f.reservaAporteMensal)}/mês`} />
      </div>

      <div className={`mt-2 rounded-2xl p-3 ${atingida ? 'bg-emerald-50 dark:bg-emerald-900/20' : 'bg-orange-50 dark:bg-orange-900/20'}`}>
        {atingida ? (
          <p className="flex items-center gap-1.5 text-sm font-semibold text-emerald-700 dark:text-emerald-300">
            <CheckCircle2 className="w-4 h-4" /> As fontes cadastradas quitam até {mesCurto(alvo)}.
          </p>
        ) : (
          <>
            <p className="text-xs text-orange-700 dark:text-orange-300">Falta para quitar em {mesCurto(alvo)}</p>
            <p className="text-xl font-bold text-gray-900 dark:text-white">{formatBRL(plano.falta)}</p>
            <p className="text-xs text-gray-600 dark:text-gray-300">
              ≈ {formatBRL(plano.guardarPorMes)} a mais por mês na reserva nos próximos {plano.mesesAteAlvo} meses
            </p>
          </>
        )}
      </div>

      <ul className="mt-3 space-y-1.5 text-xs">
        <LinhaFgts nome="FGTS (Matheus)" saldo={f.fgtsSaldo} liberacao={plano.liberacaoFgts} uso={plano.usoFgts} mesHoje={mesHoje} alvo={alvo} />
        <LinhaFgts nome="FGTS (esposa)" saldo={f.fgtsEsposaSaldo} liberacao={plano.liberacaoFgtsEsposa} uso={plano.usoFgtsEsposa} mesHoje={mesHoje} alvo={alvo} />
      </ul>
    </div>
  )
}

function LinhaFgts({ nome, saldo, liberacao, uso, mesHoje, alvo }: {
  nome: string; saldo: number; liberacao: string | null; uso: { mes: string; valor: number } | null; mesHoje: string; alvo: string
}) {
  const bloqueado = liberacao !== null && liberacao > mesHoje
  return (
    <li className="flex items-start gap-1.5 text-gray-600 dark:text-gray-300">
      {bloqueado
        ? <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0 mt-0.5" />
        : <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />}
      <span>
        <b>{nome}</b>: {formatBRL(saldo)} ·{' '}
        {bloqueado ? `liberado a partir de ${mesCurto(liberacao!)} (24 meses desde o último uso)` : 'liberado para amortizar'}
        {uso ? ` · no plano: ${formatBRL(uso.valor)} em ${mesCurto(uso.mes)}` : saldo > 0 && liberacao && liberacao > alvo ? ' · não libera antes da meta' : ''}
      </span>
    </li>
  )
}

function Tile({ titulo, valor, sub }: { titulo: string; valor: string; sub?: string }) {
  return (
    <div className="rounded-2xl bg-gray-50 dark:bg-gray-800/60 p-3 min-w-0">
      <p className="text-xs text-gray-500 dark:text-gray-400">{titulo}</p>
      <p className="text-sm font-bold text-gray-800 dark:text-gray-100 mt-0.5 truncate">{valor}</p>
      {sub && <p className="text-xs text-gray-400 dark:text-gray-500 mt-0.5 leading-tight">{sub}</p>}
    </div>
  )
}

function FormFontes({ config, alvo, onFechar, onSalvo }: { config: ConfigFinanciamento; alvo: string; onFechar: () => void; onSalvo: () => void }) {
  const f = config.fontes
  const [meta, setMeta] = useState(alvo)
  const [v, setV] = useState({
    fgtsSaldo: formatarMoedaInput(f.fgtsSaldo),
    fgtsUltimoUso: f.fgtsUltimoUso ?? '',
    fgtsEsposaSaldo: formatarMoedaInput(f.fgtsEsposaSaldo),
    fgtsEsposaUltimoUso: f.fgtsEsposaUltimoUso ?? '',
    reservaSaldo: formatarMoedaInput(f.reservaSaldo),
    reservaAporteMensal: formatarMoedaInput(f.reservaAporteMensal),
    reservaPctCdi: pctInput(f.reservaPctCdi, 0),
    cdiAA: pctInput(f.cdiAA, 2),
  })
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const moeda = ['fgtsSaldo', 'fgtsEsposaSaldo', 'reservaSaldo', 'reservaAporteMensal'].includes(k)
    setV(s => ({ ...s, [k]: moeda ? mascaraMoeda(e.target.value) : e.target.value }))
  }

  async function salvar() {
    const din = (t: string) => { const n = parseMoeda(t); return Number.isFinite(n) ? n : 0 }
    const fontes: Partial<FontesMeta> = {
      fgtsSaldo: din(v.fgtsSaldo),
      fgtsUltimoUso: v.fgtsUltimoUso || null,
      fgtsEsposaSaldo: din(v.fgtsEsposaSaldo),
      fgtsEsposaUltimoUso: v.fgtsEsposaUltimoUso || null,
      reservaSaldo: din(v.reservaSaldo),
      reservaAporteMensal: din(v.reservaAporteMensal),
      reservaPctCdi: parsePct(v.reservaPctCdi),
      cdiAA: parsePct(v.cdiAA),
    }
    if (!(fontes.reservaPctCdi! >= 0) || !(fontes.cdiAA! >= 0)) { setErro('Rendimento inválido.'); return }
    if (!/^\d{4}-\d{2}$/.test(meta)) { setErro('Informe o mês da meta.'); return }
    setSalvando(true); setErro(null)
    try {
      const res = await fetch('/api/financiamento', {
        method: 'PATCH', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ metaQuitacao: meta, fontes }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.error ?? 'Falha ao salvar')
      onSalvo(); onFechar()
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Falha ao salvar')
    } finally { setSalvando(false) }
  }

  const campo = (rotulo: string, k: keyof typeof v, tipo: 'moeda' | 'mes' | 'pct') => (
    <label className="block min-w-0">
      <span className="text-xs text-gray-500 dark:text-gray-400">{rotulo}</span>
      {tipo === 'mes' ? (
        <MonthField
          opcional
          ariaLabel={rotulo}
          value={v[k]}
          onChange={mes => setV(s => ({ ...s, [k]: mes }))}
          className={`${INPUT_CLASS} mt-0.5`}
        />
      ) : (
        <input
          type="text"
          inputMode={tipo === 'moeda' ? 'numeric' : 'decimal'}
          value={v[k]}
          onChange={set(k)}
          className={`${INPUT_CLASS} mt-0.5`}
        />
      )}
    </label>
  )

  return (
    <div className="mt-3 rounded-2xl bg-gray-50 dark:bg-gray-800/60 p-3 space-y-2">
      <label className="block">
        <span className="text-xs text-gray-500 dark:text-gray-400">Quitar até</span>
        <MonthField ariaLabel="Quitar até" value={meta} onChange={setMeta} className={`${INPUT_CLASS} mt-0.5`} />
      </label>
      <div className="grid grid-cols-2 gap-2">
        {campo('FGTS Matheus (R$)', 'fgtsSaldo', 'moeda')}
        {campo('Último uso', 'fgtsUltimoUso', 'mes')}
        {campo('FGTS esposa (R$)', 'fgtsEsposaSaldo', 'moeda')}
        {campo('Último uso', 'fgtsEsposaUltimoUso', 'mes')}
        {campo('Reserva hoje (R$)', 'reservaSaldo', 'moeda')}
        {campo('Aporte mensal (R$)', 'reservaAporteMensal', 'moeda')}
        {campo('Rende (% do CDI)', 'reservaPctCdi', 'pct')}
        {campo('CDI (% a.a.)', 'cdiAA', 'pct')}
      </div>
      <p className="text-xs text-gray-400 dark:text-gray-500">Saldos do FGTS sem o que foi sacado no saque-aniversário.</p>
      {erro && <p className="text-xs text-red-600">{erro}</p>}
      <div className="flex gap-2">
        <button onClick={onFechar} className="tap-scale px-4 py-2.5 rounded-xl text-sm font-semibold text-gray-500 bg-white dark:bg-gray-900">Cancelar</button>
        <button onClick={salvar} disabled={salvando} className="tap-scale flex-1 py-2.5 rounded-xl text-sm font-semibold text-white bg-primary-600 disabled:opacity-50">
          {salvando ? 'Salvando…' : 'Salvar'}
        </button>
      </div>
    </div>
  )
}
