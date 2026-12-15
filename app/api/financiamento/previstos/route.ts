import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/serverAuth'
import { FILTRO_DESPESA_MONTICELLO } from '@/lib/financiamento/despesas'

/**
 * Atualiza o valor previsto das despesas Monticello ainda em aberto com a
 * prestação a pagar (projetada ou devida, menos o FGTS da parcela). Só mexe
 * em despesas Monticello não pagas.
 */
export async function PUT(req: NextRequest) {
  const { supabase, unauthorized } = await requireAuth(req)
  if (unauthorized) return unauthorized

  try {
    const body = await req.json()
    const itens: { id: string; valor: number }[] = Array.isArray(body?.itens)
      ? body.itens
        .map((i: { id?: unknown; valor?: unknown }) => ({ id: String(i?.id ?? ''), valor: Math.round(Number(i?.valor) * 100) / 100 }))
        .filter((i: { id: string; valor: number }) => i.id && Number.isFinite(i.valor) && i.valor >= 0)
      : []
    if (itens.length === 0) return NextResponse.json({ ok: true, atualizados: 0 })

    const { data: abertas, error } = await supabase
      .from('planejamento')
      .select('id')
      .in('id', itens.map(i => i.id))
      .ilike('item', FILTRO_DESPESA_MONTICELLO)
      .eq('pago', false)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })

    const permitidas = new Set((abertas ?? []).map(r => String(r.id)))
    const alvo = itens.filter(i => permitidas.has(i.id))
    const resultados = await Promise.all(alvo.map(i =>
      supabase.from('planejamento').update({ valor_previsto: i.valor }).eq('id', i.id).eq('pago', false),
    ))
    const falha = resultados.find(r => r.error)
    if (falha?.error) return NextResponse.json({ error: falha.error.message }, { status: 500 })

    return NextResponse.json({ ok: true, atualizados: alvo.length })
  } catch {
    return NextResponse.json({ error: 'Erro interno no servidor' }, { status: 500 })
  }
}
