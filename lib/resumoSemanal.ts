import type { SupabaseClient } from '@supabase/supabase-js'
import { format, subDays } from 'date-fns'

export interface TransacaoResumo {
  valor: number
  responsavel: string
  categoria: string
}

/**
 * Compras dos últimos 7 dias (sem contar hoje) e dos 7 anteriores, sem estornos.
 * Lança em erro de consulta: tratá-lo como "semana sem compras" faria o resumo
 * deixar de ser enviado sem ninguém perceber.
 */
export async function buscarSemanas(
  supabase: SupabaseClient,
  hoje: Date
): Promise<{ atual: TransacaoResumo[]; anterior: TransacaoResumo[] }> {
  const dia = (diasAtras: number) => format(subDays(hoje, diasAtras), 'yyyy-MM-dd')

  // No banco a coluna se chama `data`, não data_compra.
  const buscar = async (inicio: string, fim: string) => {
    const { data, error } = await supabase
      .from('transacoes_nubank')
      .select('valor, responsavel, categoria')
      .gte('data', inicio)
      .lt('data', fim)
      .not('status', 'in', '("ESTORNO","ESTORNADO")')
    if (error) throw new Error('Erro ao buscar compras do resumo semanal: ' + error.message)
    return (data ?? []) as TransacaoResumo[]
  }

  const [atual, anterior] = await Promise.all([buscar(dia(7), dia(0)), buscar(dia(14), dia(7))])
  return { atual, anterior }
}
