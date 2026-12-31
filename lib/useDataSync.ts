'use client'

/**
 * useDataSync — Sincronização automática de dados do Supabase
 *
 * Estratégia:
 * 1. Carrega cache do localStorage imediatamente (stale-while-revalidate)
 * 2. Busca dados frescos do Supabase em background sem bloquear a UI
 * 3. Escuta mudanças via Supabase Realtime (postgres_changes)
 * 4. Fallback: polling a cada 45s caso o Realtime esteja indisponível
 * 5. Detecta perda/retorno de conexão e sincroniza ao reconectar
 * 6. Revalida automaticamente ao app voltar ao foco (visibilitychange)
 * 7. Cache inteligente: só atualiza localStorage quando dados mudam
 * 8. onData só é chamado quando os dados efetivamente mudam
 */

import { useEffect, useRef, useCallback, useState } from 'react'
import { supabase } from '@/lib/supabaseClient'
import type { RealtimeChannel } from '@supabase/supabase-js'

export type SyncStatus = 'fresh' | 'stale' | 'offline' | 'loading'

export interface UseDataSyncReturn {
  status: SyncStatus
  /**
   * Ainda não há nada para mostrar nesta cacheKey (nem cache, nem rede). Diferente
   * de status === 'loading', não volta a true ao reconectar com dados na tela.
   */
  primeiraCarga: boolean
  lastUpdated: Date | null
  isOnline: boolean
  refetch: () => Promise<void>
}

export interface UseDataSyncOptions {
  /** Chave única para o cache no localStorage */
  cacheKey: string
  /** Tabelas do Supabase para escutar via Realtime */
  tables: string[]
  /**
   * Função que busca os dados e retorna qualquer valor serializável.
   * Pode retornar void — nesse caso o cache não é atualizado, mas
   * onData ainda é chamado se fornecido.
   */
  fetcher: () => Promise<unknown>
  /**
   * Callback opcional chamado com os dados vindos do fetcher ou do cache.
   * Use quando quiser receber os dados fora do fetcher.
   */
  onData?: (data: unknown) => void
  /**
   * Callback chamado ao reconectar, antes do fetch.
   * Use para flush de operações offline pendentes.
   */
  onReconnect?: () => Promise<void>
  /** Intervalo de polling em ms quando Realtime falha (padrão: 45 000) */
  pollInterval?: number
  /** Se false, o hook fica inativo (útil p/ condicionar por mês/rota) */
  enabled?: boolean
}

const POLL_INTERVAL_DEFAULT = 45_000
// iOS com WiFi sem internet pode manter fetch travado por minutos (TCP timeout).
// Após esse prazo tratamos como falha de rede e marcamos offline.
const NETWORK_TIMEOUT_MS = 10_000

export function useDataSync({
  cacheKey,
  tables,
  fetcher,
  onData,
  onReconnect,
  pollInterval = POLL_INTERVAL_DEFAULT,
  enabled = true,
}: UseDataSyncOptions): UseDataSyncReturn {
  const [status, setStatus] = useState<SyncStatus>('loading')
  const [temDados, setTemDados] = useState(false)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [isOnline, setIsOnline] = useState<boolean>(
    // No servidor o Node também tem `navigator`, mas sem `onLine`: compara com false
    // para não renderizar a tela como offline lá e divergir do cliente na hidratação.
    typeof navigator === 'undefined' || navigator.onLine !== false
  )

  const channelRef = useRef<RealtimeChannel | null>(null)
  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const isMountedRef = useRef(true)
  const isFetchingRef = useRef(false)
  const isOnlineRef = useRef(
    typeof navigator === 'undefined' || navigator.onLine !== false
  )
  // Geração do fetch: descarta resultados de fetches anteriores quando um novo começa.
  // Evita que fetches "zumbi" (pendentes após timeout) atualizem o estado.
  const fetchGenRef = useRef(0)
  // Última versão serializada dos dados em cache, para comparar sem reparsear
  // o localStorage a cada fetch. Resetada ao trocar de cacheKey.
  const lastSerializedRef = useRef<string | null>(null)

  // Usa refs para callbacks e tables — evita que mudanças de referência
  // disparem reconexões desnecessárias do Realtime ou re-adição de listeners.
  const fetcherRef = useRef(fetcher)
  const onDataRef = useRef(onData)
  const onReconnectRef = useRef(onReconnect)
  const tablesRef = useRef(tables)

  useEffect(() => { fetcherRef.current = fetcher })
  useEffect(() => { onDataRef.current = onData })
  useEffect(() => { onReconnectRef.current = onReconnect })
  useEffect(() => { tablesRef.current = tables })

  // ── Cache helpers ──────────────────────────────────────────────
  const readCache = useCallback((): unknown | null => {
    if (typeof window === 'undefined') return null
    try {
      const raw = localStorage.getItem(`datasync:${cacheKey}`)
      if (!raw) return null
      const data = JSON.parse(raw).data ?? null
      // Guarda a forma serializada para que o writeCache seguinte compare
      // strings direto, sem reparsear/reserializar o que está no storage.
      lastSerializedRef.current = data === null ? null : JSON.stringify(data)
      return data
    } catch {
      return null
    }
  }, [cacheKey])

  // Retorna true se os dados foram de fato persistidos (i.e., mudaram).
  // A comparação usa lastSerializedRef em vez de reler o localStorage: antes
  // cada fetch (inclusive o polling de 45s) fazia 1 parse + 2 stringify do
  // payload inteiro só para descobrir que nada mudou — agora é 1 stringify.
  const writeCache = useCallback((data: unknown): boolean => {
    if (typeof window === 'undefined' || data === undefined) return false
    try {
      const newStr = JSON.stringify(data)
      if (lastSerializedRef.current === null) {
        // Sem baseline em memória (ex: primeiro write após um readCache vazio):
        // recupera do storage uma única vez.
        const existing = localStorage.getItem(`datasync:${cacheKey}`)
        if (existing) lastSerializedRef.current = JSON.stringify(JSON.parse(existing).data)
      }
      if (lastSerializedRef.current === newStr) return false // dados inalterados
      localStorage.setItem(
        `datasync:${cacheKey}`,
        JSON.stringify({ data, ts: Date.now() })
      )
      lastSerializedRef.current = newStr
      return true
    } catch {
      // localStorage cheio ou indisponível — sem crash
      return false
    }
  }, [cacheKey])

  // ── Fetch principal ────────────────────────────────────────────
  // Depende apenas de writeCache (estável por cacheKey) — fetcher e onData
  // são acessados via refs para não causar recriações desnecessárias.
  const doFetch = useCallback(async () => {
    if (!isMountedRef.current || !isOnlineRef.current) return
    if (isFetchingRef.current) return
    isFetchingRef.current = true
    const gen = ++fetchGenRef.current
    try {
      const networkTimeout = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('network_timeout')), NETWORK_TIMEOUT_MS)
      )
      const data = await Promise.race([fetcherRef.current(), networkTimeout])
      // Descarta resultado se o componente desmontou OU se um fetch mais recente já começou
      if (!isMountedRef.current || gen !== fetchGenRef.current) return
      if (data !== undefined && data !== null) {
        const changed = writeCache(data)
        // Só repropaga para a UI se os dados mudaram
        if (changed) onDataRef.current?.(data)
      }
      setTemDados(true)
      setStatus('fresh')
      setLastUpdated(new Date())
    } catch (err) {
      if (!isMountedRef.current || gen !== fetchGenRef.current) return
      const msg = String(err instanceof Error ? err.message : err).toLowerCase()
      // Falha de rede: timeout local ou "failed to fetch" do fetch API.
      // Ocorre no iOS com WiFi sem internet, onde navigator.onLine = true
      // mas o TCP trava sem retornar erro rapidamente.
      const isNetworkFailure =
        msg.includes('network_timeout') ||
        msg.includes('failed to fetch') ||
        msg.includes('network error') ||
        msg.includes('networkerror')
      if (isNetworkFailure) {
        isOnlineRef.current = false
        setIsOnline(false)
        setStatus('offline')
      } else {
        console.error('[useDataSync] fetch error:', err)
        // Mantém status atual se já havia dados; sinaliza stale caso contrário
        setStatus(prev => prev === 'loading' ? 'stale' : prev)
      }
    } finally {
      isFetchingRef.current = false
    }
  }, [writeCache])

  // ── Realtime ───────────────────────────────────────────────────
  // tablesRef evita que mudanças de referência do array disparem reconexões
  const setupRealtime = useCallback(() => {
    if (channelRef.current) {
      supabase.removeChannel(channelRef.current)
      channelRef.current = null
    }
    if (tablesRef.current.length === 0) return

    const channel = supabase.channel(`datasync:${cacheKey}`)

    tablesRef.current.forEach((table) => {
      channel.on(
        'postgres_changes' as Parameters<typeof channel.on>[0],
        { event: '*', schema: 'public', table },
        () => {
          if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current)
          debounceTimerRef.current = setTimeout(() => { doFetch() }, 1500)
        }
      )
    })

    channel.subscribe()
    channelRef.current = channel
  }, [cacheKey, doFetch])

  // ── Polling fallback ───────────────────────────────────────────
  const startPolling = useCallback(() => {
    if (pollTimerRef.current) clearInterval(pollTimerRef.current)
    pollTimerRef.current = setInterval(() => {
      // Pausa polling quando o app está em background (document.hidden).
      // Evita requests desnecessários que drenam bateria no iOS/Android.
      if (isMountedRef.current && !document.hidden) doFetch()
    }, pollInterval)
  }, [doFetch, pollInterval])

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current) {
      clearInterval(pollTimerRef.current)
      pollTimerRef.current = null
    }
  }, [])

  // ── Online / Offline ───────────────────────────────────────────
  // setupRealtime e doFetch são estáveis (cacheKey-scoped) — este efeito
  // só re-roda quando cacheKey muda, não a cada render do pai.
  useEffect(() => {
    async function handleOnline() {
      isOnlineRef.current = true
      setIsOnline(true)
      setStatus('loading')
      // Realtime antes do flush: evita perder eventos durante a sincronização da fila
      setupRealtime()
      if (onReconnectRef.current) {
        try { await onReconnectRef.current() } catch { /* flushQueue não lança; defensive */ }
      }
      doFetch()
    }
    function handleOffline() {
      isOnlineRef.current = false
      setIsOnline(false)
      setStatus('offline')
    }
    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)
    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
    }
  }, [setupRealtime, doFetch])

  // ── Revalida ao voltar ao foco ─────────────────────────────────
  useEffect(() => {
    function handleVisibility() {
      if (document.visibilityState !== 'visible') return
      // Ressincroniza isOnlineRef com navigator.onLine ao voltar ao foco.
      // Trata o caso iOS onde a rede retorna silenciosamente sem disparar
      // window.online (porque navigator.onLine permaneceu true durante a
      // falha de fetch que marcou isOnlineRef = false).
      const browserOnline = typeof navigator === 'undefined' || navigator.onLine !== false
      if (browserOnline && !isOnlineRef.current) {
        isOnlineRef.current = true
        setIsOnline(true)
      }
      if (isOnlineRef.current) doFetch()
    }
    document.addEventListener('visibilitychange', handleVisibility)
    return () => document.removeEventListener('visibilitychange', handleVisibility)
  }, [doFetch])

  // ── Inicialização principal ────────────────────────────────────
  useEffect(() => {
    if (!enabled) return

    isMountedRef.current = true
    // Invalida qualquer fetch anterior ao trocar cacheKey (ex: troca de mês).
    // Sem isso: (a) fetch antigo bloquearia o novo via isFetchingRef=true;
    // (b) fetch antigo poderia sobrescrever dados do novo cacheKey se completasse
    //     após isMountedRef ser resetado/re-setado pelo cleanup + nova inicialização.
    fetchGenRef.current++
    isFetchingRef.current = false
    lastSerializedRef.current = null

    // 1. Serve cache imediatamente (stale-while-revalidate)
    const cached = readCache()
    if (cached !== null) {
      onDataRef.current?.(cached)
      setTemDados(true)
      setStatus('stale')
    } else {
      setTemDados(false)
      // Sem cache para este cacheKey: reseta para 'loading' para que a UI
      // exiba o skeleton enquanto aguarda o primeiro fetch (ex: troca de mês
      // sem cache — sem isso o status do mês anterior permanece 'fresh' e
      // dados do mês errado ficam visíveis até o fetch completar).
      setStatus('loading')
    }

    // 2. Busca dados frescos (ou sinaliza offline imediatamente)
    if (!isOnlineRef.current) {
      setStatus('offline')
    } else {
      doFetch()
    }

    // 3. Realtime para push de mudanças
    setupRealtime()

    // 4. Polling como fallback
    startPolling()

    return () => {
      isMountedRef.current = false
      stopPolling()
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current)
      if (channelRef.current) {
        supabase.removeChannel(channelRef.current)
        channelRef.current = null
      }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, cacheKey])

  // ── Refetch manual (background — não exibe skeleton) ──────────
  const refetch = useCallback(async () => {
    await doFetch()
  }, [doFetch])

  return { status, primeiraCarga: status === 'loading' && !temDados, lastUpdated, isOnline, refetch }
}
