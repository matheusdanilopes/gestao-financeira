'use client'

import { Layers3 } from 'lucide-react'
import { InfoPopover } from '@/components/InfoPopover'
import type { CenarioId, ResultadoImovel } from '@/lib/imovel/correcao'
import { CARD_CLASS, CENARIO_COR, brlInteiro, pct, mesCurto } from './formato'

interface Props {
  resultados: ResultadoImovel[]
  selecionado: CenarioId
  onSelecionar: (id: CenarioId) => void
  base12m: { meses: number; ultimoMes: string | null }
}

export default function CenariosImovel({ resultados, selecionado, onSelecionar, base12m }: Props) {
  const textoBase = base12m.meses > 0
    ? `Base = INCC-M acumulado nos últimos ${base12m.meses} meses publicados (até ${mesCurto(base12m.ultimoMes!)}).`
    : 'Sem INCC-M carregado: a base usa 6% a.a. até os índices chegarem.'

  return (
    <div className={CARD_CLASS}>
      <div className="flex items-center gap-2 mb-1">
        <div className="w-8 h-8 rounded-full bg-violet-50 dark:bg-violet-900/30 flex items-center justify-center">
          <Layers3 className="w-4 h-4 text-violet-600 dark:text-violet-400" />
        </div>
        <h2 className="text-base font-semibold text-gray-800 dark:text-gray-100 flex-1 flex items-center gap-1.5">
          Cenários até as chaves
          <InfoPopover texto={`${textoBase} Otimista e pessimista = base −3 e +3 pontos ao ano. A taxa só vale para os meses cujo índice ainda não saiu; meses já publicados usam o índice real. Toque num cenário para usá-lo no resumo, no gráfico e no cronograma.`} />
        </h2>
      </div>
      <p className="text-xs text-gray-400 dark:text-gray-500 mb-3 ml-10">INCC-M projetado para os meses sem índice</p>

      <div className="grid grid-cols-3 gap-2">
        {resultados.map(r => {
          const cor = CENARIO_COR[r.cenario.id]
          const ativo = r.cenario.id === selecionado
          const chaves = r.parcelas.find(p => p.tipo === 'chaves')
          return (
            <button
              key={r.cenario.id}
              onClick={() => onSelecionar(r.cenario.id)}
              aria-pressed={ativo}
              className={`tap-scale rounded-2xl p-2.5 text-left min-w-0 ${cor.bg} ${ativo ? `ring-2 ${cor.anel}` : ''}`}
            >
              <p className={`text-[11px] font-semibold ${cor.texto}`}>{r.cenario.nome}</p>
              <p className="text-[10px] text-gray-500 dark:text-gray-400">{pct(r.cenario.taxaAnual, 1)} a.a.</p>
              <p className="text-[13px] font-bold text-gray-800 dark:text-gray-100 mt-1.5 leading-tight whitespace-nowrap">
                {brlInteiro(r.resumo.totalFinal)}
              </p>
              <p className="text-[10px] text-gray-500 dark:text-gray-400 mt-0.5">custo final</p>
              {chaves && (
                <>
                  <p className="text-[12px] font-semibold text-gray-700 dark:text-gray-200 mt-1.5 leading-tight whitespace-nowrap">
                    {brlInteiro(chaves.valorConsiderado)}
                  </p>
                  <p className="text-[10px] text-gray-500 dark:text-gray-400">saldo chaves</p>
                </>
              )}
            </button>
          )
        })}
      </div>
    </div>
  )
}
