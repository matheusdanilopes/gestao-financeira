'use client'

import { useCallback, useMemo, useRef, useState } from 'react'
import { Line } from 'react-chartjs-2'
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Filler,
  Tooltip,
} from 'chart.js'
import type { ActiveElement, Chart, ChartEvent, Plugin, ScriptableContext } from 'chart.js'
import { Building2 } from 'lucide-react'
import { useIsDark } from '@/lib/useIsDark'
import { CHART_ANIMATION, axisColors } from '@/lib/chartTheme'
import { InfoPopover } from '@/components/InfoPopover'
import {
  formatarPct,
  rotuloMes,
  serieAcumulada,
  MESES_COMPARATIVO,
  PERIODOS_GRAFICO,
  type ComparativoCdiIncc,
} from '@/lib/indicadores/cdiIncc'
import { useJsonPublico } from './useJsonPublico'

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Filler, Tooltip)

type Modo = 'acumulado' | 'mensal'
type Cor = { r: number; g: number; b: number }

const COR_CDI: Cor  = { r: 37,  g: 99,  b: 235 } // primary-500
const COR_INCC: Cor = { r: 249, g: 115, b: 22  } // orange-500

const rgba = (c: Cor, a = 1) => `rgba(${c.r},${c.g},${c.b},${a})`

const fmtPp = (v: number) =>
  `${v >= 0 ? '+' : '−'}${Math.abs(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} p.p.`

/** Preenchimento em degradê sob a linha, recalculado a cada desenho (resize). */
function degrade(c: Cor, isDark: boolean) {
  return (ctx: ScriptableContext<'line'>) => {
    const { chart } = ctx
    const area = chart.chartArea
    if (!area) return rgba(c, 0)
    const g = chart.ctx.createLinearGradient(0, area.top, 0, area.bottom)
    g.addColorStop(0, rgba(c, isDark ? 0.28 : 0.2))
    g.addColorStop(1, rgba(c, 0))
    return g
  }
}

/** Linha vertical no mês sob o dedo/cursor — a leitura fica no cabeçalho, como em app de corretora. */
function cursorPlugin(isDark: boolean): Plugin<'line'> {
  return {
    id: 'cursorCdiIncc',
    afterDatasetsDraw(chart) {
      const ativo = chart.getActiveElements()[0]
      if (!ativo) return
      const { ctx, chartArea } = chart
      ctx.save()
      ctx.beginPath()
      ctx.moveTo(ativo.element.x, chartArea.top)
      ctx.lineTo(ativo.element.x, chartArea.bottom)
      ctx.lineWidth = 1
      ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.25)' : 'rgba(15,23,42,0.2)'
      ctx.setLineDash([4, 4])
      ctx.stroke()
      ctx.restore()
    },
  }
}

function Seta({ v }: { v: number }) {
  if (Math.abs(v) < 0.005) return null
  return <span className="text-xs">{v > 0 ? '▲' : '▼'}</span>
}

function Cotacao({ nome, valor, cor }: { nome: string; valor: number; cor: string }) {
  return (
    <div className="flex-1 min-w-0 rounded-2xl bg-gray-50 dark:bg-white/5 px-3 py-2">
      <div className="flex items-center gap-1.5 text-[11px] font-semibold text-gray-500">
        <span className={`w-2 h-2 rounded-full ${cor}`} />
        {nome}
      </div>
      <div className={`mt-0.5 flex items-baseline gap-1 text-xl font-bold num tabular-nums ${
        valor < -0.004 ? 'text-red-600 dark:text-red-400' : 'text-gray-900 dark:text-gray-100'
      }`}>
        {formatarPct(valor)} <Seta v={valor} />
      </div>
    </div>
  )
}

/**
 * Card do Resumo no estilo de app de corretora: CDI × INCC-M em linhas, com
 * seletor de período (6M · 1A · 2A · 5A), alternância Mensal/Acumulado e
 * cursor arrastável que atualiza os números do topo. O alerta continua
 * olhando só o último mês (/api/notificacoes/cdi-incc). Some se o Banco
 * Central nunca respondeu neste aparelho.
 */
export default function GraficoCdiIncc() {
  const dados = useJsonPublico<ComparativoCdiIncc>('/api/indicadores/cdi-incc', 'dashboard:cdi-incc-v2', 6 * 60 * 60_000)
  const { isDark } = useIsDark()
  const [modo, setModo] = useState<Modo>('acumulado')
  const [periodo, setPeriodo] = useState<number>(MESES_COMPARATIVO)
  const [cursor, setCursor] = useState<number | null>(null)
  const chartRef = useRef<Chart<'line'> | null>(null)

  // O touchend não traz posição, então o Chart.js não o trata como "saiu":
  // limpa à mão o cursor e o destaque dos pontos.
  const soltarCursor = useCallback(() => {
    setCursor(null)
    const chart = chartRef.current
    if (chart && chart.getActiveElements().length) {
      chart.setActiveElements([])
      chart.update('none')
    }
  }, [])

  const todos = useMemo(() => dados?.pontos ?? [], [dados])
  const pontos = useMemo(() => todos.slice(-periodo), [todos, periodo])

  const series = useMemo(() => {
    const cdi = pontos.map(p => p.cdi)
    const incc = pontos.map(p => p.incc)
    return modo === 'acumulado'
      ? { cdi: serieAcumulada(cdi), incc: serieAcumulada(incc) }
      : { cdi, incc }
  }, [pontos, modo])

  const trocarPeriodo = useCallback((m: number) => { setPeriodo(m); setCursor(null) }, [])
  const trocarModo = useCallback((m: Modo) => { setModo(m); setCursor(null) }, [])

  const chartData = useMemo(() => {
    const ultimo = pontos.length - 1
    const linha = (label: string, data: number[], c: Cor) => ({
      label,
      data,
      borderColor: rgba(c),
      borderWidth: 2,
      backgroundColor: degrade(c, isDark),
      fill: 'origin' as const,
      // Monotônica: suaviza sem inventar picos/vales entre os meses.
      cubicInterpolationMode: 'monotone' as const,
      pointRadius: (ctx: ScriptableContext<'line'>) => (ctx.dataIndex === ultimo ? 3 : 0),
      pointBackgroundColor: rgba(c),
      pointBorderColor: isDark ? '#0f172a' : '#ffffff',
      pointBorderWidth: 2,
      pointHoverRadius: 5,
      pointHoverBorderWidth: 2,
    })
    return {
      labels: pontos.map(p => rotuloMes(p.mes)),
      datasets: [linha('CDI', series.cdi, COR_CDI), linha('INCC-M', series.incc, COR_INCC)],
    }
  }, [pontos, series, isDark])

  const options = useMemo(() => {
    const { txt, grid } = axisColors(isDark)
    return {
      responsive: true,
      maintainAspectRatio: false,
      animation: CHART_ANIMATION,
      interaction: { mode: 'index' as const, intersect: false },
      // Arrastar o dedo move o cursor; soltar volta ao último mês (soltarCursor).
      events: ['mousemove', 'mouseout', 'touchstart', 'touchmove'] as (keyof HTMLElementEventMap)[],
      onHover: (e: ChartEvent, ativos: ActiveElement[]) => {
        if (e.type === 'mouseout' || ativos.length === 0) setCursor(null)
        else setCursor(ativos[0].index)
      },
      plugins: { legend: { display: false }, tooltip: { enabled: false } },
      scales: {
        x: {
          grid: { display: false },
          border: { display: false },
          ticks: { font: { size: 10 }, color: txt, maxRotation: 0, autoSkip: true, maxTicksLimit: 6 },
        },
        y: {
          position: 'right' as const,
          beginAtZero: true,
          border: { display: false },
          grid: {
            // Linha do zero mais marcada: é a base de comparação das duas curvas.
            color: (ctx: { tick?: { value: number } }) =>
              ctx.tick?.value === 0 ? (isDark ? 'rgba(255,255,255,0.18)' : 'rgba(15,23,42,0.14)') : grid,
            lineWidth: 1,
          },
          ticks: {
            callback: (v: number | string) => `${Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`,
            font: { size: 10 },
            color: txt,
            maxTicksLimit: 5,
          },
        },
      },
    }
  }, [isDark])

  const plugins = useMemo(() => [cursorPlugin(isDark)], [isDark])

  if (!dados || todos.length === 0) return null

  const i = cursor ?? pontos.length - 1
  const valorCdi = series.cdi[i]
  const valorIncc = series.incc[i]
  const diferenca = valorIncc - valorCdi
  const inccNaFrente = Math.round(diferenca * 100) > 0
  const legenda = modo === 'acumulado'
    ? `${rotuloMes(pontos[0].mes)} – ${rotuloMes(pontos[i].mes)}`
    : rotuloMes(pontos[i].mes)
  const { ultimo, inccAcima } = dados

  return (
    <div className="bg-white rounded-3xl shadow-soft p-4">
      {/* Título + Mensal/Acumulado */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-8 h-8 rounded-full bg-orange-50 dark:bg-orange-500/10 flex items-center justify-center shrink-0">
            <Building2 className="w-4 h-4 text-orange-600" />
          </div>
          <h2 className="text-base font-semibold text-gray-800 flex items-center gap-1.5 whitespace-nowrap">
            CDI × INCC-M
            <InfoPopover texto={`CDI (Banco Central, série 4391) e INCC-M/FGV (série 7456). 'Acumulado' mostra quanto cada um subiu desde o início do período, como comparar duas ações; 'Mensal' mostra a variação de cada mês. Arraste o dedo no gráfico para ver um mês específico. Quando o INCC-M do último mês divulgado passa o CDI, você recebe um aviso no sino, por push e pelo Telegram — uma vez por mês.`} />
          </h2>
        </div>
        <div className="relative grid grid-cols-2 bg-gray-100 dark:bg-white/10 rounded-full p-0.5 shrink-0">
          <span
            aria-hidden="true"
            className={`absolute top-0.5 bottom-0.5 left-0.5 w-[calc(50%-2px)] rounded-full bg-white dark:bg-white/20 shadow-sm
                        transition-transform duration-300 ease-smooth ${modo === 'acumulado' ? 'translate-x-full' : ''}`}
          />
          {(['mensal', 'acumulado'] as const).map(m => (
            <button
              key={m}
              onClick={() => trocarModo(m)}
              aria-pressed={modo === m}
              className={`relative px-2 py-1 rounded-full text-[11px] font-semibold transition-colors ${
                modo === m ? 'text-gray-900 dark:text-white' : 'text-gray-500'
              }`}
            >
              {m === 'mensal' ? 'Mensal' : 'Acumulado'}
            </button>
          ))}
        </div>
      </div>

      {/* Leitura do mês sob o cursor (ou do último) */}
      <div className="mt-3 flex items-center justify-between gap-2">
        <span className="text-xs text-gray-500 num">{legenda}</span>
        <span
          className={`text-[11px] font-bold num rounded-full px-2 py-0.5 ${
            inccNaFrente
              ? 'text-orange-700 bg-orange-100 dark:text-orange-300 dark:bg-orange-500/15'
              : 'text-emerald-700 bg-emerald-100 dark:text-emerald-300 dark:bg-emerald-500/15'
          }`}
        >
          {inccNaFrente ? 'INCC-M' : 'CDI'} à frente {fmtPp(Math.abs(diferenca))}
        </span>
      </div>
      <div className="mt-2 flex gap-2">
        <Cotacao nome="CDI" valor={valorCdi} cor="bg-primary-500" />
        <Cotacao nome="INCC-M" valor={valorIncc} cor="bg-orange-500" />
      </div>

      <div className="mt-3 h-48 touch-pan-y select-none" onTouchEnd={soltarCursor} onTouchCancel={soltarCursor}>
        <Line ref={chartRef} data={chartData} options={options} plugins={plugins} />
      </div>

      {/* Período + situação do alerta */}
      <div className="mt-3 flex items-center justify-between gap-2">
        <div className="flex gap-1" role="group" aria-label="Período">
          {PERIODOS_GRAFICO.map(p => {
            const ativo = periodo === p.meses
            return (
              <button
                key={p.meses}
                onClick={() => trocarPeriodo(p.meses)}
                aria-pressed={ativo}
                className={`px-2.5 py-1 rounded-full text-[11px] font-bold transition-colors ${
                  ativo
                    ? 'bg-gray-900 text-white dark:bg-white dark:text-gray-900'
                    : 'text-gray-500 hover:bg-gray-100 dark:hover:bg-white/10'
                }`}
              >
                {p.rotulo}
              </button>
            )
          })}
        </div>
        {ultimo && (
          <span className={`text-[10px] font-semibold truncate ${inccAcima ? 'text-orange-600 dark:text-orange-400' : 'text-gray-400'}`}>
            {inccAcima ? '🔔 INCC-M > CDI' : 'Sem alerta'} em {rotuloMes(ultimo.mes)}
          </span>
        )}
      </div>
    </div>
  )
}
