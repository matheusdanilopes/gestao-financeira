'use client'

import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { Check, ChevronDown } from 'lucide-react'
import PainelFlutuante from './PainelFlutuante'
import { CAMPO } from '@/lib/estilosUi'

export interface OpcaoSelect { value: string; label: string }

/** Lista simples de textos → opções do SelectField. */
export const opcoesDe = (valores: readonly string[]): OpcaoSelect[] =>
  valores.map(v => ({ value: v, label: v }))

/** Select de formulário. Para filtros em pílula, use FilterSelect. */
export default function SelectField({ value, onChange, options, className = CAMPO, ariaLabel }: {
  value: string
  onChange: (v: string) => void
  options: OpcaoSelect[]
  className?: string
  ariaLabel?: string
}) {
  const [aberto, setAberto] = useState(false)
  const [ativo, setAtivo] = useState(0)
  const botaoRef = useRef<HTMLButtonElement>(null)
  const listaId = useId()
  const busca = useRef({ texto: '', em: 0 })
  const atual = options.findIndex(o => o.value === value)

  function abrir() {
    setAtivo(Math.max(0, atual))
    setAberto(true)
  }

  function escolher(i: number) {
    const opcao = options[i]
    if (opcao) onChange(opcao.value)
    setAberto(false)
  }

  function onKeyDown(e: KeyboardEvent) {
    if (!aberto) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); abrir() }
      return
    }
    const ultimo = options.length - 1
    if (e.key === 'Escape') { e.preventDefault(); setAberto(false) }
    else if (e.key === 'Tab') setAberto(false)
    else if (e.key === 'ArrowDown') { e.preventDefault(); setAtivo(i => Math.min(ultimo, i + 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setAtivo(i => Math.max(0, i - 1)) }
    else if (e.key === 'Home') { e.preventDefault(); setAtivo(0) }
    else if (e.key === 'End') { e.preventDefault(); setAtivo(ultimo) }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); escolher(ativo) }
    else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      // Digitar leva à opção que começa com o texto, como no select nativo
      const agora = Date.now()
      const texto = (agora - busca.current.em < 700 ? busca.current.texto : '') + e.key.toLowerCase()
      busca.current = { texto, em: agora }
      const i = options.findIndex(o => o.label.toLowerCase().startsWith(texto))
      if (i !== -1) setAtivo(i)
    }
  }

  return (
    <>
      <button
        ref={botaoRef}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={aberto}
        aria-controls={aberto ? listaId : undefined}
        aria-activedescendant={aberto ? `${listaId}-${ativo}` : undefined}
        aria-label={ariaLabel}
        onClick={() => (aberto ? setAberto(false) : abrir())}
        onKeyDown={onKeyDown}
        className={`${className} flex items-center justify-between gap-2 text-left`}
      >
        <span className="truncate">{options[atual]?.label ?? (value || 'Selecione')}</span>
        <ChevronDown
          className={`w-4 h-4 flex-none text-gray-400 transition-transform duration-200 ${aberto ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>
      {aberto && (
        <PainelFlutuante ancora={botaoRef} onFechar={() => setAberto(false)}>
          <div id={listaId} role="listbox" aria-label={ariaLabel} className="py-1">
            {options.map((o, i) => (
              <Opcao
                key={o.value}
                id={`${listaId}-${i}`}
                label={o.label}
                selecionada={o.value === value}
                ativa={i === ativo}
                onEscolher={() => escolher(i)}
                onApontar={() => setAtivo(i)}
              />
            ))}
          </div>
        </PainelFlutuante>
      )}
    </>
  )
}

function Opcao({ id, label, selecionada, ativa, onEscolher, onApontar }: {
  id: string
  label: string
  selecionada: boolean
  ativa: boolean
  onEscolher: () => void
  onApontar: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => { if (ativa) ref.current?.scrollIntoView({ block: 'nearest' }) }, [ativa])
  return (
    <div
      ref={ref}
      id={id}
      role="option"
      aria-selected={selecionada}
      onClick={onEscolher}
      onMouseMove={onApontar}
      className={`flex items-center gap-2.5 px-3 py-2.5 text-sm cursor-pointer ${
        selecionada
          ? 'text-primary-700 dark:text-primary-300 font-semibold'
          : 'text-gray-700 dark:text-gray-300'
      } ${ativa ? 'bg-gray-100 dark:bg-gray-800' : ''}`}
    >
      <Check
        className={`w-4 h-4 flex-none text-primary-600 dark:text-primary-400 ${selecionada ? '' : 'invisible'}`}
        strokeWidth={2.5}
        aria-hidden="true"
      />
      <span className="truncate">{label}</span>
    </div>
  )
}
