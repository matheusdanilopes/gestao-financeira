'use client'

import { CheckCircle2, ClipboardCheck, Plus, XCircle } from 'lucide-react'
import { formatBRL } from '@/lib/format'
import { InfoPopover } from '@/components/InfoPopover'
import { TOLERANCIA_CONCILIACAO } from '@/lib/financiamento/contrato'
import type { EstadoFinanciamento } from '@/lib/financiamento/useFinanciamento'
import { CARD_CLASS, mesCurto } from '@/components/imovel/formato'

interface Props {
  estado: EstadoFinanciamento
  onAbrirPrestacao: (numero: number) => void
}

export default function ConferenciaFinanciamento({ estado, onAbrirPrestacao }: Props) {
  const { registradas, conferencias, prestacoes, proxima } = estado
  const porNumero = new Map(prestacoes.map(p => [p.numero, p]))
  const linhas = [...registradas].sort((a, b) => b.numero - a.numero)
  const divergentes = linhas.filter(r => (conferencias.get(r.numero) ?? []).some(c => !c.ok))
  // Prestação paga no app ainda sem valores do extrato (a próxima a conferir).
  const semExtrato = prestacoes.filter(p => !p.registrada && p.status === 'paga')

  return (
    <div className={CARD_CLASS}>
      <div className="flex items-center gap-2 mb-1">
        <div className="w-8 h-8 rounded-full bg-emerald-50 dark:bg-emerald-900/30 flex items-center justify-center">
          <ClipboardCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
        </div>
        <h2 className="text-base font-semibold text-gray-800 dark:text-gray-100 flex-1 flex items-center gap-1.5">
          Conferência com o extrato
          <InfoPopover texto={`Digite os valores do “Demonstrativo de Evolução – Habitação” (ou do app Habitação) em cada prestação. O app confere: amortização + juros + seguro + taxa = devido; valor pago × devido; juros = saldo corrigido × 7,16% ÷ 12; saldo anterior + TR − amortização = saldo após. Diferenças de até ${formatBRL(TOLERANCIA_CONCILIACAO)} são aceitas (a Caixa registra centavos). Com o saldo após informado, a prestação vira o ponto de partida da projeção.`} />
        </h2>
      </div>
      <p className={`text-xs ml-10 mb-3 font-medium ${divergentes.length ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
        {linhas.length === 0
          ? 'Nenhuma prestação do extrato cadastrada'
          : divergentes.length
            ? `${divergentes.length} prestação(ões) com divergência`
            : `${linhas.length} prestações conferidas, sem divergência`}
      </p>

      {(semExtrato.length > 0 || proxima) && (
        <button
          onClick={() => onAbrirPrestacao((semExtrato[0] ?? proxima)!.numero)}
          className="tap-scale w-full mb-3 flex items-center gap-2 rounded-2xl border border-dashed border-gray-200 dark:border-gray-700 px-3 py-2.5 text-left"
        >
          <Plus className="w-4 h-4 text-primary-600" />
          <span className="text-xs font-semibold text-gray-700 dark:text-gray-200">
            Lançar extrato da prestação {(semExtrato[0] ?? proxima)!.numero}
          </span>
        </button>
      )}

      <ul className="space-y-1.5">
        {linhas.map(r => {
          const lista = conferencias.get(r.numero) ?? []
          const falhas = lista.filter(c => !c.ok)
          const p = porNumero.get(r.numero)
          const ok = falhas.length === 0
          return (
            <li key={r.numero}>
              <button
                onClick={() => onAbrirPrestacao(r.numero)}
                className={`tap-scale w-full flex items-center gap-2 rounded-xl px-2.5 py-2 text-left ${ok ? 'bg-gray-50 dark:bg-gray-800/60' : 'bg-rose-50 dark:bg-rose-900/20'}`}
              >
                {ok
                  ? <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                  : <XCircle className="w-4 h-4 text-rose-500 shrink-0" />}
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-semibold text-gray-700 dark:text-gray-200">
                    Prestação {r.numero} · {mesCurto(r.vencimento.slice(0, 7))}
                    <span className="ml-1 text-[10px] font-normal text-gray-400">{r.origem === 'extrato' ? 'extrato' : 'manual'}</span>
                  </p>
                  <p className="text-[10px] text-gray-500 dark:text-gray-400 truncate">
                    {ok
                      ? `${lista.length} conferência(s) ok`
                      : falhas.map(f => `${f.rotulo}: ${f.diferenca > 0 ? '+' : ''}${formatBRL(f.diferenca)}`).join(' · ')}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-xs font-bold text-gray-800 dark:text-gray-100">{formatBRL(r.valorDevido ?? p?.total ?? 0)}</p>
                  <p className="text-[10px] text-gray-400">
                    {p?.pagamento ? `pago ${formatBRL(p.pagamento.valor)}` : 'sem pagamento'}
                  </p>
                </div>
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
