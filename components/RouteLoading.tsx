/**
 * Skeleton genérico usado pelos loading.tsx de cada rota — preenche a área de
 * conteúdo (bottom nav do ClientShell continua montada) enquanto o chunk da
 * rota carrega, evitando o "frame em branco" durante a troca de tela. Imita o
 * PageHeader (uma linha com título e mês) para nada pular quando a tela chega.
 */
export default function RouteLoading() {
  return (
    <div className="min-h-screen bg-gray-50 dark:bg-[#0f172a] page-bottom-safe page-enter" aria-hidden="true">
      <div className="route-progress" />
      <div className="bg-white px-4 md:px-6 lg:px-5 lg:mx-8 lg:border-x lg:rounded-b-2xl pt-[calc(0.375rem+var(--safe-top))] pb-2 lg:pt-3 lg:pb-3 mb-3 border-b border-gray-200">
        <div className="flex items-center justify-between min-h-[44px]">
          <div className="skeleton h-6 w-32" />
          <div className="skeleton h-6 w-24" />
        </div>
      </div>
      <div className="page-content space-y-3 lg:pt-4">
        <div className="skeleton h-24 w-full rounded-3xl" />
        <div className="skeleton h-24 w-full rounded-3xl" />
        <div className="skeleton h-40 w-full rounded-3xl" />
      </div>
    </div>
  )
}
