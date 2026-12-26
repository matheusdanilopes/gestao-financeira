'use client'

import { useState } from 'react'
import { RefreshCw, X } from 'lucide-react'
import MonthField from '@/components/MonthField'
import SelectField, { opcoesDe } from '@/components/SelectField'
import { BottomSheet } from '@/components/BottomSheet'
import { InfoPopover } from '@/components/InfoPopover'
import type { Indices, NomeIndice, ResumoImovel } from '@/lib/imovel/correcao'
import { INPUT_CLASS, dataBr, mesCurto, pct, pctBruto } from './formato'

interface Props {
  indices: Indices
  fontes: Record<string, 'bcb' | 'manual'>
  ultimaAtualizacao: string | null
  atualizando: boolean
  erroAtualizacao: string | null
  onAtualizar: () => void
  /** Meses de índice que o contrato já precisa e ainda não saíram. */
  pendentes: string[]
  habiteSe: string | null
  resumo: ResumoImovel
  onSalvarManual: (indice: NomeIndice, mes: string, variacao: number) => Promise<void>
  onSalvarHabiteSe: (data: string | null) => Promise<void>
  onClose: () => void
}

/** Engrenagem do Giardini: Habite-se e índices de correção (INCC-M/IGP-M). */
export default function ParametrosImovelSheet(props: Props) {
  const { indices, fontes, ultimaAtualizacao, atualizando, erroAtualizacao, onAtualizar, pendentes, habiteSe, resumo } = props
  const ultimos = Object.keys(indices['INCC-M']).sort().slice(-8).reverse()

  const [mesManual, setMesManual] = useState(pendentes[0] ?? '')
  const [valorManual, setValorManual] = useState('')
  const [indiceManual, setIndiceManual] = useState<NomeIndice>('INCC-M')
  const [habite, setHabite] = useState(habiteSe ?? '')
  const [msg, setMsg] = useState<string | null>(null)

  async function salvarManual() {
    const v = Number(valorManual.replace(',', '.'))
    if (!/^\d{4}-\d{2}$/.test(mesManual) || !Number.isFinite(v)) { setMsg('Informe o mês e a variação em %.'); return }
    try {
      await props.onSalvarManual(indiceManual, mesManual, v)
      setValorManual('')
      setMsg('Índice salvo.')
    } catch (e) {
      setMsg(e instanceof Error ? e.message : 'Falha ao salvar')
    }
  }

  async function salvarHabiteSe() {
    try {
      await props.onSalvarHabiteSe(habite || null)
      setMsg('Habite-se salvo.')
    } catch (e) {
      setMsg(e instanceof Error ? e.message : 'Falha ao salvar')
    }
  }

  return (
    <BottomSheet onClose={props.onClose} sheetClassName="max-h-[90vh] overflow-y-auto md:max-w-lg md:mx-auto">
      {close => (
        <div className="p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
          <div className="flex items-start justify-between gap-3 mb-4">
            <div>
              <p className="text-xs text-gray-500 dark:text-gray-400">Giardini 303</p>
              <h3 className="text-lg font-bold text-gray-900 dark:text-white">Habite-se e índices</h3>
            </div>
            <button onClick={close} aria-label="Fechar" className="tap-scale p-2 -m-2 text-gray-400">
              <X className="w-5 h-5" />
            </button>
          </div>

          <label className="block rounded-2xl bg-gray-50 dark:bg-gray-800/60 p-3 mb-4">
            <span className="text-xs font-semibold text-gray-700 dark:text-gray-200">Data do Habite-se</span>
            <span className="block text-xs text-gray-500 dark:text-gray-400 mb-2">
              Depois dele a correção passa a ser IGP-M + 1% a.m. e o saldo vence em até 90 dias.
            </span>
            <div className="flex gap-2">
              <input type="date" value={habite} onChange={e => setHabite(e.target.value)} className={INPUT_CLASS} />
              <button onClick={salvarHabiteSe} className="tap-scale px-4 rounded-xl text-xs font-semibold text-white bg-primary-600">
                Salvar
              </button>
            </div>
          </label>

          <div className="flex items-center gap-2 mb-1">
            <p className="text-xs font-semibold text-gray-700 dark:text-gray-200 flex-1 flex items-center gap-1.5">
              Índices de correção
              <InfoPopover texto="INCC-M (até o Habite-se) e IGP-M (depois) vêm do Banco Central (séries 7456 e 189) e são atualizados sozinhos a cada 12 h, ao abrir a tela. Se o Banco Central estiver fora, lance o índice à mão; enquanto o índice não sai, vale a taxa do cenário. Variações negativas não reduzem o saldo (cláusula 2.7.4)." />
            </p>
            <button
              onClick={onAtualizar}
              disabled={atualizando}
              className="tap-scale flex items-center gap-1.5 text-xs font-semibold text-primary-600 dark:text-primary-400 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${atualizando ? 'animate-spin' : ''}`} />
              {atualizando ? 'Consultando…' : 'Atualizar agora'}
            </button>
          </div>
          <p className="text-xs text-gray-400 dark:text-gray-500 mb-2">
            {ultimaAtualizacao ? `Banco Central consultado em ${dataBr(ultimaAtualizacao)}` : 'Ainda não atualizado'}
            {erroAtualizacao && <span className="text-amber-600"> · {erroAtualizacao}</span>}
          </p>

          {ultimos.length > 0 ? (
            <div className="grid grid-cols-4 gap-1.5">
              {ultimos.map(m => (
                <div key={m} className="rounded-xl bg-gray-50 dark:bg-gray-800/60 px-2 py-1.5 text-center">
                  <p className="text-xs text-gray-500 dark:text-gray-400">{mesCurto(m)}</p>
                  <p className={`text-xs font-bold ${indices['INCC-M'][m] < 0 ? 'text-emerald-600' : 'text-gray-800 dark:text-gray-100'}`}>
                    {pctBruto(indices['INCC-M'][m])}
                  </p>
                  {fontes[`INCC-M|${m}`] === 'manual' && <p className="text-xs text-amber-600">manual</p>}
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-gray-400">Nenhum INCC-M carregado ainda.</p>
          )}

          {resumo.mesAjusteBoleto && (
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-3">
              Boleto de {mesCurto(resumo.mesAjusteBoleto)} vs. índices:{' '}
              <b className={Math.abs(resumo.ajusteBoleto - 1) < 0.0005 ? 'text-emerald-600' : 'text-amber-600'}>
                {resumo.ajusteBoleto >= 1 ? '+' : ''}{pct(resumo.ajusteBoleto - 1, 2)}
              </b>
              {Math.abs(resumo.ajusteBoleto - 1) < 0.0005 ? ' (bate)' : ' — a projeção usa a correção do boleto.'}
            </p>
          )}

          {pendentes.length > 0 && (
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-2">
              Aguardando publicação: {pendentes.map(mesCurto).join(', ')} (usando a taxa do cenário).
            </p>
          )}

          <details className="mt-4 rounded-2xl border border-gray-100 dark:border-gray-800 px-3 py-2.5">
            <summary className="text-xs font-semibold text-gray-700 dark:text-gray-200 cursor-pointer select-none">
              Lançar índice manualmente
            </summary>
            <div className="mt-3 space-y-2">
              <div className="grid grid-cols-3 gap-2">
                <SelectField
                  ariaLabel="Índice"
                  value={indiceManual}
                  onChange={v => setIndiceManual(v as NomeIndice)}
                  options={opcoesDe(['INCC-M', 'IGP-M'])}
                  className={INPUT_CLASS}
                />
                <MonthField value={mesManual} onChange={setMesManual} className={INPUT_CLASS} ariaLabel="Mês do índice" />
                <input inputMode="decimal" value={valorManual} onChange={e => setValorManual(e.target.value)} className={INPUT_CLASS} placeholder="% ex 0,35" aria-label="Variação em %" />
              </div>
              <button onClick={salvarManual} className="tap-scale w-full py-2 rounded-xl text-xs font-semibold bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200">
                Salvar índice
              </button>
            </div>
          </details>

          {msg && <p className="mt-3 text-xs text-emerald-600">{msg}</p>}
        </div>
      )}
    </BottomSheet>
  )
}
