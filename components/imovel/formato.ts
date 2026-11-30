const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']

/** '2026-09' → 'set/26' */
export function mesCurto(mes: string): string {
  const [a, m] = mes.split('-')
  return `${MESES[Number(m) - 1]}/${a.slice(2)}`
}

/** '2026-09-10' → '10/09/2026' */
export function dataBr(iso: string): string {
  const [a, m, d] = iso.slice(0, 10).split('-')
  return `${d}/${m}/${a}`
}

/** 0.0123 → '1,23%' */
export function pct(decimal: number, casas = 2): string {
  return `${(Number.isFinite(decimal) ? decimal * 100 : 0).toFixed(casas).replace('.', ',')}%`
}

/** 0.25 (já em %) → '0,25%' */
export function pctBruto(valor: number, casas = 2): string {
  return `${valor.toFixed(casas).replace('.', ',')}%`
}

export function hojeIso(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export const INPUT_CLASS =
  'w-full text-sm border border-gray-200 dark:border-gray-700 rounded-xl px-3 py-2.5 bg-gray-50 dark:bg-gray-800 text-gray-800 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-primary-400 focus:border-transparent transition-shadow'

export const CARD_CLASS = 'bg-white dark:bg-gray-900 rounded-3xl shadow-soft dark:border-gray-800 p-4'

export const CENARIO_COR = {
  otimista: { linha: '#10b981', texto: 'text-emerald-600 dark:text-emerald-400', bg: 'bg-emerald-50 dark:bg-emerald-900/20', anel: 'ring-emerald-400' },
  base: { linha: '#6366f1', texto: 'text-indigo-600 dark:text-indigo-400', bg: 'bg-indigo-50 dark:bg-indigo-900/20', anel: 'ring-indigo-400' },
  pessimista: { linha: '#f43f5e', texto: 'text-rose-600 dark:text-rose-400', bg: 'bg-rose-50 dark:bg-rose-900/20', anel: 'ring-rose-400' },
} as const

const BRL_INTEIRO = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })

/** 'R$ 882.323' — sem centavos, para caber nos cartões estreitos. */
export function brlInteiro(valor: number): string {
  return BRL_INTEIRO.format(Number.isFinite(valor) ? valor : 0)
}
