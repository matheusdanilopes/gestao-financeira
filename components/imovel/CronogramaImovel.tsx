'use client'

import { useMemo, useState } from 'react'
import { CalendarRange, CheckCircle2, Clock, AlertTriangle } from 'lucide-react'
import { formatBRL } from '@/lib/format'
import { InfoPopover } from '@/components/InfoPopover'
import type { ParcelaCalculada, ResultadoImovel } from '@/lib/imovel/correcao'
import { CARD_CLASS, dataBr, mesCurto, pct } from './formato'

type Filtro = 'todos' | 'abertos' | 'pagos'

interface Props {
  resultado: ResultadoImovel
  mesHoje: string
  onAbrirParcela: (id: string) => void
}

const STATUS = {
  paga: { Icon: CheckCircle2, texto: 'Paga', cls: 'text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-900/20' },
  aberta: { Icon: Clock, texto: 'A vencer', cls: 'text-gray-500 dark:text-gray-400 bg-gray-100 dark:bg-gray-800' },
  atrasada: { Icon: AlertTriangle, texto: 'Vencida', cls: 'text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-900/20' },
} as const

export default function CronogramaImovel({ resultado, mesHoje, onAbrirParcela }: Props) {
  const [filtro, setFiltro] = useState<Filtro>('todos')

  const linhas = useMemo(() => {
    const porMes = new Map<string, ParcelaCalculada[]>()
    for (const p of resultado.parcelas) {
      const arr = porMes.get(p.mes) ?? []
      arr.push(p)
      porMes.set(p.mes, arr)
    }
    const evolucao = new Map(resultado.evolucao.map(e => [e.mes, e]))
    return resultado.meses
      .map(m => {
        const todas = porMes.get(m.mes) ?? []
        const parcelas = todas.filter(p =>
          filtro === 'todos' ? true : filtro === 'pagos' ? p.status === 'paga' : p.status !== 'paga')
        return { m, parcelas, ev: evolucao.get(m.mes)!, temParcela: todas.length > 0 }
      })
      .filter(l => (filtro === 'todos' ? true : l.parcelas.length > 0))
  }, [resultado, filtro])

  return (
    <div className={CARD_CLASS}>
      <div className="flex items-center gap-2 mb-1">
        <div className="w-8 h-8 rounded-full bg-teal-50 dark:bg-teal-900/30 flex items-center justify-center">
          <CalendarRange className="w-4 h-4 text-teal-600 dark:text-teal-400" />
        </div>
        <h2 className="text-base font-semibold text-gray-800 dark:text-gray-100 flex-1 flex items-center gap-1.5">
          Mês a mês
          <InfoPopover texto="Em cada mês: a correção aplicada no dia 1º (INCC-M de 2 meses antes, conforme o contrato) e a acumulada desde a assinatura; as parcelas com o valor do contrato mais a correção; quanto falta pagar depois daquele mês e o custo total do apartamento naquele momento. Toque numa parcela para pagar a despesa Giardini correspondente (ou criá-la, no caso da entrada e dos balões)." />
        </h2>
      </div>

      <div className="flex gap-1.5 mt-3 mb-3">
        {([['todos', 'Todos'], ['abertos', 'A pagar'], ['pagos', 'Pagos']] as const).map(([id, label]) => (
          <button
            key={id}
            onClick={() => setFiltro(id)}
            className={`tap-scale text-xs font-semibold px-3 py-1.5 rounded-full ${filtro === id
              ? 'bg-primary-600 text-white'
              : 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300'}`}
          >
            {label}
          </button>
        ))}
      </div>

      {linhas.length === 0 && (
        <p className="text-sm text-gray-400 dark:text-gray-500 text-center py-6">Nenhuma parcela neste filtro.</p>
      )}

      <ol className="space-y-2">
        {linhas.map(({ m, parcelas, ev, temParcela }) => {
          const atual = m.mes === mesHoje
          return (
            <li
              key={m.mes}
              className={`rounded-2xl border p-3 ${atual
                ? 'border-indigo-300 dark:border-indigo-700 bg-indigo-50/40 dark:bg-indigo-900/10'
                : 'border-gray-100 dark:border-gray-800'}`}
            >
              <div className="flex items-baseline justify-between gap-2">
                <p className="text-sm font-bold text-gray-800 dark:text-gray-100">
                  {mesCurto(m.mes)}
                  {atual && <span className="ml-1.5 text-[10px] font-semibold text-indigo-600 dark:text-indigo-400">HOJE</span>}
                </p>
                <p
                  className="text-[11px] text-gray-500 dark:text-gray-400 text-right"
                  title={m.mesIndice ? `${m.indice} de ${mesCurto(m.mesIndice)}${m.taxaProjetada ? ' (ainda não publicado)' : ''}` : undefined}
                >
                  {m.indice === null
                    ? 'Assinatura · sem correção'
                    : <>{m.taxaProjetada ? 'estimado ' : ''}+{pct(m.taxa)} no mês · acumulado +{pct(m.fator - 1)}</>}
                </p>
              </div>

              {parcelas.length > 0 && (
                <div className="mt-2 space-y-1.5">
                  {parcelas.map(p => {
                    const st = STATUS[p.status]
                    return (
                      <button
                        key={p.id}
                        onClick={() => onAbrirParcela(p.id)}
                        className="tap-scale w-full flex items-center gap-2 rounded-xl bg-gray-50 dark:bg-gray-800/60 px-2.5 py-2 text-left"
                      >
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-semibold text-gray-700 dark:text-gray-200 truncate">{p.rotulo}</p>
                          <p className="text-[10px] text-gray-400 dark:text-gray-500">
                            {dataBr(p.vencimentoEfetivo)} · {p.corrigida
                              ? `${formatBRL(p.valor)} + ${formatBRL((p.pagamento ? p.pagamento.valorPago : p.valorCorrigido) - p.valor)} de correção`
                              : 'sem correção'}
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="text-sm font-bold text-gray-800 dark:text-gray-100">
                            {formatBRL(p.pagamento ? p.pagamento.valorPago : p.valorCorrigido)}
                          </p>
                          <span className={`inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded-full ${st.cls}`}>
                            <st.Icon className="w-3 h-3" />
                            {p.projetado ? 'Estimado' : st.texto}
                          </span>
                        </div>
                      </button>
                    )
                  })}
                </div>
              )}

              {(temParcela || filtro === 'todos') && (
                <div className="flex justify-between mt-2 text-[11px] text-gray-500 dark:text-gray-400">
                  <span>Falta pagar {formatBRL(ev.saldoCorrigido)}</span>
                  <span className="font-semibold text-gray-700 dark:text-gray-300">Custo total {formatBRL(ev.valorTotal)}</span>
                </div>
              )}
            </li>
          )
        })}
      </ol>
    </div>
  )
}
