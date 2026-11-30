'use client'

import { useMemo } from 'react'
import { Line } from 'react-chartjs-2'
import {
  Chart as ChartJS, CategoryScale, LinearScale, PointElement, LineElement, Tooltip, Legend, Filler,
  type TooltipItem,
} from 'chart.js'
import { LineChart } from 'lucide-react'
import { formatBRL, formatBRLCompacto } from '@/lib/format'
import { useIsDark } from '@/lib/useIsDark'
import { makeCrosshairPlugin } from '@/lib/chartPlugins'
import { CHART_ANIMATION, tooltipCfg, legendCfg, axisColors } from '@/lib/chartTheme'
import { InfoPopover } from '@/components/InfoPopover'
import type { CenarioId, ResultadoImovel } from '@/lib/imovel/correcao'
import { CARD_CLASS, CENARIO_COR, mesCurto } from './formato'

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Tooltip, Legend, Filler)

interface Props {
  resultados: ResultadoImovel[]
  selecionado: CenarioId
  mesHoje: string
}

export default function GraficoEvolucaoImovel({ resultados, selecionado, mesHoje }: Props) {
  const { isDark, isDarkRef } = useIsDark()
  const plugins = useMemo(() => [makeCrosshairPlugin('crosshairImovel', isDarkRef)], [isDarkRef])

  const sel = resultados.find(r => r.cenario.id === selecionado) ?? resultados[0]
  const meses = sel.evolucao.map(e => e.mes)
  const idxHoje = meses.indexOf(mesHoje)
  const { txt, grid } = axisColors(isDark)

  const data = {
    labels: meses.map(mesCurto),
    datasets: [
      ...resultados.map(r => ({
        label: `Valor total · ${r.cenario.nome}`,
        data: r.evolucao.map(e => e.valorTotal),
        borderColor: CENARIO_COR[r.cenario.id].linha,
        backgroundColor: CENARIO_COR[r.cenario.id].linha,
        borderWidth: r.cenario.id === selecionado ? 2.5 : 1.5,
        borderDash: r.cenario.id === selecionado ? [] : [5, 4],
        pointRadius: 0,
        pointHoverRadius: 4,
        tension: 0.25,
        fill: false,
      })),
      {
        label: 'Desembolso acumulado',
        data: sel.evolucao.map(e => e.desembolsoAcumulado),
        borderColor: isDark ? '#94a3b8' : '#64748b',
        backgroundColor: isDark ? 'rgba(148,163,184,0.12)' : 'rgba(100,116,139,0.10)',
        borderWidth: 1.5,
        pointRadius: meses.map((_, i) => (i === idxHoje ? 4 : 0)),
        pointHoverRadius: 4,
        stepped: true as const,
        fill: 'origin' as const,
      },
    ],
  }

  const options = {
    responsive: true,
    maintainAspectRatio: false,
    animation: CHART_ANIMATION,
    interaction: { mode: 'index' as const, intersect: false },
    plugins: {
      legend: { ...legendCfg(isDark), labels: { ...legendCfg(isDark).labels, padding: 12, font: { size: 11 } } },
      tooltip: {
        ...tooltipCfg(isDark),
        callbacks: {
          title: (items: TooltipItem<'line'>[]) => {
            const i = items[0]?.dataIndex ?? 0
            const ev = sel.evolucao[i]
            return `${mesCurto(meses[i])}${i === idxHoje ? ' (hoje)' : ''}${ev?.projetado ? ' · projetado' : ''}`
          },
          label: (item: TooltipItem<'line'>) => ` ${item.dataset.label}: ${formatBRL(Number(item.raw))}`,
        },
      },
    },
    scales: {
      x: { ticks: { color: txt, font: { size: 10 }, maxRotation: 0, autoSkipPadding: 12 }, grid: { display: false } },
      y: {
        ticks: { color: txt, font: { size: 10 }, callback: (v: string | number) => formatBRLCompacto(Number(v) / 1000) + ' mil' },
        grid: { color: grid },
        beginAtZero: true,
      },
    },
  }

  return (
    <div className={CARD_CLASS}>
      <div className="flex items-center gap-2 mb-1">
        <div className="w-8 h-8 rounded-full bg-sky-50 dark:bg-sky-900/30 flex items-center justify-center">
          <LineChart className="w-4 h-4 text-sky-600 dark:text-sky-400" />
        </div>
        <h2 className="text-base font-semibold text-gray-800 dark:text-gray-100 flex-1 flex items-center gap-1.5">
          Evolução do valor total
          <InfoPopover texto="Valor total do contrato em cada mês = tudo o que já foi (ou deveria ter sido) desembolsado até ali + o saldo das parcelas seguintes corrigido pelo fator daquele mês. A linha cinza mostra o desembolso acumulado. As linhas tracejadas são os outros cenários." />
        </h2>
      </div>
      <p className="text-xs text-gray-400 dark:text-gray-500 mb-3 ml-10">Da assinatura até a quitação</p>
      <div className="h-64 md:h-72">
        <Line data={data} options={options} plugins={plugins} />
      </div>
    </div>
  )
}
