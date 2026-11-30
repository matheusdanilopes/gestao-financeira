import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/serverAuth'
import type { criarSupabaseServer } from '@/lib/supabaseServer'
import { CONTRATO_GIARDINI_303 } from '@/lib/imovel/contrato'
import { TERMO_INVESTIMENTO_BALAO, investimentoVaiParaBalao } from '@/lib/imovel/planoBalao'

const IMOVEL = CONTRATO_GIARDINI_303.id
const BALOES = new Set(CONTRATO_GIARDINI_303.parcelas.filter(p => p.tipo === 'balao').map(p => p.id))

function tabelaFaltando(error: { code?: string; message?: string } | null) {
  if (!error) return false
  return error.code === '42P01' || error.code === 'PGRST205' || /does not exist|schema cache/i.test(error.message ?? '')
}

type Supabase = ReturnType<typeof criarSupabaseServer>

/** Aportes dos investimentos com "Giardini" no nome — entram como valor planejado dos balões. */
async function aportesGiardini(supabase: Supabase) {
  const { data: invs, error } = await supabase
    .from('investimentos')
    .select('id, descricao')
    .ilike('descricao', `%${TERMO_INVESTIMENTO_BALAO}%`)
  if (error) throw new Error(error.message)
  const nomes = new Map((invs ?? []).filter(i => investimentoVaiParaBalao(i.descricao)).map(i => [i.id as string, i.descricao as string]))
  if (nomes.size === 0) return []

  const { data: aportes, error: errAportes } = await supabase
    .from('investimentos_aportes')
    .select('id, investimento_id, valor, data_aporte, observacao')
    .in('investimento_id', [...nomes.keys()])
    .order('data_aporte')
  if (errAportes) throw new Error(errAportes.message)
  return (aportes ?? []).map(a => ({
    id: a.id as string,
    investimento: nomes.get(a.investimento_id)!,
    valor: Number(a.valor),
    data: String(a.data_aporte).slice(0, 10),
    observacao: (a.observacao as string | null) ?? null,
  }))
}

/** Valores previstos para os balões (planejamento informativo) + aportes do investimento Giardini. */
export async function GET(req: NextRequest) {
  const { supabase, unauthorized } = await requireAuth(req)
  if (unauthorized) return unauthorized

  const [plano, aportes] = await Promise.all([
    supabase
      .from('imovel_balao_plano')
      .select('id, parcela_id, descricao, valor, mes, created_at')
      .eq('imovel', IMOVEL)
      .order('mes', { ascending: true, nullsFirst: false })
      .order('created_at'),
    aportesGiardini(supabase).catch(() => []),
  ])
  const { data, error } = plano
  if (tabelaFaltando(error)) return NextResponse.json({ semTabela: true, itens: [], aportes })
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ itens: data ?? [], aportes })
}

export async function POST(req: NextRequest) {
  const { supabase, unauthorized } = await requireAuth(req)
  if (unauthorized) return unauthorized

  try {
    const body = await req.json()
    const parcelaId = String(body?.parcelaId ?? '')
    const descricao = String(body?.descricao ?? '').trim().slice(0, 120)
    const valor = Math.round(Number(body?.valor) * 100) / 100
    const mes = body?.mes ? String(body.mes) : null

    if (!BALOES.has(parcelaId)) return NextResponse.json({ error: 'Balão inválido' }, { status: 400 })
    if (!descricao) return NextResponse.json({ error: 'Informe a descrição' }, { status: 400 })
    if (!(valor > 0)) return NextResponse.json({ error: 'Informe o valor' }, { status: 400 })
    if (mes && !/^\d{4}-\d{2}$/.test(mes)) return NextResponse.json({ error: 'Mês inválido' }, { status: 400 })

    const { data, error } = await supabase
      .from('imovel_balao_plano')
      .insert({ imovel: IMOVEL, parcela_id: parcelaId, descricao, valor, mes: mes ? `${mes}-01` : null })
      .select('id, parcela_id, descricao, valor, mes, created_at')
      .single()
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ ok: true, item: data })
  } catch {
    return NextResponse.json({ error: 'Erro interno no servidor' }, { status: 500 })
  }
}

/** DELETE /api/imovel/balao?id=<uuid> */
export async function DELETE(req: NextRequest) {
  const { supabase, unauthorized } = await requireAuth(req)
  if (unauthorized) return unauthorized

  const id = req.nextUrl.searchParams.get('id') ?? ''
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'Item inválido' }, { status: 400 })

  const { error } = await supabase.from('imovel_balao_plano').delete().eq('id', id).eq('imovel', IMOVEL)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}
