import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/serverAuth'
import { aportesValidos } from '@/lib/financiamento/dados'
import { ID_FINANCIAMENTO, UUID_RE } from '@/lib/financiamento/servidor'

/** Registra uma amortização extra realizada (reduzir prazo). */
export async function POST(req: NextRequest) {
  const { supabase, unauthorized } = await requireAuth(req)
  if (unauthorized) return unauthorized

  try {
    const body = await req.json()
    const [aporte] = aportesValidos([body])
    if (!aporte) return NextResponse.json({ error: 'Informe data e valor' }, { status: 400 })
    const observacao = body?.observacao ? String(body.observacao).trim().slice(0, 200) : null
    const { error } = await supabase.from('financiamento_amortizacao_extra')
      .insert({ financiamento_id: ID_FINANCIAMENTO, ...aporte, observacao })
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ ok: true })
  } catch {
    return NextResponse.json({ error: 'Erro interno no servidor' }, { status: 500 })
  }
}

/** DELETE /api/financiamento/extra?id=<uuid> */
export async function DELETE(req: NextRequest) {
  const { supabase, unauthorized } = await requireAuth(req)
  if (unauthorized) return unauthorized

  const id = req.nextUrl.searchParams.get('id') ?? ''
  if (!UUID_RE.test(id)) return NextResponse.json({ error: 'Item inválido' }, { status: 400 })
  const { error } = await supabase.from('financiamento_amortizacao_extra').delete()
    .eq('id', id).eq('financiamento_id', ID_FINANCIAMENTO)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}
