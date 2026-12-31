// Skeletons com o formato de cada tela: quando os dados chegam, nada pula de lugar.

export function SkeletonDespesas() {
  return (
    <div className="space-y-3 skeleton-group">
      <div className="bg-white rounded-3xl shadow-soft p-4 space-y-3">
        <div className="grid grid-cols-3 gap-2">
          <div className="h-16 bg-gray-100 rounded-2xl" />
          <div className="h-16 bg-gray-100 rounded-2xl" />
          <div className="h-16 bg-gray-100 rounded-2xl" />
        </div>
        <div className="space-y-1.5">
          <div className="flex justify-between">
            <div className="h-3 bg-gray-100 rounded-full w-24" />
            <div className="h-3 bg-gray-100 rounded-full w-8" />
          </div>
          <div className="h-2 bg-gray-100 rounded-full" />
        </div>
      </div>
      {[1, 2, 3].map((i) => (
        <div key={i} className="bg-white rounded-3xl shadow-soft overflow-hidden">
          <div className="px-4 py-2.5 bg-gray-50 border-b border-gray-100">
            <div className="h-4 bg-gray-100 rounded-full w-24" />
          </div>
          <div className="divide-y divide-gray-100">
            {[1, 2].map((j) => (
              <div key={j} className="px-4 py-3 flex items-center gap-3">
                <div className="w-2 h-2 rounded-full bg-gray-100 shrink-0" />
                <div className="flex-1 space-y-1.5">
                  <div className="h-3.5 bg-gray-100 rounded-full w-3/4" />
                  <div className="h-3 bg-gray-100 rounded-full w-1/3" />
                </div>
                <div className="h-4 bg-gray-100 rounded-full w-16 shrink-0" />
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}

export function SkeletonReceitas() {
  return (
    <div className="space-y-3 skeleton-group">
      <div className="bg-white rounded-3xl shadow-soft p-4 space-y-3">
        <div className="flex items-center gap-2">
          <div className="w-5 h-5 bg-gray-100 rounded-lg shrink-0" />
          <div className="h-4 bg-gray-100 rounded-full w-40" />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="h-20 bg-gray-100 rounded-2xl" />
          <div className="h-20 bg-gray-100 rounded-2xl" />
        </div>
        <div className="space-y-1.5">
          <div className="flex justify-between">
            <div className="h-3 bg-gray-100 rounded-full w-28" />
            <div className="h-3 bg-gray-100 rounded-full w-8" />
          </div>
          <div className="h-2 bg-gray-100 rounded-full" />
        </div>
      </div>
      <div className="bg-white rounded-3xl shadow-soft overflow-hidden">
        {[1, 2, 3].map((i) => (
          <div key={i} className="px-4 py-3 flex items-center gap-3 border-b border-gray-100 last:border-b-0">
            <div className="w-2 h-2 rounded-full bg-gray-100 shrink-0" />
            <div className="flex-1 space-y-1.5">
              <div className="h-3.5 bg-gray-100 rounded-full w-2/3" />
              <div className="h-2 bg-gray-100 rounded-full w-full" />
            </div>
            <div className="h-4 bg-gray-100 rounded-full w-16 shrink-0" />
          </div>
        ))}
      </div>
    </div>
  )
}

export function SkeletonInvestimentos() {
  return (
    <div className="space-y-3 skeleton-group">
      <div className="bg-white rounded-3xl shadow-soft p-4 space-y-3">
        <div className="flex items-center gap-2">
          <div className="w-5 h-5 bg-gray-100 rounded-lg shrink-0" />
          <div className="h-4 bg-gray-100 rounded-full w-48" />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="h-20 bg-gray-100 rounded-2xl" />
          <div className="h-20 bg-gray-100 rounded-2xl" />
          <div className="h-20 bg-gray-100 rounded-2xl" />
          <div className="h-20 bg-gray-100 rounded-2xl" />
        </div>
        <div className="space-y-1.5">
          <div className="flex justify-between">
            <div className="h-3 bg-gray-100 rounded-full w-32" />
            <div className="h-3 bg-gray-100 rounded-full w-8" />
          </div>
          <div className="h-2 bg-gray-100 rounded-full" />
        </div>
      </div>
      <div className="bg-white rounded-3xl shadow-soft overflow-hidden">
        {[1, 2, 3].map((i) => (
          <div key={i} className="px-4 py-3 border-b border-gray-100 last:border-b-0">
            <div className="flex items-center gap-3 mb-2">
              <div className="w-2 h-2 rounded-full bg-gray-100 shrink-0" />
              <div className="flex-1 space-y-1.5">
                <div className="h-3.5 bg-gray-100 rounded-full w-2/3" />
                <div className="h-3 bg-gray-100 rounded-full w-1/3" />
              </div>
              <div className="h-4 bg-gray-100 rounded-full w-20 shrink-0" />
            </div>
            <div className="pl-5">
              <div className="h-1.5 bg-gray-100 rounded-full w-full" />
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

/** Dois cartões de total e uma lista com cabeçalho (assinaturas, compras previstas, parcelamentos) */
export function SkeletonResumoLista() {
  return (
    <div className="space-y-3 skeleton-group">
      <div className="grid grid-cols-2 gap-3">
        {[0, 1].map(i => (
          <div key={i} className="bg-white rounded-2xl shadow-soft p-4 flex flex-col items-center gap-2">
            <div className="h-3 bg-gray-100 rounded-full w-20" />
            <div className="h-5 bg-gray-100 rounded-full w-28" />
            <div className="h-3 bg-gray-100 rounded-full w-16" />
          </div>
        ))}
      </div>
      <SkeletonLinhas linhas={5} cabecalho />
    </div>
  )
}

/** Lista simples numa superfície só (mercado, compras) */
export function SkeletonLinhas({ linhas = 6, cabecalho = false }: { linhas?: number; cabecalho?: boolean }) {
  return (
    <div className="bg-white rounded-3xl shadow-soft overflow-hidden divide-y divide-gray-100 skeleton-group">
      {cabecalho && (
        <div className="px-4 py-3 flex justify-between">
          <div className="h-3.5 bg-gray-100 rounded-full w-28" />
          <div className="h-3.5 bg-gray-100 rounded-full w-16" />
        </div>
      )}
      {Array.from({ length: linhas }, (_, i) => (
        <div key={i} className="px-4 py-3.5 flex items-center gap-3">
          <div className="w-6 h-6 rounded-full bg-gray-100 shrink-0" />
          <div className="flex-1 space-y-1.5">
            <div className="h-3.5 bg-gray-100 rounded-full" style={{ width: `${50 + (i * 17) % 35}%` }} />
            <div className="h-2.5 bg-gray-100 rounded-full w-1/4" />
          </div>
          <div className="h-4 bg-gray-100 rounded-full w-14 shrink-0" />
        </div>
      ))}
    </div>
  )
}

/** Cartões soltos (relatórios, listas, configurações); em grade a partir de `sm` na wishlist */
export function SkeletonCartoes({ quantidade = 5, grade = false }: { quantidade?: number; grade?: boolean }) {
  return (
    <div className={`skeleton-group ${grade ? 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3' : 'space-y-3'}`}>
      {Array.from({ length: quantidade }, (_, i) => (
        <div key={i} className="bg-white rounded-3xl shadow-soft p-4 flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-gray-100 shrink-0" />
          <div className="flex-1 space-y-2">
            <div className="h-4 bg-gray-100 rounded-full" style={{ width: `${45 + (i * 13) % 35}%` }} />
            <div className="h-3 bg-gray-100 rounded-full w-full" />
            <div className="h-3 bg-gray-100 rounded-full w-1/3" />
          </div>
        </div>
      ))}
    </div>
  )
}

/** Conversa do Fin: balões alternados e o campo de mensagem */
export function SkeletonConversa() {
  return (
    <div className="space-y-4">
      {['w-3/4', 'w-1/2 ml-auto', 'w-2/3', 'w-2/5 ml-auto'].map((largura, i) => (
        <div key={i} className={`skeleton rounded-2xl ${i % 2 ? 'h-11' : 'h-20'} ${largura}`} />
      ))}
    </div>
  )
}
