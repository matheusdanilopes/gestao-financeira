/**
 * Skeleton com o mesmo formato do Dashboard (saldo + abas + atalhos + fatura) —
 * quando o conteúdo chega, nada "pula" de lugar.
 */
export default function Loading() {
  return (
    <div className="min-h-screen bg-gray-50 page-bottom-safe" aria-hidden="true">
      <div className="route-progress" />
      <div className="px-4 md:px-6 lg:px-8 pt-[calc(0.75rem+var(--safe-top))] pb-4 lg:pt-6">
        <div className="flex items-center justify-between h-10">
          <div className="skeleton h-4 w-44" />
          <div className="skeleton h-6 w-16" />
        </div>
        <div className="skeleton mt-3 h-10 w-48" />
        <div className="mt-4 space-y-3">
          <div className="skeleton h-4 w-36" />
          <div className="skeleton h-10 w-56" />
          <div className="skeleton h-1.5 w-full" />
          <div className="skeleton h-12" />
        </div>
      </div>
      <div className="page-content space-y-4 pt-1">
        <div className="skeleton h-10 w-full lg:max-w-xs mb-3" />
        <div className="grid grid-cols-3 gap-2 lg:flex -mb-1">
          {[0, 1, 2].map(i => (
            <div key={i} className="skeleton h-9 lg:w-28" />
          ))}
        </div>
        <div className="skeleton h-64 w-full" />
      </div>
    </div>
  )
}
