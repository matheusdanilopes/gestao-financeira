'use client'

import ListaSuspensa from './ListaSuspensa'
import { CAMPO } from '@/lib/estilosUi'
import type { OpcaoSelect } from '@/lib/filtrarOpcoes'

export type { OpcaoSelect }

/** Lista simples de textos → opções do SelectField. */
export const opcoesDe = (valores: readonly string[]): OpcaoSelect[] =>
  valores.map(v => ({ value: v, label: v }))

/** Select de formulário. Para filtros em pílula, use FilterSelect. */
export default function SelectField({ value, onChange, options, className = CAMPO, ariaLabel }: {
  value: string
  onChange: (v: string) => void
  options: OpcaoSelect[]
  className?: string
  ariaLabel?: string
}) {
  return (
    <ListaSuspensa
      value={value}
      onChange={onChange}
      options={options}
      className={className}
      ariaLabel={ariaLabel}
      rotulo={options.find(o => o.value === value)?.label ?? (value || 'Selecione')}
    />
  )
}
