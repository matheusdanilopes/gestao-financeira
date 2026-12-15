import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/serverAuth'
import { configDaLinha } from '@/lib/financiamento/dados'
import { vencimentoDoNumero } from '@/lib/financiamento/calculo'
import { ID_FINANCIAMENTO, buscarConfigLinha, tabelaFaltando } from '@/lib/financiamento/servidor'

/**
 * Edita o FGTS usado numa parcela (não é amortização extra: só reduz o valor
 * a pagar). Body: { parcela, valorFgts, observacao? }.
 */
export async function PATCH(req: NextRequest) {
  const { supabase, unauthorized } = await requireAuth(req)
  if (unauthorized) return unauthorized

  try {
    const body = await req.json()
    const parcela = Number(body?.parcela)
    const valor = Math.round(Number(body?.valorFgts) * 100) / 100
    if (!Number.isInteger(parcela) || parcela < 1 || parcela > 600) return NextResponse.json({ error: 'Parcela inválida' }, { status: 400 })
    if (!Number.isFinite(valor) || valor < 0 || valor > 1e6) return NextResponse.json({ error: 'Valor de FGTS inválido' }, { status: 400 })

    const config = configDaLinha(await buscarConfigLinha(supabase))
    const update: Record<string, unknown> = {
      financiamento_id: ID_FINANCIAMENTO,
      parcela_num: parcela,
      mes: `${vencimentoDoNumero(config, parcela).slice(0, 7)}-01`,
      valor_fgts: valor,
    }
    if (body?.observacao !== undefined) update.observacao = body.observacao ? String(body.observacao).trim().slice(0, 300) : null

    const { error } = await supabase.from('financiamento_fgts_parcelas')
      .upsert(update, { onConflict: 'financiamento_id,parcela_num' })
    if (error) return NextResponse.json({ error: error.message }, { status: tabelaFaltando(error) ? 409 : 500 })
    return NextResponse.json({ ok: true })
  } catch {
    return NextResponse.json({ error: 'Erro interno no servidor' }, { status: 500 })
  }
}
