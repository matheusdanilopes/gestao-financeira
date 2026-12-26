'use client'

import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { Check, ChevronDown, Search } from 'lucide-react'
import PainelFlutuante from './PainelFlutuante'
import { filtrarOpcoes, type OpcaoSelect } from '@/lib/filtrarOpcoes'

/** A partir de quantas opções o campo de busca aparece. */
const MIN_OPCOES_BUSCA = 6

/**
 * Lista suspensa com busca: base do SelectField (formulários) e do
 * FilterSelect (pílulas de filtro). Não use direto nas telas.
 */
export default function ListaSuspensa({ value, onChange, options, className, rotulo, ariaLabel, compacta = false }: {
  value: string
  onChange: (v: string) => void
  options: OpcaoSelect[]
  className: string
  /** Texto mostrado no botão. */
  rotulo: string
  ariaLabel?: string
  compacta?: boolean
}) {
  const [aberto, setAberto] = useState(false)
  const [ativo, setAtivo] = useState(0)
  const [texto, setTexto] = useState('')
  const botaoRef = useRef<HTMLButtonElement>(null)
  const listaId = useId()
  const digitado = useRef({ texto: '', em: 0 })
  const comBusca = options.length >= MIN_OPCOES_BUSCA
  const visiveis = filtrarOpcoes(options, texto)

  function abrir() {
    setTexto('')
    setAtivo(Math.max(0, options.findIndex(o => o.value === value)))
    setAberto(true)
  }

  function fechar() {
    setAberto(false)
    botaoRef.current?.focus({ preventScroll: true })
  }

  function escolher(i: number) {
    const opcao = visiveis[i]
    if (!opcao) return
    onChange(opcao.value)
    fechar()
  }

  function onKeyDown(e: KeyboardEvent<HTMLElement>) {
    if (!aberto) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); abrir() }
      return
    }
    const naBusca = e.currentTarget instanceof HTMLInputElement
    const ultimo = Math.max(0, visiveis.length - 1)
    if (e.key === 'Escape') { e.preventDefault(); fechar() }
    // Sem preventDefault: o foco volta ao botão e o Tab segue dali para o próximo campo
    else if (e.key === 'Tab') fechar()
    else if (e.key === 'ArrowDown') { e.preventDefault(); setAtivo(i => Math.min(ultimo, i + 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setAtivo(i => Math.max(0, i - 1)) }
    else if (e.key === 'Enter') { e.preventDefault(); if (!e.nativeEvent.isComposing) escolher(ativo) }
    else if (naBusca) return
    else if (e.key === 'Home') { e.preventDefault(); setAtivo(0) }
    else if (e.key === 'End') { e.preventDefault(); setAtivo(ultimo) }
    else if (e.key === ' ') { e.preventDefault(); escolher(ativo) }
    else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      // Lista curta, sem campo de busca: digitar leva à opção correspondente
      const agora = Date.now()
      const t = (agora - digitado.current.em < 700 ? digitado.current.texto : '') + e.key.toLowerCase()
      digitado.current = { texto: t, em: agora }
      const i = visiveis.findIndex(o => o.label.toLowerCase().startsWith(t))
      if (i !== -1) setAtivo(i)
    }
  }

  const opcaoAtiva = aberto && visiveis[ativo] ? `${listaId}-${ativo}` : undefined

  return (
    <>
      <button
        ref={botaoRef}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={aberto}
        aria-label={ariaLabel}
        aria-controls={listaId}
        aria-activedescendant={opcaoAtiva}
        onClick={() => (aberto ? fechar() : abrir())}
        onKeyDown={onKeyDown}
        className={`${className} flex items-center justify-between gap-2 text-left`}
      >
        <span className="truncate">{rotulo}</span>
        <ChevronDown
          className={`${compacta ? 'w-3.5 h-3.5' : 'w-4 h-4 text-gray-400'} flex-none transition-transform duration-200 ${aberto ? 'rotate-180' : ''}`}
          strokeWidth={compacta ? 2.5 : 2}
          aria-hidden="true"
        />
      </button>
      {aberto && (
        <PainelFlutuante ancora={botaoRef} onFechar={() => setAberto(false)} larguraMin={comBusca ? 200 : 0}>
          {comBusca && (
            <div className="sticky top-0 z-10 bg-white dark:bg-gray-900 border-b border-gray-100 dark:border-gray-700 flex items-center gap-2 px-3">
              <Search className="w-4 h-4 flex-none text-gray-400" aria-hidden="true" />
              <input
                // No toque, abrir a lista não deve subir o teclado: basta tocar na busca
                autoFocus={window.matchMedia('(hover: hover) and (pointer: fine)').matches}
                type="text"
                role="combobox"
                aria-expanded={aberto}
                aria-autocomplete="list"
                aria-label={ariaLabel ? `Buscar em ${ariaLabel}` : 'Buscar opção'}
                aria-controls={listaId}
                aria-activedescendant={opcaoAtiva}
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint="done"
                placeholder="Digite para filtrar"
                value={texto}
                onChange={e => { setTexto(e.target.value); setAtivo(0) }}
                onKeyDown={onKeyDown}
                className="campo-embutido w-full min-w-0 py-2.5 text-sm bg-transparent text-gray-900 dark:text-gray-100 placeholder:text-gray-400 outline-none focus:outline-none focus-visible:outline-none"
              />
            </div>
          )}
          <div id={listaId} role="listbox" aria-label={ariaLabel} className="py-1">
            {visiveis.map((o, i) => (
              <Opcao
                key={o.value}
                id={`${listaId}-${i}`}
                label={o.label}
                compacta={compacta}
                selecionada={o.value === value}
                ativa={i === ativo}
                onEscolher={() => escolher(i)}
                onApontar={() => setAtivo(i)}
              />
            ))}
          </div>
          {visiveis.length === 0 && (
            <p role="status" className="px-3 pb-4 pt-2 text-sm text-center text-gray-400">Nenhuma opção encontrada</p>
          )}
        </PainelFlutuante>
      )}
    </>
  )
}

function Opcao({ id, label, compacta, selecionada, ativa, onEscolher, onApontar }: {
  id: string
  label: string
  compacta: boolean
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
      // scroll-mt: a busca fixa no topo não cobre a opção ativa
      className={`scroll-mt-12 flex items-center gap-2.5 px-3 cursor-pointer ${compacta ? 'py-2 text-xs' : 'py-2.5 text-sm'} ${
        selecionada
          ? 'text-primary-700 dark:text-primary-300 font-semibold'
          : 'text-gray-700 dark:text-gray-300'
      } ${ativa ? 'bg-gray-100 dark:bg-gray-800' : ''}`}
    >
      <Check
        className={`${compacta ? 'w-3.5 h-3.5' : 'w-4 h-4'} flex-none text-primary-600 dark:text-primary-400 ${selecionada ? '' : 'invisible'}`}
        strokeWidth={2.5}
        aria-hidden="true"
      />
      <span className="truncate">{label}</span>
    </div>
  )
}
