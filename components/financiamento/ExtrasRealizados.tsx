'use client'

import SelectField from '@/components/SelectField'
import { useConfirmar } from '@/components/ConfirmSheet'
import { useState } from 'react'
import { AlertTriangle, Plus, Trash2 } from 'lucide-react'
import { formatBRL, mascaraMoeda, parseMoeda } from '@/lib/format'
import { InfoPopover } from '@/components/InfoPopover'
import { alertasFgts, type Ancora } from '@/lib/financiamento/calculo'
import { FONTE_LABEL, type ConfigFinanciamento, type FonteAporte } from '@/lib/financiamento/contrato'
import type { AporteRealizado } from '@/lib/financiamento/dados'
import { CARD_CLASS, INPUT_CLASS, dataBr, hojeIso } from '@/components/imovel/formato'

interface Props {
  config: ConfigFinanciamento
  /** Ponto de partida da projeção: aportes até ele já estão no saldo. */
  ancora: Ancora
  extras: AporteRealizado[]
  bloqueado: boolean
  onMudou: () => void
}

export default function ExtrasRealizados({ config, ancora, extras, bloqueado, onMudou }: Props) {
  const confirmar = useConfirmar()
  const [aberto, setAberto] = useState(false)
  const [data, setData] = useState(hojeIso())
  const [valor, setValor] = useState('')
  const [fonte, setFonte] = useState<FonteAporte>('fgts')
  const [obs, setObs] = useState('')
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)

  const valorNum = parseMoeda(valor)
  const alerta = valorNum > 0 ? alertasFgts([{ data, valor: valorNum, fonte }], config.fontes)[0] : undefined

  async function adicionar() {
    if (!(valorNum > 0)) { setErro('Informe o valor.'); return }
    setSalvando(true); setErro(null)
    try {
      const res = await fetch('/api/financiamento/extra', {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ data, valor: valorNum, fonte, observacao: obs }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.error ?? 'Falha ao salvar')
      // FGTS usado: a carência de 24 meses passa a contar desta data.
      if (fonte === 'fgts' || fonte === 'fgts_esposa') {
        const chave = fonte === 'fgts' ? 'fgtsUltimoUso' : 'fgtsEsposaUltimoUso'
        const atual = config.fontes[chave]
        if (!atual || data.slice(0, 7) > atual) {
          await fetch('/api/financiamento', {
            method: 'PATCH', credentials: 'include', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ fontes: { [chave]: data.slice(0, 7) } }),
          }).catch(() => {})
        }
      }
      setValor(''); setObs(''); setAberto(false)
      onMudou()
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Falha ao salvar')
    } finally { setSalvando(false) }
  }

  async function remover(a: AporteRealizado) {
    if (!(await confirmar({ titulo: 'Remover amortização?', descricao: `${formatBRL(a.valor)} em ${dataBr(a.data)}`, botao: 'Remover' }))) return
    const res = await fetch(`/api/financiamento/extra?id=${a.id}`, { method: 'DELETE', credentials: 'include' })
    if (res.ok) onMudou()
    else setErro('Falha ao remover')
  }

  return (
    <div className={CARD_CLASS}>
      <div className="flex items-center gap-2 mb-1">
        <h2 className="text-base font-semibold text-gray-800 dark:text-gray-100 flex-1 flex items-center gap-1.5">
          Amortizações extras realizadas
          <InfoPopover texto="Registre cada aporte feito na Caixa (FGTS, reserva ou outro) com a opção “reduzir prazo”. O app abate o valor do saldo depois da prestação do mês e recalcula os meses restantes. Aportes anteriores à última prestação com saldo do extrato já estão nesse saldo e não são abatidos de novo. Usar FGTS atualiza a data do último uso (carência de 24 meses)." />
        </h2>
        {!bloqueado && (
          <button onClick={() => setAberto(v => !v)} aria-label="Registrar amortização" className="tap-scale p-2 -m-1 rounded-full bg-sky-50 dark:bg-sky-900/30 text-sky-600 dark:text-sky-400">
            <Plus className="w-4 h-4" />
          </button>
        )}
      </div>

      {aberto && (
        <div className="mt-3 rounded-2xl bg-gray-50 dark:bg-gray-800/60 p-3 space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="text-xs text-gray-500 dark:text-gray-400">Valor (R$)</span>
              <input inputMode="numeric" value={valor} onChange={e => setValor(mascaraMoeda(e.target.value))} className={`${INPUT_CLASS} mt-1`} placeholder="0,00" />
            </label>
            <label className="block">
              <span className="text-xs text-gray-500 dark:text-gray-400">Data</span>
              <input type="date" value={data} onChange={e => setData(e.target.value)} className={`${INPUT_CLASS} mt-1`} />
            </label>
          </div>
          <label className="block">
            <span className="text-xs text-gray-500 dark:text-gray-400">Origem</span>
            <SelectField
              ariaLabel="Origem"
              value={fonte}
              onChange={v => setFonte(v as FonteAporte)}
              options={(Object.keys(FONTE_LABEL) as FonteAporte[]).map(f => ({ value: f, label: FONTE_LABEL[f] }))}
              className={`${INPUT_CLASS} mt-1`}
            />
          </label>
          <input value={obs} onChange={e => setObs(e.target.value)} className={INPUT_CLASS} placeholder="Observação (opcional)" maxLength={200} />
          {alerta && (
            <p className="flex gap-1.5 text-xs text-amber-700 dark:text-amber-400">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" /> {alerta.mensagem}
            </p>
          )}
          <button onClick={adicionar} disabled={salvando} className="tap-scale w-full py-2.5 rounded-xl text-sm font-semibold text-white bg-primary-600 disabled:opacity-50">
            {salvando ? 'Salvando…' : 'Registrar e recalcular'}
          </button>
        </div>
      )}

      {erro && <p className="mt-2 text-xs text-red-600">{erro}</p>}

      {extras.length === 0 ? (
        <p className="text-xs text-gray-400 dark:text-gray-500 mt-2">Nenhuma amortização extra registrada desde a prestação {ancora.numero}.</p>
      ) : (
        <ul className="mt-3 space-y-1.5">
          {[...extras].reverse().map(a => (
            <li key={a.id} className="flex items-center gap-2 rounded-xl bg-gray-50 dark:bg-gray-800/60 px-2.5 py-2">
              <div className="flex-1 min-w-0">
                <p className="text-xs font-semibold text-gray-700 dark:text-gray-200">{formatBRL(a.valor)} · {FONTE_LABEL[a.fonte]}</p>
                <p className="text-xs text-gray-400 dark:text-gray-500 truncate">
                  {dataBr(a.data)}{a.observacao ? ` · ${a.observacao}` : ''}
                  {a.data <= ancora.vencimento ? ' · já incluída no saldo do extrato' : ''}
                </p>
              </div>
              <button onClick={() => remover(a)} aria-label="Remover" className="tap-scale p-1.5 text-gray-400 hover:text-red-500">
                <Trash2 className="w-4 h-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
