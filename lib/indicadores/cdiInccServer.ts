/** Busca CDI e INCC-M no Banco Central — só para código de servidor. */

import { format, startOfMonth, subMonths } from 'date-fns'
import { buscarSerieSgs } from '@/lib/imovel/bcb'
import {
  montarComparativo,
  MESES_COMPARATIVO,
  SERIE_CDI_MENSAL,
  SERIE_INCC_M,
  type ComparativoCdiIncc,
} from './cdiIncc'

export async function buscarComparativoCdiIncc(meses = MESES_COMPARATIVO): Promise<ComparativoCdiIncc> {
  // Folga de 3 meses: o CDI do mês corrente (e às vezes o INCC-M) ainda não saiu.
  const hoje = new Date()
  const de = format(startOfMonth(subMonths(hoje, meses + 3)), 'yyyy-MM-dd')
  const ate = format(hoje, 'yyyy-MM-dd')
  const [cdi, incc] = await Promise.all([
    buscarSerieSgs(SERIE_CDI_MENSAL, de, ate, 'CDI'),
    buscarSerieSgs(SERIE_INCC_M, de, ate, 'INCC-M'),
  ])
  return montarComparativo(cdi, incc, meses)
}
