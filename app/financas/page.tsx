'use client'

import { Suspense, useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import dynamic from 'next/dynamic'
import MonthSelector from '@/components/MonthSelector'
import { useMes } from '@/components/MesProvider'
import PageHeader from '@/components/PageHeader'
import PilulaDeslizante from '@/components/PilulaDeslizante'
import { SkeletonDespesas, SkeletonReceitas, SkeletonInvestimentos } from '@/components/Skeletons'

// Lazy-loaded — cada tab só carrega quando ativada pela primeira vez
const ChecklistMensal = dynamic(() => import('@/components/ChecklistMensal'), {
  ssr: false,
  loading: () => <SkeletonDespesas />,
})
const ReceitasMensal = dynamic(() => import('@/components/ReceitasMensal'), {
  ssr: false,
  loading: () => <SkeletonReceitas />,
})
const InvestimentosMensal = dynamic(() => import('@/components/InvestimentosMensal'), {
  ssr: false,
  loading: () => <SkeletonInvestimentos />,
})

import { useDataSync } from '@/lib/useDataSync'
import { format } from 'date-fns'
import { calcularSaldoInvestimentos } from '@/lib/calcularSaldoInvestimentos'

type Tab = 'despesas' | 'receitas' | 'investimentos'

// ── Configuração visual das tabs ─────────────────────────────────────────────

const TAB_CONFIG: Record<Tab, { label: string; dotClass: string }> = {
  despesas:      { label: 'Despesas',      dotClass: 'bg-red-500' },
  receitas:      { label: 'Receitas',      dotClass: 'bg-emerald-500' },
  investimentos: { label: 'Investimentos', dotClass: 'bg-violet-600' },
}

function FinancasContent() {
  const searchParams = useSearchParams()
  const [abaAtual, setAbaAtual] = useState<Tab>('despesas')
  const { mesAtual, setMesAtual } = useMes()

  // Sincroniza a tab com o parâmetro da URL sempre que a navegação mudar
  useEffect(() => {
    const tab = searchParams.get('tab') as Tab | null
    if (tab === 'receitas' || tab === 'investimentos' || tab === 'despesas') {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setAbaAtual(tab)
    } else {
      setAbaAtual('despesas')
    }
  }, [searchParams])

  const [saldo, setSaldo] = useState(0)
  const [saldoPrevisto, setSaldoPrevisto] = useState(0)
  const [receitasInvestimento, setReceitasInvestimento] = useState(0)

  const fetcher = useCallback(() => calcularSaldoInvestimentos(mesAtual), [mesAtual])
  const { status } = useDataSync({
    cacheKey: `investimentos-saldo:financas:${format(mesAtual, 'yyyy-MM')}`,
    tables: ['transacoes_nubank', 'planejamento'],
    fetcher,
    onData: (data: unknown) => {
      const d = data as { saldo: number; saldoPrevisto: number; receitasInvestimento?: number }
      setSaldo(d.saldo)
      setSaldoPrevisto(d.saldoPrevisto)
      // Cache salvo antes deste campo existir não o traz.
      setReceitasInvestimento(d.receitasInvestimento ?? 0)
    },
  })

  const carregandoInvest = status === 'loading'

  return (
    <div className="min-h-screen bg-gray-50 page-bottom-safe">
      <PageHeader title="Finanças" bell sync periodo={<MonthSelector compact value={mesAtual} onChange={setMesAtual} />}>
        {/* Tab bar */}
        <div className="bg-gray-100 rounded-2xl p-1 flex gap-1 relative" role="tablist">
          <PilulaDeslizante />
          {(Object.keys(TAB_CONFIG) as Tab[]).map((tab) => {
            const cfg = TAB_CONFIG[tab]
            const isActive = abaAtual === tab
            return (
              <button
                key={tab}
                role="tab"
                aria-selected={isActive}
                aria-label={cfg.label}
                onClick={() => setAbaAtual(tab)}
                className={`
                  relative flex-1 flex items-center justify-center gap-1.5 py-2 px-2 rounded-xl
                  text-xs font-semibold transition-all duration-200 ease-smooth
                  tap-scale min-h-[36px]
                  ${isActive
                    ? 'text-gray-900'
                    : 'text-gray-600 hover:text-gray-900'}
                `}
              >
                {isActive && (
                  <span className={`w-1.5 h-1.5 rounded-full ${cfg.dotClass} shrink-0`} />
                )}
                <span className="truncate">{cfg.label}</span>
              </button>
            )
          })}
        </div>
      </PageHeader>

      <div className="page-content">
        {abaAtual === 'despesas' && (
          <div key="despesas" className="tab-content-enter">
            <ChecklistMensal mesSelecionado={mesAtual} />
          </div>
        )}
        {abaAtual === 'receitas' && (
          <div key="receitas" className="tab-content-enter">
            <ReceitasMensal mesSelecionado={mesAtual} />
          </div>
        )}
        {abaAtual === 'investimentos' && (
          <div key="investimentos" className="tab-content-enter">
            {carregandoInvest ? (
              <SkeletonInvestimentos />
            ) : (
              <InvestimentosMensal
                mesSelecionado={mesAtual}
                saldo={saldo + receitasInvestimento}
                saldoPrevisto={saldoPrevisto + receitasInvestimento}
                receitasInvestimento={receitasInvestimento}
              />
            )}
          </div>
        )}
      </div>
    </div>
  )
}

export default function FinancasPage() {
  return (
    <Suspense>
      <FinancasContent />
    </Suspense>
  )
}
