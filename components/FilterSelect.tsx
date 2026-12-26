'use client'

import ListaSuspensa from './ListaSuspensa'
import type { OpcaoSelect } from '@/lib/filtrarOpcoes'

/**
 * FilterSelect — dropdown de filtro em pílula.
 *
 * A primeira opção é tratada como "sem filtro": quando selecionada, a pílula
 * fica neutra (cinza); qualquer outra opção destaca a pílula em primary.
 */
export default function FilterSelect({ value, onChange, options }: {
  value: string
  onChange: (v: string) => void
  options: OpcaoSelect[]
}) {
  const isActive = value !== options[0]?.value
  const rotulo = options.find(o => o.value === value)?.label ?? options[0]?.label ?? ''

  return (
    <div className="flex-1 min-w-0">
      <ListaSuspensa
        compacta
        value={value}
        onChange={onChange}
        options={options}
        rotulo={rotulo}
        ariaLabel={`Filtro: ${rotulo}`}
        className={`w-full px-3 py-2 rounded-xl text-xs font-semibold transition-all duration-150 border
                    ${isActive
                      ? 'bg-primary-600 text-white border-primary-600 shadow-sm'
                      : 'bg-gray-100 text-gray-600 border-transparent hover:bg-gray-200 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700'}`}
      />
    </div>
  )
}
