import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/serverAuth'
import { buscarSerieSgs } from '@/lib/imovel/bcb'
import { SERIE_TR } from '@/lib/financiamento/tr'
import { tabelaFaltando } from '@/lib/financiamento/servidor'

/** Desde jan/2025: cobre a média de 12 meses e as prestações a partir da 15. */
const DESDE = '2025-01-01'

/** Busca a TR mensal (SGS 7811) no Banco Central e grava em financiamento_tr. */
export async function POST(req: NextRequest) {
  const { supabase, unauthorized } = await requireAuth(req)
  if (unauthorized) return unauthorized

  let pontos
  try {
    pontos = await buscarSerieSgs(SERIE_TR, DESDE, new Date().toISOString().slice(0, 10), 'TR')
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Não foi possível consultar o Banco Central' }, { status: 502 })
  }

  const agora = new Date().toISOString()
  const linhas = pontos
    .filter(p => Number.isFinite(p.variacao) && p.variacao >= 0 && p.variacao < 5)
    .map(p => ({ mes: `${p.mes}-01`, tr: p.variacao, fonte: 'bcb', updated_at: agora }))
  if (linhas.length === 0) return NextResponse.json({ ok: true, atualizados: 0 })

  const { error } = await supabase.from('financiamento_tr').upsert(linhas, { onConflict: 'mes' })
  if (error) return NextResponse.json({ error: error.message }, { status: tabelaFaltando(error) ? 409 : 500 })
  return NextResponse.json({ ok: true, atualizados: linhas.length })
}
