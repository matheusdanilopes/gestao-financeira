'use client'

import { type ReactNode } from 'react'
import { ArrowLeft } from 'lucide-react'
import NotificacoesBell from '@/components/NotificacoesBell'
import DataStatusIndicator from '@/components/DataStatusIndicator'
import { useRefreshContext } from '@/components/RefreshProvider'
import { InfoPopover } from '@/components/InfoPopover'

interface PageHeaderProps {
  title: ReactNode
  /** Linha menor abaixo do título (contagens, última importação…) */
  subtitle?: ReactNode
  /** Texto do "i" ao lado do título */
  info?: string
  onBack?: () => void
  backLabel?: string
  /** Seletor de mês, na mesma linha do título */
  periodo?: ReactNode
  /** Botões à direita do título — use PAGE_HEADER_ACTION / PAGE_HEADER_PILL */
  actions?: ReactNode
  /** Mostra o sino de notificações */
  bell?: boolean
  /** Mostra o indicador "Atualizado há…" da tela (useGlobalSync) */
  sync?: boolean
  /** O pai tem padding lateral (.page-content): o topo estica até a borda */
  bleed?: boolean
  /** Controles fixos sob o título (abas, busca, campo de adicionar) */
  children?: ReactNode
}

/**
 * Topo das telas internas: uma linha com título, mês e ações numa superfície
 * própria (a mesma cor dos cards), fixo no scroll. Se título e controles não couberem juntos, os
 * controles descem para a linha de baixo — o título nunca é cortado por eles.
 */
export default function PageHeader({
  title, subtitle, info, onBack, backLabel = 'Voltar', periodo, actions, bell, sync, bleed, children,
}: PageHeaderProps) {
  const { syncState } = useRefreshContext()

  return (
    <header
      data-page-header
      className={`sticky top-0 lg:top-14 z-[10] bg-white border-b border-gray-200 text-gray-900 mb-3 lg:mb-4
                  pt-[calc(0.375rem+var(--safe-top))] pb-2 lg:pt-3 lg:pb-3 lg:border-x lg:rounded-b-2xl
                  ${bleed ? 'px-4 -mx-4 md:px-6 md:-mx-6 lg:px-5 lg:mx-0' : 'px-4 md:px-6 lg:px-5 lg:mx-8'}`}
    >
      <div className="flex flex-wrap items-center gap-x-2 min-h-[44px]">
        {onBack && (
          <button type="button" onClick={onBack} className={`${PAGE_HEADER_ACTION} -ml-2`} aria-label={backLabel}>
            <ArrowLeft className="w-5 h-5" strokeWidth={2} />
          </button>
        )}
        <h1 className="flex-auto max-w-full text-lg min-[380px]:text-xl font-bold leading-tight tracking-tight flex items-center gap-1 min-w-0">
          <span className="truncate">{title}</span>
          {info && <InfoPopover texto={info} />}
        </h1>
        {(periodo || actions || bell || (sync && syncState)) && (
          <div className="flex items-center gap-1 shrink-0 ml-auto -mr-1.5">
            {sync && syncState && (
              <DataStatusIndicator
                compact
                status={syncState.status}
                lastUpdated={syncState.lastUpdated}
                onRefresh={syncState.refetch}
              />
            )}
            {periodo}
            {actions}
            {bell && <NotificacoesBell />}
          </div>
        )}
      </div>
      {subtitle && <div className="text-xs text-gray-500 leading-snug pb-0.5">{subtitle}</div>}
      {children && <div className="mt-2 space-y-2">{children}</div>}
    </header>
  )
}

const BASE_ACAO =
  'flex items-center justify-center shrink-0 tap-scale transition-colors focus:outline-none ' +
  'focus-visible:ring-2 focus-visible:ring-primary-400 disabled:opacity-50 '

/** Botão só com ícone para `actions` e voltar */
export const PAGE_HEADER_ACTION = BASE_ACAO + 'w-10 h-10 rounded-xl text-gray-700 hover:bg-gray-100'
export const PAGE_HEADER_ACTION_ATIVA = BASE_ACAO + 'w-10 h-10 rounded-xl bg-primary-50 text-primary-700'

const BASE_TEXTO = BASE_ACAO + 'h-9 px-3 gap-1.5 rounded-xl text-xs font-semibold '

/** Botão com texto, para `actions` */
export const PAGE_HEADER_PILL = BASE_TEXTO + 'bg-gray-100 hover:bg-gray-200 text-gray-700'
export const PAGE_HEADER_PILL_ATIVA = BASE_TEXTO + 'bg-primary-50 text-primary-700'
/** Ação principal da tela (no máximo uma por topo) */
export const PAGE_HEADER_PRIMARIA = BASE_TEXTO + 'bg-primary-600 hover:bg-primary-700 text-white'
