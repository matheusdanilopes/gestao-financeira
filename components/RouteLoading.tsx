import { ViewTransition } from 'react'
import {
  SkeletonCartoes, SkeletonConversa, SkeletonDespesas, SkeletonLinhas, SkeletonResumoLista,
} from './Skeletons'

const CORPOS = {
  cartoes: <SkeletonCartoes />,
  grade: <SkeletonCartoes quantidade={6} grade />,
  linhas: <SkeletonLinhas linhas={8} />,
  resumo: <SkeletonResumoLista />,
  financas: <SkeletonDespesas />,
  conversa: <SkeletonConversa />,
}

/**
 * Skeleton usado pelos loading.tsx de cada rota — preenche a área de conteúdo
 * (a barra do ClientShell continua montada) enquanto o chunk da rota carrega.
 * Imita o PageHeader e o formato da tela, e se dissolve quando ela fica pronta
 * (.esqueleto em globals.css).
 */
export default function RouteLoading({ corpo = 'cartoes', controle = false }: {
  corpo?: keyof typeof CORPOS
  /** Linha de abas ou campo dentro do topo */
  controle?: boolean
}) {
  return (
    <ViewTransition exit="esqueleto" default="none">
      <div className="min-h-screen bg-gray-50 page-bottom-safe" aria-hidden="true">
        <div className="route-progress" />
        <div
          data-page-header
          className="bg-white px-4 md:px-6 lg:px-5 lg:mx-8 lg:border-x lg:rounded-b-2xl pt-[calc(0.375rem+var(--safe-top))] pb-2 lg:pt-3 lg:pb-3 mb-3 lg:mb-4 border-b border-gray-200"
        >
          <div className="flex items-center justify-between min-h-[44px]">
            <div className="skeleton h-6 w-32" />
            <div className="skeleton h-6 w-24" />
          </div>
          {controle && <div className="skeleton h-11 w-full mt-2" />}
        </div>
        <div className="page-content">{CORPOS[corpo]}</div>
      </div>
    </ViewTransition>
  )
}
