'use client'

import {
  createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode,
} from 'react'
import { Trash2, type LucideIcon } from 'lucide-react'
import { BottomSheet } from './BottomSheet'
import { BTN_ALERTA, BTN_CANCELAR, BTN_PERIGO } from '@/lib/estilosUi'

type Tom = 'perigo' | 'alerta'

const TOM: Record<Tom, { fundo: string; icone: string; botao: string }> = {
  perigo: { fundo: 'bg-red-50 dark:bg-red-900/30', icone: 'text-red-500', botao: BTN_PERIGO },
  alerta: { fundo: 'bg-amber-50 dark:bg-amber-900/30', icone: 'text-amber-600', botao: BTN_ALERTA },
}

interface Conteudo {
  titulo: string
  descricao?: ReactNode
  botao?: string
  tom?: Tom
  icone?: LucideIcon
}

/**
 * Confirmação padrão do app. Ao confirmar, o sheet anima a saída, chama
 * `onFechar` (que deve desmontá-lo) e só então `onConfirmar`.
 */
export function ConfirmSheet({
  onFechar,
  onConfirmar,
  children,
  ...conteudo
}: Conteudo & {
  onFechar: () => void
  onConfirmar: () => void
  /** Opções extras, entre a descrição e os botões. */
  children?: ReactNode
}) {
  // BottomSheet só tem um onClose, chamado após a animação — guardamos aqui se
  // a saída foi por confirmação.
  const confirmou = useRef(false)

  return (
    <BottomSheet
      variante="dialogo"
      ariaLabel={conteudo.titulo}
      onClose={() => {
        onFechar()
        if (confirmou.current) onConfirmar()
      }}
    >
      {close => (
        <Corpo {...conteudo} onCancelar={close} onConfirmar={() => { confirmou.current = true; close() }}>
          {children}
        </Corpo>
      )}
    </BottomSheet>
  )
}

function Corpo({
  titulo,
  descricao,
  botao = 'Excluir',
  tom = 'perigo',
  icone: Icone = Trash2,
  onCancelar,
  onConfirmar,
  children,
}: Conteudo & { onCancelar: () => void; onConfirmar: () => void; children?: ReactNode }) {
  const cancelarRef = useRef<HTMLButtonElement>(null)
  useEffect(() => { cancelarRef.current?.focus() }, [])
  const cores = TOM[tom]

  return (
    <>
      <div className="flex items-center gap-3.5 mb-5">
        <div className={`w-11 h-11 rounded-full flex items-center justify-center flex-none ${cores.fundo}`}>
          <Icone className={`w-5 h-5 ${cores.icone}`} aria-hidden="true" strokeWidth={2} />
        </div>
        <div className="min-w-0">
          <h3 className="text-base font-semibold text-gray-900 dark:text-white leading-snug">{titulo}</h3>
          {descricao && (
            <div className="text-sm text-gray-500 dark:text-gray-400 mt-0.5 break-words">{descricao}</div>
          )}
        </div>
      </div>
      {children && <div className="mb-5 space-y-3">{children}</div>}
      <div className="flex gap-3">
        <button ref={cancelarRef} type="button" onClick={onCancelar} className={BTN_CANCELAR}>Cancelar</button>
        <button type="button" onClick={onConfirmar} className={cores.botao}>{botao}</button>
      </div>
    </>
  )
}

type Confirmar = (pedido: Conteudo) => Promise<boolean>

const ConfirmContext = createContext<Confirmar | null>(null)

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [pedido, setPedido] = useState<(Conteudo & { id: number }) | null>(null)
  const resolverRef = useRef<((ok: boolean) => void) | null>(null)
  const idRef = useRef(0)

  const responder = useCallback((ok: boolean) => {
    resolverRef.current?.(ok)
    resolverRef.current = null
  }, [])

  const confirmar = useCallback<Confirmar>(novo => {
    responder(false) // um pedido anterior ainda aberto vale como cancelado
    idRef.current += 1
    setPedido({ ...novo, id: idRef.current })
    return new Promise<boolean>(resolve => { resolverRef.current = resolve })
  }, [responder])

  return (
    <ConfirmContext.Provider value={confirmar}>
      {children}
      {pedido && (
        <PedidoSheet
          key={pedido.id}
          pedido={pedido}
          onResposta={ok => { setPedido(null); responder(ok) }}
        />
      )}
    </ConfirmContext.Provider>
  )
}

function PedidoSheet({ pedido, onResposta }: { pedido: Conteudo; onResposta: (ok: boolean) => void }) {
  const { titulo, descricao, botao, tom, icone } = pedido
  const ok = useRef(false)
  return (
    <BottomSheet variante="dialogo" ariaLabel={titulo} onClose={() => onResposta(ok.current)}>
      {close => (
        <Corpo
          titulo={titulo}
          descricao={descricao}
          botao={botao}
          tom={tom}
          icone={icone}
          onCancelar={close}
          onConfirmar={() => { ok.current = true; close() }}
        />
      )}
    </BottomSheet>
  )
}

/** Substitui o `confirm()` nativo: `if (!(await confirmar({ titulo }))) return` */
export function useConfirmar(): Confirmar {
  const ctx = useContext(ConfirmContext)
  if (!ctx) throw new Error('useConfirmar precisa do ConfirmProvider')
  return ctx
}
