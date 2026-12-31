'use client'

import { usePathname } from 'next/navigation'
import { useEffect } from 'react'
import { isAuthRetryableFetchError } from '@supabase/supabase-js'
import { supabase } from '@/lib/supabaseClient'
import { AUTH_DISABLED } from '@/lib/authConfig'
import { useOnline } from '@/lib/useOnline'
import BottomNav from './BottomNav'
import TransicaoTela from './TransicaoTela'
import AlertaFaturaController from './AlertaFaturaController'
import WakeWordListener from './WakeWordListener'
import { useNotificationAutoClear } from '@/lib/notificationRouter'

const RECARGA_KEY = 'gestao:recarga-versao'

export default function ClientShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const isOnline = useOnline()

  // Registra o SW globalmente em todas as rotas para garantir cache offline
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return
    navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).catch(() => {})
  }, [])

  // O Dashboard abre do cache do SW, sem passar pelo proxy.ts: a sessão encerrada
  // precisa ser percebida aqui. Falha de rede não conta como sessão encerrada.
  useEffect(() => {
    if (AUTH_DISABLED || window.location.pathname === '/login') return
    supabase.auth.getSession()
      .then(({ data: { session }, error }) => {
        if (session || isAuthRetryableFetchError(error) || !navigator.onLine) return
        window.location.replace('/login')
      })
      .catch(() => {})
  }, [])

  // O SW avisa quando a página em cache pede um arquivo que saiu do ar após um deploy.
  // No máximo uma recarga por minuto, para nunca entrar em laço.
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return
    function handleMensagem(event: MessageEvent) {
      if (event.data?.type !== 'VERSAO_DESATUALIZADA') return
      try {
        if (Date.now() - Number(sessionStorage.getItem(RECARGA_KEY) ?? 0) < 60_000) return
        sessionStorage.setItem(RECARGA_KEY, String(Date.now()))
      } catch { return }
      window.location.reload()
    }
    navigator.serviceWorker.addEventListener('message', handleMensagem)
    return () => navigator.serviceWorker.removeEventListener('message', handleMensagem)
  }, [])

  // Fecha notificações de importação concluída ao abrir o app (cold start)
  // e ao retornar do background. Nunca fecha notificações de erro.
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return

    function notifyAppOpened() {
      navigator.serviceWorker.ready
        .then(reg => reg.active?.postMessage({ type: 'APP_OPENED' }))
        .catch(() => {})
    }

    notifyAppOpened()

    function handleVisibility() {
      if (document.visibilityState === 'visible') notifyAppOpened()
    }

    document.addEventListener('visibilitychange', handleVisibility)
    return () => document.removeEventListener('visibilitychange', handleVisibility)
  }, [])

  // Auto-clear: marca notificações do contexto atual como lidas ao navegar
  useNotificationAutoClear(pathname ?? '')

  // pb-16 = nav bar (64px); pb-24 = nav bar + offline banner (~88px).
  // Transição CSS suaviza a mudança de padding para evitar layout shift brusco.
  const mainPb = isOnline ? 'pb-16' : 'pb-24'

  return (
    <>
      <main className={`w-full max-w-md md:max-w-2xl lg:max-w-5xl xl:max-w-7xl mx-auto relative lg:pt-14 lg:pb-0 main-pb-transition ${mainPb}`}>
        <TransicaoTela>{children}</TransicaoTela>
      </main>
      <BottomNav />
      <AlertaFaturaController />
      <WakeWordListener />
    </>
  )
}
