'use client'

import { createContext, startTransition, useCallback, useContext, useEffect, useState } from 'react'
import { startOfMonth, addMonths, format, parseISO } from 'date-fns'
import { supabase } from '@/lib/supabaseClient'
import { abrirNoProximoMes } from '@/lib/mesInicial'

const STORAGE_KEY = 'gestao:periodo'

// O período escolhido vale só para a sessão (sessionStorage): ao reabrir o app ele
// volta ao mês atual em vez de reabrir no último mês visto, inclusive o de um deep link.
function readPersistedPeriod(): Date | null {
  if (typeof window === 'undefined') return null
  try {
    const saved = sessionStorage.getItem(STORAGE_KEY)
    if (!saved) return null
    return startOfMonth(parseISO(saved + '-01'))
  } catch {
    return null
  }
}

// Último mês cuja fatura já estava paga (yyyy-MM-dd), por aparelho.
const QUITADO_KEY = 'gestao:mes-quitado'

function lerMesQuitado(): string | null {
  try { return localStorage.getItem(QUITADO_KEY) } catch { return null }
}

function gravarMesQuitado(mesRef: string | null) {
  try {
    if (mesRef) localStorage.setItem(QUITADO_KEY, mesRef)
    else localStorage.removeItem(QUITADO_KEY)
  } catch { /* storage indisponível: só perde o atalho da abertura */ }
}

interface MesContextType {
  mesAtual: Date
  setMesAtual: (mes: Date) => void
}

const MesContext = createContext<MesContextType>({
  mesAtual: startOfMonth(new Date()),
  setMesAtual: () => {},
})

export function useMes() {
  return useContext(MesContext)
}

export function MesProvider({ children }: { children: React.ReactNode }) {
  const [mesAtual, setMes] = useState(() => readPersistedPeriod() ?? startOfMonth(new Date()))

  useEffect(() => {
    // Remove o período que versões anteriores gravavam no localStorage
    try { localStorage.removeItem(STORAGE_KEY) } catch {}

    // Skip auto-advance if user already selected a period manually
    if (readPersistedPeriod() !== null) return

    async function calcularMesInicial() {
      if (typeof navigator !== 'undefined' && !navigator.onLine) return

      try {
        const mesRef = format(startOfMonth(new Date()), 'yyyy-MM-dd')
        const { data: planejamento } = await supabase
          .from('planejamento')
          .select('valor_previsto, pago, valor_real, item')
          .eq('mes_referencia', mesRef)

        // Falha de rede ou sem sessão: mantém o que já está na tela
        if (!planejamento || planejamento.length === 0) return
        const avancar = abrirNoProximoMes(planejamento)
        gravarMesQuitado(avancar ? mesRef : null)

        // Usuário escolheu um período enquanto a verificação rodava: mantém a escolha
        if (readPersistedPeriod() !== null) return
        setMes(prev => {
          const inicial = addMonths(startOfMonth(new Date()), avancar ? 1 : 0)
          return prev.getTime() === inicial.getTime() ? prev : inicial
        })
      } catch {
        // silencioso: período permanece no mês atual
      }
    }

    // Já se sabia, na última abertura, que a fatura deste mês estava paga: abre direto
    // no próximo, sem mostrar o mês atual antes. A consulta abaixo confirma.
    if (lerMesQuitado() === format(startOfMonth(new Date()), 'yyyy-MM-dd')) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setMes(startOfMonth(addMonths(new Date(), 1)))
    }
    calcularMesInicial()
  }, [])

  const setMesAtual = useCallback((mes: Date) => {
    const normalized = startOfMonth(mes)
    try { sessionStorage.setItem(STORAGE_KEY, format(normalized, 'yyyy-MM')) } catch {}
    startTransition(() => setMes(normalized))
  }, [])

  return (
    <MesContext.Provider value={{ mesAtual, setMesAtual }}>
      {children}
    </MesContext.Provider>
  )
}
