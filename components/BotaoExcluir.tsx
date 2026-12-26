import { Trash2 } from 'lucide-react'

/**
 * Excluir dentro de um modal de edição. O gesto de deslizar só existe no toque;
 * este botão é o caminho para quem usa mouse ou teclado.
 */
export default function BotaoExcluir({ onClick, children = 'Excluir', className = 'mt-4' }: {
  onClick: () => void
  children?: React.ReactNode
  className?: string
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`w-full flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-red-50 text-red-600 text-sm font-semibold hover:bg-red-100 transition-all active:scale-[0.98] ${className}`}
    >
      <Trash2 className="w-4 h-4" aria-hidden="true" /> {children}
    </button>
  )
}

/** Ícone de excluir na própria linha, só em aparelhos com mouse. */
export function BotaoExcluirMouse({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={e => { e.stopPropagation(); onClick() }}
      aria-label={label}
      title="Excluir"
      className="hidden [@media(hover:hover)]:flex flex-none w-9 h-9 rounded-full items-center justify-center text-gray-400 hover:text-red-500 hover:bg-red-50 transition-colors"
    >
      <Trash2 className="w-4 h-4" aria-hidden="true" />
    </button>
  )
}
