'use client'

import { AlertTriangle, CalendarClock, Building2, Settings2 } from 'lucide-react'
import { formatBRL } from '@/lib/format'
import { InfoPopover } from '@/components/InfoPopover'
import type { ContratoImovel } from '@/lib/imovel/contrato'
import type { ResultadoImovel } from '@/lib/imovel/correcao'
import { CARD_CLASS, dataBr, pct, mesCurto } from './formato'

interface Props {
  contrato: ContratoImovel
  resultado: ResultadoImovel
  onAbrirParcela: (id: string) => void
  /** Abre a engrenagem: Habite-se e índices. */
  onParametros: () => void
}

export default function ResumoImovel({ contrato, resultado, onAbrirParcela, onParametros }: Props) {
  const r = resultado.resumo
  const progresso = r.totalFinal > 0 ? Math.min(1, r.totalPago / r.totalFinal) : 0
  const prox = r.proximaParcela
  const chaves = resultado.parcelas.find(p => p.tipo === 'chaves')

  return (
    <div className={CARD_CLASS}>
      <div className="flex items-center gap-2 mb-3">
        <div className="w-8 h-8 rounded-full bg-indigo-50 dark:bg-indigo-900/30 flex items-center justify-center">
          <Building2 className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
        </div>
        <div className="flex-1 min-w-0">
          <h2 className="text-base font-semibold text-gray-800 dark:text-gray-100 flex items-center gap-1.5">
            {contrato.nome}
            <InfoPopover texto="Custo final = parcelas já pagas (valor real lançado na despesa Giardini) + parcelas futuras corrigidas pelo INCC-M já publicado e, nos meses sem índice, pela taxa do cenário escolhido. Saldo devedor hoje = parcelas ainda não pagas corrigidas até o mês atual." />
          </h2>
          <p className="text-xs text-gray-400 dark:text-gray-500 truncate">{contrato.descricao}</p>
        </div>
        <button onClick={onParametros} aria-label="Habite-se e índices" className="tap-scale p-2 -m-1 rounded-full text-gray-400 hover:text-gray-600 dark:hover:text-gray-200">
          <Settings2 className="w-5 h-5" />
        </button>
      </div>

      <p className="text-xs text-gray-500 dark:text-gray-400">Custo final estimado · cenário {resultado.cenario.nome.toLowerCase()}</p>
      <p className="text-3xl font-bold text-gray-900 dark:text-white tracking-tight">{formatBRL(r.totalFinal)}</p>
      <p className="text-xs mt-0.5 text-rose-600 dark:text-rose-400 font-medium">
        +{formatBRL(r.correcaoTotal)} de correção ({pct(r.correcaoTotal / r.precoContratado, 1)} sobre o preço)
      </p>

      {chaves && (
        <div className="mt-3 rounded-2xl bg-indigo-50 dark:bg-indigo-900/20 p-3">
          <div className="flex items-baseline justify-between gap-2">
            <p className="text-[11px] font-semibold text-indigo-700 dark:text-indigo-300 flex items-center gap-1">
              Valor a financiar
              <InfoPopover texto="Saldo das chaves corrigido até o vencimento — é o valor que precisará ser financiado no banco (ou quitado) na entrega. A diferença é quanto a correção acrescentou ao saldo nominal do contrato." />
            </p>
            <p className="text-[10px] text-indigo-600/80 dark:text-indigo-300/80">
              {chaves.pagamento ? `pago em ${dataBr(chaves.pagamento.dataPagamento)}` : `vence ${dataBr(chaves.vencimentoEfetivo)}`}
            </p>
          </div>
          <p className="text-xl font-bold text-gray-900 dark:text-white">{formatBRL(chaves.valorConsiderado)}</p>
          <p className="text-[11px] text-gray-600 dark:text-gray-300">
            Nominal {formatBRL(chaves.valor)} · diferença{' '}
            <span className="font-semibold text-rose-600 dark:text-rose-400">
              +{formatBRL(chaves.valorConsiderado - chaves.valor)} ({pct(chaves.valorConsiderado / chaves.valor - 1, 1)})
            </span>
          </p>
        </div>
      )}

      <div className="mt-4">
        <div className="flex justify-between text-[11px] text-gray-500 dark:text-gray-400 mb-1">
          <span>{r.parcelasPagas} de {r.parcelasTotal} parcelas pagas</span>
          <span>{pct(progresso, 1)} do custo final</span>
        </div>
        <div className="h-2 rounded-full bg-gray-100 dark:bg-gray-800 overflow-hidden">
          <div className="h-full rounded-full bg-indigo-500 transition-all" style={{ width: `${progresso * 100}%` }} />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 mt-4">
        <Tile titulo="Preço contratado" valor={formatBRL(r.precoContratado)} sub="valor nominal" />
        <Tile
          titulo="Pago até hoje"
          valor={formatBRL(r.totalPago)}
          sub={`correção paga ${formatBRL(r.correcaoPaga)}${r.encargosPagos > 0 ? ` · encargos ${formatBRL(r.encargosPagos)}` : ''}`}
        />
        <Tile titulo="Falta pagar (hoje)" valor={formatBRL(r.saldoHoje)} sub={`nominal ${formatBRL(r.saldoHojeNominal)}`} />
        <Tile
          titulo="Correção até hoje"
          valor={pct(r.fatorAtual - 1)}
          sub={r.mesAjusteBoleto
            ? `ajustada pelo boleto de ${mesCurto(r.mesAjusteBoleto)}`
            : 'desde a assinatura'}
        />
      </div>

      {r.atrasadas.length > 0 && (
        <button
          onClick={() => onAbrirParcela(r.atrasadas[0].id)}
          className="tap-scale w-full mt-3 flex items-start gap-2 rounded-2xl bg-amber-50 dark:bg-amber-900/20 p-3 text-left"
        >
          <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          <span className="text-xs text-amber-800 dark:text-amber-300">
            {r.atrasadas.length === 1
              ? `${r.atrasadas[0].rotulo} venceu em ${dataBr(r.atrasadas[0].vencimentoEfetivo)} e não tem pagamento registrado.`
              : `${r.atrasadas.length} parcelas vencidas sem pagamento registrado.`}
            {' '}Toque para registrar.
          </span>
        </button>
      )}

      {prox && prox.status !== 'atrasada' && (
        <button
          onClick={() => onAbrirParcela(prox.id)}
          className="tap-scale w-full mt-3 flex items-center gap-3 rounded-2xl bg-gray-50 dark:bg-gray-800/60 p-3 text-left"
        >
          <CalendarClock className="w-5 h-5 text-indigo-500 shrink-0" />
          <div className="flex-1 min-w-0">
            <p className="text-[11px] text-gray-500 dark:text-gray-400">Próximo boleto · {prox.rotulo}</p>
            <p className="text-sm font-semibold text-gray-800 dark:text-gray-100">
              {dataBr(prox.vencimentoEfetivo)} · {formatBRL(prox.valorCorrigido)}
              {prox.projetado && <span className="ml-1 text-[10px] font-normal text-gray-400">(estimado)</span>}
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
