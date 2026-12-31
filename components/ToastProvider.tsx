'use client'

import {
  createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode,
} from 'react'
import { AlertCircle, CheckCircle2 } from 'lucide-react'

type TipoToast = 'ok' | 'erro'
interface OpcoesToast {
  acao?: { label: string; onClick: () => void }
}
export type ShowToast = (msg: string, tipo?: TipoToast, opcoes?: OpcoesToast) => void

const DURACAO_MS = 3500
const DURACAO_ACAO_MS = 5000
const SAIDA_MS = 200 // .toast-exit em globals.css

const ToastContext = createContext<ShowToast | null>(null)

/** Toast único do app: topo da tela, acima dos modais; o novo substitui o anterior. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<{ id: number; msg: string; tipo: TipoToast; acao?: OpcoesToast['acao'] } | null>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [saindo, setSaindo] = useState(false)
  const idRef = useRef(0)

  const limparTimer = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = null
  }, [])

  const showToast = useCallback<ShowToast>((msg, tipo = 'ok', opcoes) => {
    limparTimer()
    idRef.current += 1
    setToast({ id: idRef.current, msg, tipo, acao: opcoes?.acao })
    setSaindo(false)
    timerRef.current = setTimeout(() => {
      setSaindo(true)
      timerRef.current = setTimeout(() => setToast(null), SAIDA_MS)
    }, opcoes?.acao ? DURACAO_ACAO_MS : DURACAO_MS)
  }, [limparTimer])

  useEffect(() => limparTimer, [limparTimer])

  const Icone = toast?.tipo === 'erro' ? AlertCircle : CheckCircle2

  return (
    <ToastContext.Provider value={showToast}>
      {children}
      <div
        aria-live="polite"
        className="fixed inset-x-4 z-[300] flex justify-center pointer-events-none"
        style={{ top: 'calc(1rem + env(safe-area-inset-top, 0px))' }}
      >
        {toast && (
          <div
            key={toast.id}
            role={toast.tipo === 'erro' ? 'alert' : 'status'}
            className={`${saindo ? 'toast-exit' : 'toast-enter'} pointer-events-auto max-w-md flex items-center gap-2.5 px-4 py-2.5 rounded-2xl shadow-float text-sm font-medium text-white ${
              toast.tipo === 'erro' ? 'bg-red-600' : 'bg-gray-900 dark:bg-gray-700'
            }`}
          >
            <Icone className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span className="min-w-0 break-words">{toast.msg}</span>
            {toast.acao && (
              <button
                type="button"
                onClick={() => { limparTimer(); setToast(null); toast.acao?.onClick() }}
                className="shrink-0 -mr-1.5 px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-xs font-bold transition-colors"
              >
                {toast.acao.label}
              </button>
            )}
          </div>
        )}
      </div>
    </ToastContext.Provider>
  )
}

export function useToast(): ShowToast {
  const ctx = useContext(ToastContext)
  if (!ctx) throw new Error('useToast precisa do ToastProvider')
  return ctx
}
