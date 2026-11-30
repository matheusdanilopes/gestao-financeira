import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/serverAuth'
import { buscarSerieBcb } from '@/lib/imovel/bcb'
import type { NomeIndice } from '@/lib/imovel/correcao'

const INDICES: NomeIndice[] = ['INCC-M', 'IGP-M']
/** Desde jan/2025: cobre a base do contrato (jun/2026) e os 12 meses dos cenários. */
const DESDE = '2025-01-01'

/** Busca INCC-M e IGP-M no Banco Central e grava em imovel_indices. */
export async function POST(req: NextRequest) {
  const { supabase, unauthorized } = await requireAuth(req)
  if (unauthorized) return unauthorized

  const hoje = new Date().toISOString().slice(0, 10)
  const resultados = await Promise.allSettled(INDICES.map(i => buscarSerieBcb(i, DESDE, hoje)))

  const linhas: { indice: NomeIndice; mes: string; variacao: number; fonte: 'bcb'; updated_at: string }[] = []
  const falhas: string[] = []
  const agora = new Date().toISOString()
  resultados.forEach((r, i) => {
    if (r.status === 'rejected') {
      falhas.push(`${INDICES[i]}: ${r.reason instanceof Error ? r.reason.message : 'falha'}`)
      return
    }
    for (const p of r.value) {
      linhas.push({ indice: INDICES[i], mes: `${p.mes}-01`, variacao: p.variacao, fonte: 'bcb', updated_at: agora })
    }
  })

  if (linhas.length > 0) {
    const { error } = await supabase.from('imovel_indices').upsert(linhas, { onConflict: 'indice,mes' })
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  }

  if (linhas.length === 0 && falhas.length > 0) {
    return NextResponse.json({ error: 'Não foi possível consultar o Banco Central', falhas }, { status: 502 })
  }
  return NextResponse.json({ ok: true, atualizados: linhas.length, falhas })
}

/** Lançamento manual de um índice (quando o Banco Central estiver fora). */
export async function PUT(req: NextRequest) {
  const { supabase, unauthorized } = await requireAuth(req)
  if (unauthorized) return unauthorized

  try {
    const body = await req.json()
    const indice = String(body?.indice ?? '') as NomeIndice
    const mes = String(body?.mes ?? '')
    const variacao = Number(body?.variacao)

    if (!INDICES.includes(indice)) return NextResponse.json({ error: 'Índice inválido' }, { status: 400 })
    if (!/^\d{4}-\d{2}$/.test(mes)) return NextResponse.json({ error: 'Mês inválido' }, { status: 400 })
    if (!Number.isFinite(variacao) || Math.abs(variacao) > 50) {
      return NextResponse.json({ error: 'Variação inválida' }, { status: 400 })
    }

    const { error } = await supabase.from('imovel_indices').upsert({
      indice, mes: `${mes}-01`, variacao, fonte: 'manual', updated_at: new Date().toISOString(),
    }, { onConflict: 'indice,mes' })

    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ ok: true })
  } catch {
    return NextResponse.json({ error: 'Erro interno no servidor' }, { status: 500 })
  }
}
