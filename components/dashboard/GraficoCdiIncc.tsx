'use client'

import { useMemo } from 'react'
import { Bar } from 'react-chartjs-2'
import { Chart as ChartJS, CategoryScale, LinearScale, BarElement, Tooltip, Legend } from 'chart.js'
import type { TooltipItem } from 'chart.js'
import { Building2 } from 'lucide-react'
import { useIsDark } from '@/lib/useIsDark'
import { CHART_ANIMATION, tooltipCfg, axisColors, legendCfg } from '@/lib/chartTheme'
import { InfoPopover } from '@/components/InfoPopover'
import { formatarPct, rotuloMes, MESES_COMPARATIVO, type ComparativoCdiIncc } from '@/lib/indicadores/cdiIncc'
import { useJsonPublico } from './useJsonPublico'

ChartJS.register(CategoryScale, LinearScale, BarElement, Tooltip, Legend)

const COR_CDI  = { r: 37,  g: 99,  b: 235 } // primary-500
const COR_INCC = { r: 249, g: 115, b: 22  } // orange-500

function rgba(c: { r: number; g: number; b: number }, a = 1) {
  return `rgba(${c.r},${c.g},${c.b},${a})`
}

/**
 * Card do Resumo: variação mensal do CDI e do INCC-M nos últimos 6 meses
 * divulgados. O selo do topo diz quem ganhou no último mês — o mesmo critério
 * do alerta diário (/api/notificacoes/cdi-incc). Some se o Banco Central
 * nunca respondeu neste aparelho.
 */
export default function GraficoCdiIncc() {
  const dados = useJsonPublico<ComparativoCdiIncc>('/api/indicadores/cdi-incc', 'dashboard:cdi-incc-v1', 6 * 60 * 60_000)
  const { isDark } = useIsDark()
  const pontos = useMemo(() => dados?.pontos ?? [], [dados])

  const chartData = useMemo(() => ({
    labels: pontos.map(p => rotuloMes(p.mes)),
    datasets: [
      {
        label: 'CDI',
        data: pontos.map(p => p.cdi),
        backgroundColor: rgba(COR_CDI, isDark ? 0.85 : 0.8),
        hoverBackgroundColor: rgba(COR_CDI, 1),
        borderRadius: 4,
        borderSkipped: false as const,
        maxBarThickness: 18,
      },
      {
        label: 'INCC-M',
        data: pontos.map(p => p.incc),
        backgroundColor: rgba(COR_INCC, isDark ? 0.85 : 0.8),
        hoverBackgroundColor: rgba(COR_INCC, 1),
        borderRadius: 4,
        borderSkipped: false as const,
        maxBarThickness: 18,
      },
    ],
  }), [pontos, isDark])

  const options = useMemo(() => {
    const { txt, grid } = axisColors(isDark)
    return {
      responsive: true,
      maintainAspectRatio: false,
      animation: CHART_ANIMATION,
      interaction: { mode: 'index' as const, intersect: false },
      plugins: {
        legend: legendCfg(isDark),
        tooltip: {
          ...tooltipCfg(isDark),
          displayColors: true,
          boxWidth: 8,
          boxHeight: 8,
          callbacks: {
            label: (ctx: TooltipItem<'bar'>) =>
              ctx.parsed.y == null ? '' : `  ${ctx.dataset.label}: ${formatarPct(ctx.parsed.y)}`,
            afterBody: (items: TooltipItem<'bar'>[]) => {
              const p = pontos[items[0]?.dataIndex ?? -1]
              if (!p) return []
              const dif = p.incc - p.cdi
              return ['', `  INCC-M − CDI: ${dif >= 0 ? '+' : ''}${dif.toFixed(2).replace('.', ',')} p.p.`]
            },
          },
        },
      },
      scales: {
        x: {
          grid: { display: false },
          border: { display: false },
          ticks: { font: { size: 10 }, color: txt },
        },
        y: {
          grid: { color: grid, lineWidth: 1 },
          border: { display: false },
          ticks: {
            callback: (v: number | string) => `${Number(v).toFixed(1).replace('.', ',')}%`,
            font: { size: 10 },
            color: txt,
            maxTicksLimit: 5,
          },
        },
      },
    }
  }, [isDark, pontos])

  if (!dados || pontos.length === 0) return null
  const { ultimo, inccAcima, acumulado } = dados

  return (
    <div className="bg-white rounded-3xl shadow-soft p-4">
      <div className="flex items-start justify-between gap-2 mb-3">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-8 h-8 rounded-full bg-orange-50 flex items-center justify-center shrink-0">
            <Building2 className="w-4 h-4 text-orange-600" />
          </div>
          <h2 className="text-base font-semibold text-gray-800 flex items-center gap-1.5">
            CDI × INCC-M
            <InfoPopover texto={`Variação mensal do CDI (Banco Central, série 4391) e do INCC-M/FGV (série 7456) nos últimos ${MESES_COMPARATIVO} meses em que os dois foram divulgados. Quando o INCC-M do último mês passa o CDI, você recebe um aviso no sino, por push e pelo Telegram — uma vez por mês. INCC-M acima do CDI quer dizer que o custo da construção subiu mais do que o dinheiro rendeu no CDI.`} />
          </h2>
        </div>
        {ultimo && (
          <span
            className={`text-[11px] font-bold rounded-full px-2 py-0.5 shrink-0 ${
              inccAcima
                ? 'text-orange-700 bg-orange-100 dark:text-orange-300 dark:bg-orange-500/15'
                : 'text-emerald-700 bg-emerald-100 dark:text-emerald-300 dark:bg-emerald-500/15'
            }`}
          >
            {inccAcima ? 'INCC-M acima' : 'CDI acima'} em {rotuloMes(ultimo.mes)}
          </span>
        )}
      </div>

      <div className="h-52">
        <Bar data={chartData} options={options} />
      </div>

      {acumulado && (
        <div className="flex items-center justify-between px-1 pt-2 text-xs">
          <span className="text-gray-400 font-medium">Acumulado em {pontos.length} meses</span>
          <span className="num text-gray-700 dark:text-gray-300">
            <span className="text-primary-600 dark:text-primary-400 font-semibold">CDI {formatarPct(acumulado.cdi)}</span>
            <span className="text-gray-300 mx-1.5">·</span>
            <span className="text-orange-600 dark:text-orange-400 font-semibold">INCC-M {formatarPct(acumulado.incc)}</span>
          </span>
        </div>
      )}
    </div>
  )
}
