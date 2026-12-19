'use client'

import React, { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronDown, ChevronUp, Pause } from 'lucide-react'

export interface ItemCarrossel {
  chave: string
  conteudo: ReactNode
}

interface Props {
  itens: ItemCarrossel[]
  /** Tempo de cada item na tela. */
  intervaloMs?: number
  /** 'inverse': sobre o topo colorido do Dashboard. */
  tone?: 'default' | 'inverse'
  /**
   * Com true, tocar no carrossel abre todos os itens empilhados (e para de
   * girar); "Recolher" fecha e volta a girar. Sem ele, o toque só pausa.
   */
  expansivel?: boolean
  rotulo: string
  /** Bolinhas no canto superior direito, em vez de uma linha abaixo do item. */
  pontosNoTopo?: boolean
  /**
   * Reserva a altura do item mais alto (todos ficam empilhados, só o atual
   * visível): nenhum texto precisa ser cortado e a página não pula na troca.
   */
  alturaDoMaior?: boolean
  className?: string
}

function usePrefereMenosMovimento(): boolean {
  const [reduzir, setReduzir] = useState(false)
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    if (!mq) return
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setReduzir(mq.matches)
    const on = (e: MediaQueryListEvent) => setReduzir(e.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return reduzir
}

/**
 * Carrossel que troca sozinho de item. Toque pausa (ou abre tudo, se
 * `expansivel`), deslizar troca de item, as bolinhas levam direto a um item.
 * Com "reduzir movimento" no sistema ele não gira — só troca na mão.
 */
export default function CarrosselRotativo({
  itens, intervaloMs = 6000, tone = 'default', expansivel = false, rotulo, pontosNoTopo = false, alturaDoMaior = false, className = '',
}: Props) {
  const [indice, setIndice] = useState(0)
  const [pausado, setPausado] = useState(false)
  const [expandido, setExpandido] = useState(false)
  const [visivel, setVisivel] = useState(true)
  const reduzir = usePrefereMenosMovimento()
  const inicioToque = useRef<{ x: number; y: number } | null>(null)
  const deslizou = useRef(false)

  const total = itens.length
  const atual = total > 0 ? Math.min(indice, total - 1) : 0
  const girando = total > 1 && !pausado && !expandido && !reduzir && visivel

  // Não gira com a aba em segundo plano: ao voltar, o usuário vê a troca.
  useEffect(() => {
    const on = () => setVisivel(document.visibilityState === 'visible')
    document.addEventListener('visibilitychange', on)
    return () => document.removeEventListener('visibilitychange', on)
  }, [])

  useEffect(() => {
    if (!girando) return
    const t = setTimeout(() => setIndice(i => (i + 1) % total), intervaloMs)
    return () => clearTimeout(t)
  }, [girando, atual, total, intervaloMs])

  const irPara = useCallback((n: number) => setIndice(((n % total) + total) % total), [total])

  const onPointerDown = (e: React.PointerEvent) => { inicioToque.current = { x: e.clientX, y: e.clientY } }
  const onPointerUp = (e: React.PointerEvent) => {
    const ini = inicioToque.current
    inicioToque.current = null
    if (!ini || expandido || total < 2) return
    const dx = e.clientX - ini.x
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(e.clientY - ini.y)) {
      deslizou.current = true
      irPara(atual + (dx < 0 ? 1 : -1))
    }
  }

  // Fechado e expansível: o primeiro toque abre o carrossel e não aciona o
  // que estiver dentro do item. Aberto, os toques chegam normalmente ao conteúdo.
  const onClickCapture = (e: React.MouseEvent) => {
    if (deslizou.current) {
      deslizou.current = false
      e.preventDefault()
      e.stopPropagation()
      return
    }
    if (expansivel && !expandido && !(e.target as HTMLElement).closest('[data-carrossel-dot]')) {
      e.preventDefault()
      e.stopPropagation()
      setExpandido(true)
    }
  }
  const onClick = (e: React.MouseEvent) => {
    if (expansivel) return
    // Links e botões dentro do item continuam funcionando; o resto pausa até
    // o próximo toque (a bolinha atual vira o ícone de pausa).
    if ((e.target as HTMLElement).closest('a,button')) return
    setPausado(p => !p)
  }

  if (total === 0) return null

  const inverse = tone === 'inverse'
  const corDot = inverse ? 'bg-white/25' : 'bg-gray-300 dark:bg-white/25'
  const corDotAtivo = inverse ? 'bg-white/80' : 'bg-primary-600 dark:bg-primary-300'
  const corAcao = inverse ? 'text-white/85' : 'text-primary-600 dark:text-primary-300'

  if (expandido) {
    return (
      <div className={className} role="region" aria-label={rotulo}>
        <div className="flex justify-end -mt-1 mb-1">
          <button
            type="button"
            onClick={() => setExpandido(false)}
            aria-expanded="true"
            className={`inline-flex items-center gap-0.5 text-[11px] font-semibold ${corAcao} px-2 py-1 rounded-full
                        focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-400`}
          >
            Recolher <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
        <div className="divide-y divide-gray-100 dark:divide-white/10">
          {itens.map((it, i) => (
            <div key={it.chave} className={`list-item-enter ${i === 0 ? 'pb-3' : 'py-3'}`} style={{ animationDelay: `${i * 40}ms` }}>
              {it.conteudo}
            </div>
          ))}
        </div>
      </div>
    )
  }

  return (
    <div
      className={`relative overflow-hidden select-none touch-pan-y cursor-pointer transition-shadow ${pausado && inverse ? 'ring-1 ring-inset ring-white/50' : ''} ${className}`}
      role="region"
      aria-roledescription="carrossel"
      aria-label={pausado ? `${rotulo} (pausado — toque para continuar)` : rotulo}
      onPointerDown={onPointerDown}
      onPointerUp={onPointerUp}
      onClickCapture={onClickCapture}
      onClick={onClick}
    >
      {expansivel && (
        // Dentro do padding do card (p-3), na mesma linha do título do slide
        <span className={`absolute right-3 top-3 z-10 inline-flex items-center gap-0.5 text-[11px] leading-4 font-semibold ${corAcao}`} aria-hidden="true">
          Ver tudo <ChevronDown className="w-3.5 h-3.5" />
        </span>
      )}
      {alturaDoMaior ? (
        <div className="grid" aria-live={girando ? 'off' : 'polite'}>
          {itens.map((it, i) => (
            <div
              key={i === atual ? `${it.chave}:ativo` : it.chave}
              style={{ gridArea: '1 / 1' }}
              className={`flex flex-col justify-center ${i === atual ? 'carrossel-slide-enter' : 'invisible'}`}
              aria-hidden={i === atual ? undefined : true}
              inert={i === atual ? undefined : true}
            >
              {it.conteudo}
            </div>
          ))}
        </div>
      ) : (
        <div key={itens[atual].chave} className="carrossel-slide-enter" aria-live={girando ? 'off' : 'polite'}>
          {itens[atual].conteudo}
        </div>
      )}
      {total > 1 && (
        <div className={pontosNoTopo ? 'absolute right-3 top-2.5 flex gap-1' : 'flex justify-center gap-1.5 mt-2.5'}>
          {itens.map((it, i) => (
            // Pausado, a bolinha do item atual vira o ícone de pausa
            pausado && i === atual ? (
              <span key={it.chave} className={`-my-1 flex items-center ${inverse ? 'text-white' : 'text-primary-600 dark:text-primary-300'}`} aria-hidden="true">
                <Pause className="w-3.5 h-3.5" fill="currentColor" strokeWidth={0} />
              </span>
            ) : (
              <button
                key={it.chave}
                type="button"
                data-carrossel-dot
                aria-label={`Item ${i + 1} de ${total}`}
                aria-current={i === atual || undefined}
                onClick={e => { e.stopPropagation(); irPara(i) }}
                className={`relative overflow-hidden rounded-full transition-all duration-300 ${pontosNoTopo ? 'h-1' : 'h-1.5'} ${
                  i !== atual ? `${pontosNoTopo ? 'w-1' : 'w-1.5'} ${corDot}`
                    // Girando no topo: a bolinha atual enche com o tempo até a troca
                    : girando && inverse ? `w-4 ${corDot}` : `${pontosNoTopo ? 'w-3' : 'w-4'} ${corDotAtivo}`}
                            focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-400`}
              >
                {i === atual && girando && inverse && (
                  <span
                    key={`p-${atual}`}
                    aria-hidden="true"
                    className={`carrossel-progresso absolute inset-y-0 left-0 rounded-full ${corDotAtivo}`}
                    style={{ '--carrossel-ms': `${intervaloMs}ms` } as React.CSSProperties}
                  />
                )}
              </button>
            )
          ))}
        </div>
      )}
    </div>
  )
}
