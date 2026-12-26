'use client'

import { useRef, useState } from 'react'
import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react'
import PainelFlutuante from './PainelFlutuante'
import { CAMPO } from '@/lib/estilosUi'

const MESES = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez']

function rotulo(mes: string): string {
  const [ano, m] = mes.split('-')
  return MESES[Number(m) - 1] && ano ? `${MESES[Number(m) - 1]}/${ano}` : ''
}

/** Campo de mês/ano em formulários. Valor no formato 'yyyy-MM' ('' = vazio). */
export default function MonthField({ value, onChange, min, className = CAMPO, ariaLabel, opcional = false }: {
  value: string
  onChange: (mes: string) => void
  min?: string
  className?: string
  ariaLabel?: string
  /** Mostra "Limpar" quando há valor. */
  opcional?: boolean
}) {
  const [aberto, setAberto] = useState(false)
  const [ano, setAno] = useState(0)
  const botaoRef = useRef<HTMLButtonElement>(null)

  function abrir() {
    setAno(Number((value || min || '').slice(0, 4)) || new Date().getFullYear())
    setAberto(true)
  }

  function escolher(mes: string) {
    onChange(mes)
    setAberto(false)
    botaoRef.current?.focus()
  }

  const anoMinimo = min ? Number(min.slice(0, 4)) : -Infinity
  const seta = 'p-2 rounded-lg text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800 disabled:opacity-30 transition-colors'

  // O painel é um portal, mas eventos do React sobem pela árvore de componentes:
  // o Esc é tratado aqui tanto com o foco no campo quanto nos meses.
  return (
    <span
      className="contents"
      onKeyDown={e => {
        if (e.key !== 'Escape' || !aberto) return
        e.preventDefault()
        setAberto(false)
        botaoRef.current?.focus()
      }}
    >
      <button
        ref={botaoRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={aberto}
        aria-label={ariaLabel ? `${ariaLabel}: ${rotulo(value) || 'não informado'}` : undefined}
        onClick={() => (aberto ? setAberto(false) : abrir())}
        className={`${className} flex items-center justify-between gap-2 text-left`}
      >
        <span className={`truncate ${value ? '' : 'text-gray-400'}`}>{rotulo(value) || 'mês/ano'}</span>
        <Calendar className="w-4 h-4 flex-none text-gray-400" aria-hidden="true" />
      </button>
      {aberto && (
        <PainelFlutuante ancora={botaoRef} onFechar={() => setAberto(false)} alturaMax={300} larguraMin={232}>
          <div role="dialog" aria-label={ariaLabel ?? 'Escolher mês'} className="p-2">
            <div className="flex items-center justify-between mb-1">
              <button type="button" aria-label="Ano anterior" disabled={ano <= anoMinimo} onClick={() => setAno(a => a - 1)} className={seta}>
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="text-sm font-semibold text-gray-800 dark:text-gray-100 num" aria-live="polite">{ano}</span>
              <button type="button" aria-label="Próximo ano" onClick={() => setAno(a => a + 1)} className={seta}>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-3 gap-1">
              {MESES.map((nome, i) => {
                const mes = `${ano}-${String(i + 1).padStart(2, '0')}`
                const selecionado = mes === value
                return (
                  <button
                    key={mes}
                    type="button"
                    aria-pressed={selecionado}
                    disabled={!!min && mes < min}
                    onClick={() => escolher(mes)}
                    className={`py-2 rounded-lg text-sm font-medium transition-colors disabled:opacity-30 ${
                      selecionado
                        ? 'bg-primary-600 text-white'
                        : 'text-gray-700 dark:text-gray-300 enabled:hover:bg-gray-100 dark:enabled:hover:bg-gray-800'
                    }`}
                  >
                    {nome}
                  </button>
                )
              })}
            </div>
            {opcional && value && (
              <button type="button" onClick={() => escolher('')} className="w-full mt-1 py-2 text-xs font-semibold text-gray-500 hover:text-red-500 transition-colors">
                Limpar
              </button>
            )}
          </div>
        </PainelFlutuante>
      )}
    </span>
  )
}
