'use client'

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import ModalPortal from './ModalPortal'

const MARGEM = 8

/**
 * Painel ancorado a um campo, renderizado fora da árvore para não ser cortado
 * pelo `overflow` dos sheets. Abre para cima quando falta espaço embaixo.
 */
export default function PainelFlutuante({ ancora, onFechar, children, alturaMax = 280, larguraMin = 0 }: {
  ancora: RefObject<HTMLElement | null>
  onFechar: () => void
  children: ReactNode
  alturaMax?: number
  larguraMin?: number
}) {
  const painelRef = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; width: number; maxHeight: number; top?: number; bottom?: number } | null>(null)
  const fecharRef = useRef(onFechar)
  useEffect(() => { fecharRef.current = onFechar })

  useLayoutEffect(() => {
    function medir() {
      const el = ancora.current
      if (!el) return
      const r = el.getBoundingClientRect()
      // Área visível: desconta o teclado virtual
      const vv = window.visualViewport
      const topo = vv?.offsetTop ?? 0
      const base = topo + (vv?.height ?? window.innerHeight)
      const abaixo = base - r.bottom - MARGEM * 2
      const acima = r.top - topo - MARGEM * 2
      const paraCima = abaixo < Math.min(alturaMax, 200) && acima > abaixo
      const width = Math.min(Math.max(r.width, larguraMin), window.innerWidth - MARGEM * 2)
      setPos({
        width,
        left: Math.max(MARGEM, Math.min(r.left, window.innerWidth - width - MARGEM)),
        // Sem espaço acima nem abaixo (teclado aberto): ocupa a área visível, sobre o campo
        ...(Math.max(abaixo, acima) < Math.min(alturaMax, 160)
          ? { maxHeight: Math.min(alturaMax, base - topo - MARGEM * 2), top: topo + MARGEM }
          : paraCima
            ? { maxHeight: Math.min(alturaMax, acima), bottom: window.innerHeight - r.top + 6 }
            : { maxHeight: Math.min(alturaMax, abaixo), top: r.bottom + 6 }),
      })
    }
    medir()
    window.addEventListener('resize', medir)
    // capture: pega a rolagem de qualquer container (sheet, página)
    window.addEventListener('scroll', medir, true)
    window.visualViewport?.addEventListener('resize', medir)
    window.visualViewport?.addEventListener('scroll', medir)
    return () => {
      window.removeEventListener('resize', medir)
      window.removeEventListener('scroll', medir, true)
      window.visualViewport?.removeEventListener('resize', medir)
      window.visualViewport?.removeEventListener('scroll', medir)
    }
  }, [ancora, alturaMax, larguraMin])

  // Aberto para cima, encolher ao filtrar deslocaria a busca: guarda a altura inicial.
  // Na ref (e não num efeito) porque o ModalPortal monta o painel um render depois.
  const montarPainel = useCallback((el: HTMLDivElement | null) => {
    painelRef.current = el
    el?.style.setProperty('--altura-inicial', `${el.offsetHeight}px`)
  }, [])

  useEffect(() => {
    function onPointerDown(e: PointerEvent) {
      const alvo = e.target as Node
      if (painelRef.current?.contains(alvo) || ancora.current?.contains(alvo)) return
      fecharRef.current()
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [ancora])

  if (!pos) return null
  return (
    <ModalPortal>
      <div
        ref={montarPainel}
        // Mantém o foco no campo: o teclado continua controlando a lista.
        onMouseDown={e => { if (!(e.target instanceof HTMLInputElement)) e.preventDefault() }}
        className="fixed z-[260] overflow-y-auto overscroll-contain bg-white dark:bg-gray-900 rounded-xl shadow-lg border border-gray-100 dark:border-gray-700"
        style={pos.bottom === undefined ? pos : { ...pos, minHeight: `min(var(--altura-inicial, 0px), ${pos.maxHeight}px)` }}
      >
        {children}
      </div>
    </ModalPortal>
  )
}
