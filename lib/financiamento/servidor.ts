import type { requireAuth } from '@/lib/serverAuth'
import { MONTICELLO } from './contrato'
import { FILTRO_DESPESA_MONTICELLO, normalizarDespesa } from './despesas'

export const ID_FINANCIAMENTO = MONTICELLO.id
export const DATA_RE = /^\d{4}-\d{2}-\d{2}$/
export const MES_RE = /^\d{4}-\d{2}$/
export const UUID_RE = /^[0-9a-f-]{36}$/i

export type Supa = NonNullable<Awaited<ReturnType<typeof requireAuth>>['supabase']>

/** Tabela ainda não criada (migration_financiamento.sql não rodou). Coluna inexistente não conta. */
export function tabelaFaltando(error: { code?: string; message?: string } | null) {
  if (!error) return false
  if (error.code === '42703' || /^column .* does not exist/i.test(error.message ?? '')) return false
  return error.code === '42P01' || error.code === 'PGRST205' || /does not exist|schema cache/i.test(error.message ?? '')
}

export async function buscarDespesasMonticello(supabase: Supa) {
  const { data, error } = await supabase
    .from('planejamento')
    .select('id, item, mes_referencia, categoria, responsavel, valor_previsto, valor_real, pago, data_pagamento, data_vencimento')
    .ilike('item', FILTRO_DESPESA_MONTICELLO)
    .not('item', 'ilike', '[RECEITA]%')
    .order('mes_referencia')
  if (error) throw new Error(error.message)
  return (data ?? []).map(r => normalizarDespesa(r as Record<string, unknown>))
}

export async function buscarConfigLinha(supabase: Supa) {
  const { data, error } = await supabase.from('financiamento').select('*').eq('id', ID_FINANCIAMENTO).maybeSingle()
  if (error && !tabelaFaltando(error)) throw new Error(error.message)
  return (data as Record<string, unknown> | null) ?? null
}
