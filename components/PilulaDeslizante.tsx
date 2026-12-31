'use client'

import { useLayoutEffect, useRef } from 'react'

/**
 * Fundo da aba ativa, que desliza até a aba escolhida. Vai como primeiro filho
 * de um grupo `relative`; os botões são `relative` e marcam o ativo com
 * aria-selected ou aria-pressed. A medida vem do DOM, então serve para abas de
 * larguras diferentes.
 */
export default function PilulaDeslizante({ className = 'bg-white shadow-sm rounded-xl' }: { className?: string }) {
  const ref = useRef<HTMLSpanElement>(null)

  // Sem dependências: o pai re-renderiza quando a aba muda, e aí é hora de medir.
  useLayoutEffect(() => {
    const pilula = ref.current
    const grupo = pilula?.parentElement
    if (!pilula || !grupo) return

    function medir() {
      const ativa = grupo!.querySelector<HTMLElement>(':scope > [aria-selected="true"], :scope > [aria-pressed="true"]')
      pilula!.style.opacity = ativa ? '1' : '0'
      if (!ativa) return
      pilula!.style.width = `${ativa.offsetWidth}px`
      pilula!.style.height = `${ativa.offsetHeight}px`
      pilula!.style.transform = `translate(${ativa.offsetLeft}px, ${ativa.offsetTop}px)`
    }

    medir()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(medir)
    observer.observe(grupo)
    return () => observer.disconnect()
  })

  return <span ref={ref} aria-hidden="true" className={`pilula-deslizante ${className}`} />
}
