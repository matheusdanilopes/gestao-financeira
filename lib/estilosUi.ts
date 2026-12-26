/** Classes compartilhadas de botões e campos de formulário. */

const BTN = 'py-3 rounded-xl font-semibold transition-all active:scale-[0.97] disabled:opacity-50'

export const BTN_PRIMARIO = `flex-1 ${BTN} bg-primary-600 text-white hover:bg-primary-700`
export const BTN_CANCELAR = `flex-1 ${BTN} bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700`
export const BTN_PERIGO = `flex-1 ${BTN} bg-red-600 text-white hover:bg-red-700`
export const BTN_ALERTA = `flex-1 ${BTN} bg-amber-700 text-white hover:bg-amber-800`

const CAMPO_BASE =
  'w-full border border-gray-200 dark:border-gray-700 rounded-xl p-3 bg-white dark:bg-gray-900 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-primary-400 transition-shadow'

export const CAMPO = `${CAMPO_BASE} text-sm`
/** Campo de valor em destaque (o principal do formulário). */
export const CAMPO_VALOR = `${CAMPO_BASE} text-lg font-semibold num`
/** Campo denso, para grades dentro de cards e filtros. */
export const CAMPO_COMPACTO =
  'w-full text-sm border border-gray-200 dark:border-gray-700 rounded-xl px-3 py-2.5 bg-gray-50 dark:bg-gray-800 text-gray-800 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-primary-400 focus:border-transparent transition-shadow'

export const LABEL = 'text-xs font-semibold text-gray-500 dark:text-gray-400 mb-1.5 block'
