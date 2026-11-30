import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/serverAuth'
import { aportesValidos } from '@/lib/financiamento/dados'
import { ID_FINANCIAMENTO, UUID_RE } from '@/lib/financiamento/servidor'

/** Salva um cenário do simulador: nome + aportes. Com `id`, atualiza o existente. */
export async function POST(req: NextRequest) {
  const { supabase, unauthorized } = await requireAuth(req)
  if (unauthorized) return unauthorized

  try {
    const body = await req.json()
    const nome = String(body?.nome ?? '').trim().slice(0, 80)
    const aportes = aportesValidos(body?.aportes)
    const id = body?.id ? String(body.id) : null
    if (!nome) return NextResponse.json({ error: 'Dê um nome ao cenário' }, { status: 400 })
    if (aportes.length === 0) return NextResponse.json({ error: 'Inclua ao menos um aporte' }, { status: 400 })
    if (id && !UUID_RE.test(id)) return NextResponse.json({ error: 'Cenário inválido' }, { status: 400 })

    const linha = { financiamento_id: ID_FINANCIAMENTO, nome, parametros: { aportes } }
    const q = id
      ? supabase.from('financiamento_cenario').update(linha).eq('id', id).eq('financiamento_id', ID_FINANCIAMENTO).select('id').single()
      : supabase.from('financiamento_cenario').insert(linha).select('id').single()
    const { data, error } = await q
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ ok: true, id: data?.id ?? null })
  } catch {
    return NextResponse.json({ error: 'Erro interno no servidor' }, { status: 500 })
  }
}

/** DELETE /api/financiamento/cenario?id=<uuid> */
export async function DELETE(req: NextRequest) {
  const { supabase, unauthorized } = await requireAuth(req)
  if (unauthorized) return unauthorized

  const id = req.nextUrl.searchParams.get('id') ?? ''
  if (!UUID_RE.test(id)) return NextResponse.json({ error: 'Cenário inválido' }, { status: 400 })
  const { error } = await supabase.from('financiamento_cenario').delete().eq('id', id).eq('financiamento_id', ID_FINANCIAMENTO)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}
