'use client'

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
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
      const abaixo = window.innerHeight - r.bottom - MARGEM * 2
      const acima = r.top - MARGEM * 2
      const paraCima = abaixo < Math.min(alturaMax, 200) && acima > abaixo
      const width = Math.min(Math.max(r.width, larguraMin), window.innerWidth - MARGEM * 2)
      setPos({
        width,
        left: Math.max(MARGEM, Math.min(r.left, window.innerWidth - width - MARGEM)),
        maxHeight: Math.min(alturaMax, paraCima ? acima : abaixo),
        ...(paraCima ? { bottom: window.innerHeight - r.top + 6 } : { top: r.bottom + 6 }),
      })
    }
    medir()
    window.addEventListener('resize', medir)
    // capture: pega a rolagem de qualquer container (sheet, página)
    window.addEventListener('scroll', medir, true)
    return () => {
      window.removeEventListener('resize', medir)
      window.removeEventListener('scroll', medir, true)
    }
  }, [ancora, alturaMax, larguraMin])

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
        ref={painelRef}
        // Mantém o foco no campo: o teclado continua controlando a lista.
        onMouseDown={e => e.preventDefault()}
        className="fixed z-[260] overflow-y-auto overscroll-contain bg-white dark:bg-gray-900 rounded-xl shadow-lg border border-gray-100 dark:border-gray-700"
        style={pos}
      >
        {children}
      </div>
    </ModalPortal>
  )
}
