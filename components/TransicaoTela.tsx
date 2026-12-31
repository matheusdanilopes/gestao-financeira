'use client'

import { useLayoutEffect, useRef, ViewTransition, type ReactNode } from 'react'
import { usePathname } from 'next/navigation'
import { direcaoTela } from '@/lib/direcaoTela'

/**
 * Transição entre telas: a antiga sai deslizando enquanto a nova entra, as duas
 * visíveis ao mesmo tempo (View Transitions). O CSS está em globals.css, em
 * "Transição de tela"; a barra de navegação tem camada própria e não se move.
 *
 * A direção vai num atributo do <html>, e não na classe do ViewTransition,
 * porque a tela que sai já foi renderizada com as props da navegação anterior.
 */
export default function TransicaoTela({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? ''
  const anterior = useRef(pathname)

  useLayoutEffect(() => {
    if (anterior.current === pathname) return
    document.documentElement.dataset.direcao = direcaoTela(anterior.current, pathname)
    anterior.current = pathname
  }, [pathname])

  return (
    <ViewTransition key={pathname} enter="tela" exit="tela" default="none">
      <div className="tela">{children}</div>
    </ViewTransition>
  )
}
