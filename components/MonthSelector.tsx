'use client'

import { useState, type CSSProperties } from 'react'
import { ChevronLeft, ChevronRight, ChevronDown, RotateCcw } from 'lucide-react'
import { addMonths, format } from 'date-fns'
import { ptBR } from 'date-fns/locale'

interface MonthSelectorProps {
  value: Date
  onChange: (date: Date) => void
  onOpenSelector?: () => void
  className?: string
  /** Versão de uma linha para o topo das telas: ‹ dez 2026 › */
  compact?: boolean
}

export default function MonthSelector({ value, onChange, onOpenSelector, className = '', compact }: MonthSelectorProps) {
  // Lado de onde o novo mês entra; 0 até a primeira troca, para não animar ao abrir a tela
  const [sentido, setSentido] = useState(0)
  function mover(passo: 1 | -1) {
    setSentido(passo)
    onChange(addMonths(value, passo))
  }
  const animMes = sentido ? 'mes-entra' : ''
  const estiloMes = { '--mes-dx': `${sentido * 18}px` } as CSSProperties
  const isMesAtual = format(value, 'yyyy-MM') === format(new Date(), 'yyyy-MM')

  if (compact) {
    const seta = `w-9 h-10 shrink-0 flex items-center justify-center rounded-xl text-gray-500 hover:text-gray-900 hover:bg-gray-100
                  tap-scale transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-400 touch-manipulation`
    const rotulo = 'text-sm font-semibold text-gray-800 whitespace-nowrap'
    // "dezembro 2026" em vez de "dez 2026" só onde o seletor tem a linha para ele
    const texto = format(value, onOpenSelector ? 'MMMM yyyy' : 'MMM yyyy', { locale: ptBR })
    return (
      <div className={`inline-flex items-center min-w-0 ${className}`}>
        <button onClick={(e) => { mover(-1); e.currentTarget.blur() }} className={seta} aria-label="Mês anterior">
          <ChevronLeft className="w-5 h-5" />
        </button>
        {onOpenSelector ? (
          <button
            onClick={onOpenSelector}
            className={`${rotulo} inline-flex items-center gap-1 h-10 px-1.5 rounded-xl first-letter:uppercase hover:bg-gray-100
                        transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-400 touch-manipulation`}
            aria-label={`${texto}, abrir seletor de período`}
          >
            <span key={texto} style={estiloMes} className={`first-letter:uppercase inline-block ${animMes}`}>{texto}</span>
            <ChevronDown className="w-3.5 h-3.5 text-gray-400 shrink-0" />
          </button>
        ) : isMesAtual ? (
          <span key={texto} style={estiloMes} className={`${rotulo} num inline-block min-w-[4.25rem] text-center first-letter:uppercase ${animMes}`}>{texto}</span>
        ) : (
          // Fora do mês atual o próprio rótulo volta a ele: um botão a mais não
          // caberia na linha do título e faria o topo mudar de altura.
          <button
            onClick={() => onChange(new Date())}
            className="h-10 inline-flex items-center gap-1 rounded-xl text-sm font-semibold num whitespace-nowrap text-primary-600
                       hover:bg-gray-100 tap-scale focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-400"
            aria-label={`${texto}. Voltar ao mês atual`}
            title="Voltar ao mês atual"
          >
            <span key={texto} style={estiloMes} className={`first-letter:uppercase inline-block ${animMes}`}>{texto}</span>
            <RotateCcw className="w-3 h-3" aria-hidden="true" />
          </button>
        )}
        <button onClick={(e) => { mover(1); e.currentTarget.blur() }} className={seta} aria-label="Próximo mês">
          <ChevronRight className="w-5 h-5" />
        </button>
        {onOpenSelector && !isMesAtual && (
          <button
            onClick={() => onChange(new Date())}
            className="h-10 px-1.5 shrink-0 text-xs font-semibold text-primary-600 hover:underline
                       focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-400 rounded-xl"
            aria-label="Voltar ao mês atual"
          >
            Hoje
          </button>
        )}
      </div>
    )
  }

  return (
    <div className={`flex items-center justify-between bg-white dark:bg-gray-900 rounded-2xl shadow-soft dark:border-gray-800 px-1 py-1 ${className}`}>
      <button
        onClick={(e) => { mover(-1); e.currentTarget.blur() }}
        className="p-2.5 rounded-xl tap-scale hover:bg-gray-50 dark:hover:bg-gray-800
                   transition-colors focus:outline-none touch-manipulation"
        aria-label="Mês anterior"
      >
        <ChevronLeft className="w-5 h-5 text-gray-400 dark:text-gray-500" />
      </button>

      <div className="text-center flex-1 min-w-0 px-1">
        {onOpenSelector ? (
          <button
            onClick={onOpenSelector}
            className="inline-flex items-center gap-1.5 font-semibold capitalize
                       text-gray-800 dark:text-gray-100 text-sm leading-tight
                       rounded-xl px-2.5 py-1.5 -mx-2.5
                       hover:bg-gray-50 dark:hover:bg-gray-800
                       active:scale-[0.97] transition-all ease-spring duration-150
                       focus:outline-none touch-manipulation"
            aria-label="Abrir seletor de período"
          >
            {format(value, 'MMMM yyyy', { locale: ptBR })}
            <ChevronDown className="w-3.5 h-3.5 text-primary-500 dark:text-primary-400 shrink-0 opacity-70" />
          </button>
        ) : (
          <p className="font-semibold capitalize text-gray-800 dark:text-gray-100 text-sm leading-tight">
            {format(value, 'MMMM yyyy', { locale: ptBR })}
          </p>
        )}
        {!isMesAtual && (
          <button
            onClick={() => onChange(new Date())}
            className="text-xs text-primary-600 dark:text-primary-400
                       hover:text-primary-700 dark:hover:text-primary-300
                       transition-colors duration-150 mt-0.5 block w-full
                       font-medium tracking-tight"
          >
            Ir para mês atual
          </button>
        )}
      </div>

      <button
        onClick={(e) => { mover(1); e.currentTarget.blur() }}
        className="p-2.5 rounded-xl tap-scale hover:bg-gray-50 dark:hover:bg-gray-800
                   transition-colors focus:outline-none touch-manipulation"
        aria-label="Próximo mês"
      >
        <ChevronRight className="w-5 h-5 text-gray-400 dark:text-gray-500" />
      </button>
    </div>
  )
}
