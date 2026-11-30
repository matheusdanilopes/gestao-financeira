'use client'

import { useState } from 'react'
import { Percent, RefreshCw } from 'lucide-react'
import { InfoPopover } from '@/components/InfoPopover'
import type { Indices, NomeIndice, ResumoImovel } from '@/lib/imovel/correcao'
import { CARD_CLASS, INPUT_CLASS, dataBr, mesCurto, pct, pctBruto } from './formato'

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
}

export default function IndicesImovel(props: Props) {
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
    await props.onSalvarManual(indiceManual, mesManual, v)
    setValorManual('')
    setMsg('Índice salvo.')
  }

  return (
    <div className={CARD_CLASS}>
      <div className="flex items-center gap-2 mb-1">
        <div className="w-8 h-8 rounded-full bg-amber-50 dark:bg-amber-900/30 flex items-center justify-center">
          <Percent className="w-4 h-4 text-amber-600 dark:text-amber-400" />
        </div>
        <h2 className="text-base font-semibold text-gray-800 dark:text-gray-100 flex-1 flex items-center gap-1.5">
          Índices de correção
          <InfoPopover texto="INCC-M (até o Habite-se) e IGP-M (depois) vêm do Banco Central (séries 7456 e 189) e são atualizados ao abrir a tela. Se o Banco Central estiver fora, lance o índice à mão. Variações negativas não reduzem o saldo (cláusula 2.7.4)." />
        </h2>
        <button
          onClick={onAtualizar}
          disabled={atualizando}
          aria-label="Atualizar índices"
          className="tap-scale p-2 rounded-full text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800 disabled:opacity-50"
        >
          <RefreshCw className={`w-4 h-4 ${atualizando ? 'animate-spin' : ''}`} />
        </button>
      </div>
      <p className="text-xs text-gray-400 dark:text-gray-500 mb-3 ml-10">
        {ultimaAtualizacao ? `Atualizado em ${dataBr(ultimaAtualizacao)}` : 'Ainda não atualizado'}
        {erroAtualizacao && <span className="text-amber-600"> · {erroAtualizacao}</span>}
      </p>

      {ultimos.length > 0 ? (
        <div className="grid grid-cols-4 gap-1.5">
          {ultimos.map(m => (
            <div key={m} className="rounded-xl bg-gray-50 dark:bg-gray-800/60 px-2 py-1.5 text-center">
              <p className="text-[10px] text-gray-500 dark:text-gray-400">{mesCurto(m)}</p>
              <p className={`text-xs font-bold ${indices['INCC-M'][m] < 0 ? 'text-emerald-600' : 'text-gray-800 dark:text-gray-100'}`}>
                {pctBruto(indices['INCC-M'][m])}
              </p>
              {fontes[`INCC-M|${m}`] === 'manual' && <p className="text-[9px] text-amber-600">manual</p>}
            </div>
          ))}
        </div>
      ) : (
        <p className="text-xs text-gray-400">Nenhum INCC-M carregado ainda.</p>
      )}

      {resumo.mesAjusteBoleto && (
        <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-3">
          Boleto de {mesCurto(resumo.mesAjusteBoleto)} vs. índices:{' '}
          <b className={Math.abs(resumo.ajusteBoleto - 1) < 0.0005 ? 'text-emerald-600' : 'text-amber-600'}>
            {resumo.ajusteBoleto >= 1 ? '+' : ''}{pct(resumo.ajusteBoleto - 1, 2)}
          </b>
          {Math.abs(resumo.ajusteBoleto - 1) < 0.0005 ? ' (bate)' : ' — a projeção usa a correção do boleto.'}
        </p>
      )}

      {pendentes.length > 0 && (
        <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-2">
          Aguardando publicação: {pendentes.map(mesCurto).join(', ')} (usando a taxa do cenário).
        </p>
      )}

      <details className="mt-3 group">
        <summary className="text-xs font-semibold text-primary-600 dark:text-primary-400 cursor-pointer select-none">
          Lançar índice manualmente · Habite-se
        </summary>
        <div className="mt-3 space-y-3">
          <div className="grid grid-cols-3 gap-2">
            <select value={indiceManual} onChange={e => setIndiceManual(e.target.value as NomeIndice)} className={INPUT_CLASS} aria-label="Índice">
              <option value="INCC-M">INCC-M</option>
              <option value="IGP-M">IGP-M</option>
            </select>
            <input type="month" value={mesManual} onChange={e => setMesManual(e.target.value)} className={INPUT_CLASS} aria-label="Mês do índice" />
            <input inputMode="decimal" value={valorManual} onChange={e => setValorManual(e.target.value)} className={INPUT_CLASS} placeholder="% ex 0,35" aria-label="Variação em %" />
          </div>
          <button onClick={salvarManual} className="tap-scale w-full py-2 rounded-xl text-xs font-semibold bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200">
            Salvar índice
          </button>

          <label className="block pt-2 border-t border-gray-100 dark:border-gray-800">
            <span className="text-xs font-semibold text-gray-600 dark:text-gray-300">Data do Habite-se</span>
            <span className="block text-[10px] text-gray-400 mb-1">
              Depois dele a correção passa a ser IGP-M + 1% a.m. e o saldo vence em até 90 dias.
            </span>
            <div className="flex gap-2">
              <input type="date" value={habite} onChange={e => setHabite(e.target.value)} className={INPUT_CLASS} />
              <button
                onClick={async () => { await props.onSalvarHabiteSe(habite || null); setMsg('Habite-se salvo.') }}
                className="tap-scale px-4 rounded-xl text-xs font-semibold bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200"
              >
                Salvar
              </button>
            </div>
          </label>
          {msg && <p className="text-[11px] text-emerald-600">{msg}</p>}
        </div>
      </details>
    </div>
  )
}
