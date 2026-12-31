'use client'

import PilulaDeslizante from '@/components/PilulaDeslizante'

export interface OpcaoSeletor<T extends string | number> {
  valor: T
  label: string
}

/**
 * Controle segmentado usado nos filtros dos relatórios (janela de meses,
 * fonte dos dados, responsável). Fica no cabeçalho fixo, então precisa
 * caber em uma linha no celular — daí o scroll horizontal.
 */
export default function SeletorOpcoes<T extends string | number>({
  opcoes, valor, onChange, ariaLabel,
}: {
  opcoes: OpcaoSeletor<T>[]
  valor: T
  onChange: (valor: T) => void
  ariaLabel: string
}) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className="relative flex gap-1 rounded-2xl p-1 overflow-x-auto scrollbar-hide bg-gray-100"
    >
      <PilulaDeslizante />
      {opcoes.map(opcao => {
        const ativo = opcao.valor === valor
        return (
          <button
            key={String(opcao.valor)}
            type="button"
            onClick={() => onChange(opcao.valor)}
            aria-pressed={ativo}
            className={`relative flex-1 whitespace-nowrap px-2 py-2 rounded-xl text-xs font-semibold
                        transition-all duration-150 ease-smooth tap-scale
                        focus-visible:outline-none focus-visible:ring-2
                        focus-visible:ring-primary-300
                        ${ativo
                          ? 'text-gray-900'
                          : 'text-gray-600 hover:text-gray-700'}`}
          >
            {opcao.label}
          </button>
        )
      })}
    </div>
  )
}
