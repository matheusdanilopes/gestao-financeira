'use client'

import { AlertTriangle, CalendarClock, CheckCircle2, Landmark, Settings2 } from 'lucide-react'
import { formatBRL } from '@/lib/format'
import { InfoPopover } from '@/components/InfoPopover'
import type { EstadoFinanciamento } from '@/lib/financiamento/useFinanciamento'
import { CARD_CLASS, dataBr, mesCurto, pct } from '@/components/imovel/formato'

interface Props {
  estado: EstadoFinanciamento
  onAbrirPrestacao: (numero: number) => void
  onParametros: () => void
}

/** "19 anos e 9 meses" */
export function duracao(meses: number): string {
  const a = Math.floor(meses / 12)
  const m = meses % 12
  const partes = [a > 0 ? `${a} ano${a > 1 ? 's' : ''}` : '', m > 0 ? `${m} ${m > 1 ? 'meses' : 'mês'}` : '']
  return partes.filter(Boolean).join(' e ') || '0 mês'
}

export default function ResumoFinanciamento({ estado, onAbrirPrestacao, onParametros }: Props) {
  const { config, projecao, proxima, atrasadas, saldoAtual, mesesRestantes } = estado
  const saldo = saldoAtual.valor
  const quitado = config.valorFinanciado > 0 ? Math.max(0, 1 - saldo / config.valorFinanciado) : 0

  return (
    <div className={CARD_CLASS}>
      <div className="flex items-center gap-2 mb-3">
        <div className="w-8 h-8 rounded-full bg-sky-50 dark:bg-sky-900/30 flex items-center justify-center">
          <Landmark className="w-4 h-4 text-sky-600 dark:text-sky-400" />
        </div>
        <div className="flex-1 min-w-0">
          <h2 className="text-base font-semibold text-gray-800 dark:text-gray-100 flex items-center gap-1.5">
            {config.nome}
            <InfoPopover texto={`Saldo devedor depois da última prestação paga (a partir da ${projecao.ancora.numero}, calculado pelo app com a TR padrão). Meses restantes e quitação saem da projeção: a TR corrige o saldo e a prestação todo mês (a publicada pelo Banco Central nos meses que já saíram; nos demais, ${pct(config.trPadraoMensal, 3)} a.m., ${estado.tr.automatica && estado.tr.media12 !== null ? 'média dos últimos 12 meses' : 'valor manual'}), juros de ${pct(config.jurosAA)} a.a. ÷ 12 sobre o saldo corrigido, sistema PRICE. Amortizações extras registradas abatem o saldo e reduzem o prazo.`} />
          </h2>
          <p className="text-xs text-gray-400 dark:text-gray-500 truncate">{config.credor} · contrato {config.contrato}</p>
        </div>
        <button onClick={onParametros} aria-label="Parâmetros" className="tap-scale p-2 -m-1 rounded-full text-gray-400 hover:text-gray-600 dark:hover:text-gray-200">
          <Settings2 className="w-5 h-5" />
        </button>
      </div>

      <p className="text-xs text-gray-500 dark:text-gray-400">Saldo devedor atual</p>
      <p className="text-3xl font-bold text-gray-900 dark:text-white tracking-tight">{formatBRL(saldo)}</p>
      <p className="text-xs mt-0.5 text-gray-500 dark:text-gray-400">
        após a prestação {saldoAtual.numero} ({dataBr(saldoAtual.vencimento)}){saldoAtual.estimado ? ' · estimado' : ''}
      </p>

      <div className="mt-4">
        <div className="flex justify-between text-[11px] text-gray-500 dark:text-gray-400 mb-1">
          <span>{pct(quitado, 1)} quitado</span>
          <span>de {formatBRL(config.valorFinanciado)} financiados</span>
        </div>
        <div className="h-2 rounded-full bg-gray-100 dark:bg-gray-800 overflow-hidden">
          <div className="h-full rounded-full bg-sky-500 transition-all" style={{ width: `${quitado * 100}%` }} />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 mt-4">
        <Tile
          titulo="Meses restantes"
          valor={String(mesesRestantes)}
          sub={projecao.quitacao ? `quita em ${mesCurto(projecao.quitacao)} · ${duracao(mesesRestantes)}` : 'não quita com estes parâmetros'}
        />
        <Tile titulo="Juros a pagar" valor={formatBRL(estado.jurosAPagar)} sub="até a quitação, sem novos aportes" />
        <Tile
          titulo="Juros pagos"
          valor={formatBRL(estado.jurosPagos)}
          sub={estado.inicioHistorico ? `desde a prestação ${estado.inicioHistorico}` : 'sem histórico'}
        />
        <Tile
          titulo="Amortizado"
          valor={formatBRL(estado.amortizadoHistorico)}
          sub={estado.inicioHistorico ? `desde a prestação ${estado.inicioHistorico} (sem extras)` : 'sem histórico'}
        />
      </div>

      {atrasadas.length > 0 ? (
        <button
          onClick={() => onAbrirPrestacao(atrasadas[0].numero)}
          className="tap-scale w-full mt-3 flex items-start gap-2 rounded-2xl bg-amber-50 dark:bg-amber-900/20 p-3 text-left"
        >
          <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          <span className="text-xs text-amber-800 dark:text-amber-300">
            <b>Em atraso:</b>{' '}
            {atrasadas.length === 1
              ? `prestação ${atrasadas[0].numero} venceu em ${dataBr(atrasadas[0].vencimento)} sem pagamento.`
              : `${atrasadas.length} prestações vencidas sem pagamento.`}
            {' '}Toque para registrar.
          </span>
        </button>
      ) : (
        <p className="mt-3 flex items-center gap-1.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
          <CheckCircle2 className="w-4 h-4" /> Em dia
        </p>
      )}

      {proxima && proxima.status !== 'atrasada' && (
        <button
          onClick={() => onAbrirPrestacao(proxima.numero)}
          className="tap-scale w-full mt-3 flex items-center gap-3 rounded-2xl bg-gray-50 dark:bg-gray-800/60 p-3 text-left"
        >
          <CalendarClock className="w-5 h-5 text-sky-500 shrink-0" />
          <div className="flex-1 min-w-0">
            <p className="text-[11px] text-gray-500 dark:text-gray-400">Próxima prestação · nº {proxima.numero}</p>
            <p className="text-sm font-semibold text-gray-800 dark:text-gray-100">
              {dataBr(proxima.vencimento)} · {proxima.fgts ? `${formatBRL(proxima.aPagar)} a pagar (parcela ${formatBRL(proxima.parcela)} − FGTS ${formatBRL(proxima.fgts.valor)})` : formatBRL(proxima.parcela)}
              {!proxima.oficial && <span className="ml-1 text-[10px] font-normal text-gray-400">(estimado)</span>}
            </p>
          </div>
        </button>
      )}
    </div>
  )
}

function Tile({ titulo, valor, sub }: { titulo: string; valor: string; sub?: string }) {
  return (
    <div className="rounded-2xl bg-gray-50 dark:bg-gray-800/60 p-3 min-w-0">
      <p className="text-[11px] text-gray-500 dark:text-gray-400">{titulo}</p>
      <p className="text-sm font-bold text-gray-800 dark:text-gray-100 mt-0.5 truncate">{valor}</p>
      {sub && <p className="text-[10px] text-gray-400 dark:text-gray-500 mt-0.5 leading-tight">{sub}</p>}
    </div>
  )
}
