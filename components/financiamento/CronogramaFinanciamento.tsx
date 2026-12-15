'use client'

import { useMemo, useState } from 'react'
import { CalendarRange, ChevronDown } from 'lucide-react'
import { formatBRL } from '@/lib/format'
import { InfoPopover } from '@/components/InfoPopover'
import type { PrestacaoTela } from '@/lib/financiamento/useFinanciamento'
import { CARD_CLASS, mesCurto, pct } from '@/components/imovel/formato'

interface Props {
  prestacoes: PrestacaoTela[]
  mesHoje: string
  /** Próxima prestação em aberto (destacada). */
  proxima: number | null
  onAbrirPrestacao: (numero: number) => void
}

const n2 = (v: number) => v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

export default function CronogramaFinanciamento({ prestacoes, mesHoje, proxima, onAbrirPrestacao }: Props) {
  const anoHoje = mesHoje.slice(0, 4)
  const [abertos, setAbertos] = useState<Set<string>>(() => new Set([anoHoje, String(Number(anoHoje) + 1)]))

  const anos = useMemo(() => {
    const mapa = new Map<string, PrestacaoTela[]>()
    for (const p of prestacoes) {
      const a = p.mes.slice(0, 4)
      const arr = mapa.get(a) ?? []
      arr.push(p)
      mapa.set(a, arr)
    }
    return [...mapa.entries()].map(([ano, linhas]) => ({
      ano,
      linhas,
      total: linhas.reduce((s, l) => s + l.total, 0),
      juros: linhas.reduce((s, l) => s + l.juros, 0),
      amortizacao: linhas.reduce((s, l) => s + l.amortizacao + l.extra, 0),
      saldoFinal: linhas.at(-1)!.saldoFinal,
      realizadas: linhas.filter(l => l.realizada).length,
    }))
  }, [prestacoes])

  const alternar = (ano: string) => setAbertos(s => {
    const n = new Set(s)
    if (n.has(ano)) n.delete(ano)
    else n.add(ano)
    return n
  })

  return (
    <div className={CARD_CLASS}>
      <div className="flex items-center gap-2 mb-1">
        <div className="w-8 h-8 rounded-full bg-teal-50 dark:bg-teal-900/30 flex items-center justify-center">
          <CalendarRange className="w-4 h-4 text-teal-600 dark:text-teal-400" />
        </div>
        <h2 className="text-base font-semibold text-gray-800 dark:text-gray-100 flex-1 flex items-center gap-1.5">
          Cronograma até a quitação
          <InfoPopover texto="Mês a mês: saldo no início, TR do mês, juros sobre o saldo corrigido, amortização, seguro, taxa, parcela, FGTS usado, valor a pagar e saldo no fim. As realizadas vêm do extrato (marcadas em verde; juros e saldo das antigas são estimados a partir dele). As projetadas usam a TR padrão e já descontam as amortizações extras registradas. Parcelas com o selo FGTS foram pagas em parte com o FGTS: a pagar = parcela − FGTS; saldo, juros e amortização não mudam (não é amortização extra). Nas pagas, “A pagar” mostra o valor pago. Toque numa linha para ver, pagar ou conferir a prestação." />
        </h2>
      </div>
      <div className="flex gap-3 ml-10 mb-3 text-[10px] text-gray-500 dark:text-gray-400">
        <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-emerald-400" /> realizada</span>
        <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-gray-300 dark:bg-gray-600" /> projetada</span>
        <span className="flex items-center gap-1"><span className="px-1 rounded text-[9px] font-bold text-violet-700 bg-violet-50 dark:text-violet-300 dark:bg-violet-900/30">FGTS</span> paga com FGTS</span>
      </div>

      <ol className="space-y-2">
        {anos.map(a => {
          const aberto = abertos.has(a.ano)
          return (
            <li key={a.ano} className="rounded-2xl border border-gray-100 dark:border-gray-800 overflow-hidden">
              <button onClick={() => alternar(a.ano)} aria-expanded={aberto} className="tap-scale w-full flex items-center gap-2 px-3 py-2.5 text-left">
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-bold text-gray-800 dark:text-gray-100">
                    {a.ano}
                    <span className="ml-1.5 text-[10px] font-normal text-gray-400">
                      {a.linhas.length} prest.{a.realizadas > 0 ? ` · ${a.realizadas} realizadas` : ''}
                    </span>
                  </p>
                  <p className="text-[10px] text-gray-500 dark:text-gray-400">
                    juros {formatBRL(a.juros)} · amortizado {formatBRL(a.amortizacao)}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-xs font-semibold text-gray-700 dark:text-gray-200">{formatBRL(a.saldoFinal)}</p>
                  <p className="text-[10px] text-gray-400">saldo em dez</p>
                </div>
                <ChevronDown className={`w-4 h-4 text-gray-400 shrink-0 transition-transform ${aberto ? 'rotate-180' : ''}`} />
              </button>

              {aberto && (
                <div className="overflow-x-auto border-t border-gray-100 dark:border-gray-800">
                  <table className="w-full text-[11px] tabular-nums whitespace-nowrap">
                    <thead className="text-gray-400 dark:text-gray-500">
                      <tr className="text-right">
                        <th className="text-left font-medium px-2 py-1.5 sticky left-0 bg-white dark:bg-gray-900">Nº · mês</th>
                        <th className="font-medium px-2">Saldo inicial</th>
                        <th className="font-medium px-2">TR</th>
                        <th className="font-medium px-2">Juros</th>
                        <th className="font-medium px-2">Amort.</th>
                        <th className="font-medium px-2">Seguro</th>
                        <th className="font-medium px-2">Taxa</th>
                        <th className="font-medium px-2">Parcela</th>
                        <th className="font-medium px-2">FGTS</th>
                        <th className="font-medium px-2">A pagar</th>
                        <th className="font-medium px-2">Extra</th>
                        <th className="font-medium px-2">Saldo final</th>
                      </tr>
                    </thead>
                    <tbody>
                      {a.linhas.map(l => {
                        const atual = l.numero === proxima
                        return (
                          <tr
                            key={l.numero}
                            onClick={() => onAbrirPrestacao(l.numero)}
                            className={`cursor-pointer text-right border-t border-gray-50 dark:border-gray-800/60 ${l.realizada
                              ? 'text-gray-800 dark:text-gray-100'
                              : 'text-gray-500 dark:text-gray-400'} ${atual ? 'bg-sky-50/60 dark:bg-sky-900/10' : ''}`}
                          >
                            <td className="text-left px-2 py-1.5 sticky left-0 bg-white dark:bg-gray-900">
                              <span className={`inline-block w-1.5 h-3 rounded-sm mr-1.5 align-middle ${l.realizada ? 'bg-emerald-400' : l.status === 'paga' ? 'bg-emerald-200' : 'bg-gray-300 dark:bg-gray-600'}`} />
                              <b>{l.numero}</b> · {mesCurto(l.mes)}
                              {l.fgts && <span className="ml-1 px-1 rounded text-[9px] font-bold text-violet-700 bg-violet-50 dark:text-violet-300 dark:bg-violet-900/30">FGTS</span>}
                              {l.status === 'atrasada' && <span className="ml-1 text-[9px] font-bold text-amber-600">VENCIDA</span>}
                            </td>
                            <td className="px-2">{n2(l.saldoInicial)}</td>
                            <td className="px-2">{pct(l.tr, 2)}</td>
                            <td className="px-2">{n2(l.juros)}</td>
                            <td className="px-2">{n2(l.amortizacao)}</td>
                            <td className="px-2">{n2(l.seguro)}</td>
                            <td className="px-2">{n2(l.taxa)}</td>
                            <td className="px-2">{n2(l.parcela)}</td>
                            <td className="px-2 text-violet-600 dark:text-violet-400">{l.fgts ? `− ${n2(l.fgts.valor)}` : ''}</td>
                            <td className="px-2 font-semibold">{n2(l.pagamento?.valor ?? l.aPagar)}</td>
                            <td className="px-2 text-sky-600 dark:text-sky-400">{l.extra > 0 ? n2(l.extra) : ''}</td>
                            <td className="px-2">{n2(l.saldoFinal)}</td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </li>
          )
        })}
      </ol>
    </div>
  )
}
