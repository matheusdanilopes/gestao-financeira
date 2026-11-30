'use client'

import { useMemo, useState } from 'react'
import { Home } from 'lucide-react'
import { formatBRL } from '@/lib/format'
import { InfoPopover } from '@/components/InfoPopover'
import { mesDe, somarMeses, type ParcelaCalculada } from '@/lib/imovel/correcao'
import type { PrestacaoTela } from '@/lib/financiamento/useFinanciamento'
import { CARD_CLASS, brlInteiro, mesCurto } from './formato'

interface Props {
  giardini: ParcelaCalculada[]
  monticello: PrestacaoTela[]
  mesHoje: string
  /** Meses mostrados a partir do mês atual. */
  meses?: number
}

/** Total de compromissos com imóveis por mês (Giardini + Monticello), pelo mês do vencimento. */
export default function CompromissosImoveis({ giardini, monticello, mesHoje, meses = 12 }: Props) {
  const [todos, setTodos] = useState(false)

  const linhas = useMemo(() => {
    const lista = Array.from({ length: meses }, (_, i) => somarMeses(mesHoje, i))
    return lista.map(mes => {
      const g = giardini.filter(p => mesDe(p.vencimentoEfetivo) === mes)
      const m = monticello.filter(p => p.mes === mes)
      const vg = g.reduce((s, p) => s + (p.pagamento ? p.pagamento.valorPago : p.valorCorrigido), 0)
      const vm = m.reduce((s, p) => s + (p.pagamento ? p.pagamento.valor : p.total), 0)
      const pago = [...g.map(p => p.status === 'paga'), ...m.map(p => p.status === 'paga')]
      return {
        mes,
        giardini: vg,
        monticello: vm,
        total: vg + vm,
        extraordinario: g.some(p => p.tipo !== 'mensal'),
        rotulos: g.filter(p => p.tipo !== 'mensal').map(p => p.rotulo),
        tudoPago: pago.length > 0 && pago.every(Boolean),
      }
    })
  }, [giardini, monticello, mesHoje, meses])

  const total = linhas.reduce((s, l) => s + l.total, 0)
  const mensais = linhas.filter(l => !l.extraordinario)
  const media = mensais.length ? mensais.reduce((s, l) => s + l.total, 0) / mensais.length : 0
  const max = Math.max(...linhas.map(l => l.total), 1)
  const visiveis = todos ? linhas : linhas.slice(0, 6)

  return (
    <div className={CARD_CLASS}>
      <div className="flex items-center gap-2 mb-1">
        <div className="w-8 h-8 rounded-full bg-indigo-50 dark:bg-indigo-900/30 flex items-center justify-center">
          <Home className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
        </div>
        <h2 className="text-base font-semibold text-gray-800 dark:text-gray-100 flex-1 flex items-center gap-1.5">
          Compromissos com imóveis
          <InfoPopover texto="Quanto sai por mês com os dois imóveis, pelo mês do vencimento: parcelas do Giardini (corrigidas pelo INCC, cenário base; balões e chaves incluídos) + prestação do financiamento Monticello (projetada pela TR). Meses já pagos usam o valor pago." />
        </h2>
      </div>
      <p className="text-xs text-gray-400 dark:text-gray-500 ml-10 mb-3">
        {brlInteiro(media)}/mês nos meses comuns · {brlInteiro(total)} em {meses} meses
      </p>

      <ul className="space-y-1.5">
        {visiveis.map(l => (
          <li key={l.mes} className={`rounded-xl px-2.5 py-2 ${l.mes === mesHoje ? 'bg-indigo-50/60 dark:bg-indigo-900/10' : 'bg-gray-50 dark:bg-gray-800/60'}`}>
            <div className="flex items-baseline justify-between gap-2">
              <p className="text-xs font-semibold text-gray-700 dark:text-gray-200">
                {mesCurto(l.mes)}
                {l.tudoPago && <span className="ml-1.5 text-[9px] font-bold text-emerald-600">PAGO</span>}
                {l.rotulos.length > 0 && <span className="ml-1.5 text-[10px] font-normal text-orange-600 dark:text-orange-400">{l.rotulos.join(' + ')}</span>}
              </p>
              <p className="text-sm font-bold text-gray-900 dark:text-white">{formatBRL(l.total)}</p>
            </div>
            <div className="flex h-1.5 rounded-full overflow-hidden bg-gray-100 dark:bg-gray-800 mt-1.5">
              <div className="bg-indigo-500" style={{ width: `${(l.giardini / max) * 100}%` }} />
              <div className="bg-sky-400" style={{ width: `${(l.monticello / max) * 100}%` }} />
            </div>
            <p className="text-[10px] text-gray-500 dark:text-gray-400 mt-1">
              <span className="text-indigo-600 dark:text-indigo-400">Giardini {formatBRL(l.giardini)}</span>
              {' · '}
              <span className="text-sky-600 dark:text-sky-400">Monticello {formatBRL(l.monticello)}</span>
            </p>
          </li>
        ))}
      </ul>
      {linhas.length > 6 && (
        <button onClick={() => setTodos(v => !v)} className="tap-scale w-full mt-2 text-xs font-semibold text-primary-600 dark:text-primary-400 py-1.5">
          {todos ? 'Mostrar menos' : `Ver os ${linhas.length} meses`}
        </button>
      )}
    </div>
  )
}
