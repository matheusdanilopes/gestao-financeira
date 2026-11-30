import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/serverAuth'
import { CONTRATO_GIARDINI_303 } from '@/lib/imovel/contrato'
import {
  FILTRO_DESPESA_GIARDINI, mesReferenciaPara, nomeDespesaPara, normalizarDespesa, vincularDespesas,
} from '@/lib/imovel/despesas'

const IMOVEL = CONTRATO_GIARDINI_303.id
const DATA_RE = /^\d{4}-\d{2}-\d{2}$/

type Supa = NonNullable<Awaited<ReturnType<typeof requireAuth>>['supabase']>

/** Tabela ainda não criada (migration_imovel.sql não rodou). */
function tabelaFaltando(error: { code?: string; message?: string } | null) {
  if (!error) return false
  return error.code === '42P01' || error.code === 'PGRST205' || /does not exist|schema cache/i.test(error.message ?? '')
}

async function buscarDespesas(supabase: Supa) {
  const { data, error } = await supabase
    .from('planejamento')
    .select('id, item, mes_referencia, categoria, responsavel, valor_previsto, valor_real, pago, data_pagamento, data_vencimento')
    .ilike('item', FILTRO_DESPESA_GIARDINI)
    .not('item', 'ilike', '[RECEITA]%')
    .order('mes_referencia')
  if (error) throw new Error(error.message)
  return (data ?? []).map(r => normalizarDespesa(r as Record<string, unknown>))
}

export async function GET(req: NextRequest) {
  const { supabase, unauthorized } = await requireAuth(req)
  if (unauthorized) return unauthorized

  try {
    const [despesas, idx, cfg] = await Promise.all([
      buscarDespesas(supabase),
      supabase.from('imovel_indices').select('indice, mes, variacao, fonte, updated_at').order('mes'),
      supabase.from('imovel_config').select('habite_se').eq('imovel', IMOVEL).maybeSingle(),
    ])

    if (tabelaFaltando(idx.error) || tabelaFaltando(cfg.error)) {
      return NextResponse.json({ semTabelas: true, despesas, indices: [], config: null })
    }
    const erro = idx.error ?? cfg.error
    if (erro) return NextResponse.json({ error: erro.message }, { status: 500 })

    return NextResponse.json({ despesas, indices: idx.data ?? [], config: cfg.data ?? null })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Erro interno no servidor' }, { status: 500 })
  }
}

/**
 * Paga uma parcela pela despesa Giardini ligada a ela (mesmo efeito de pagar em
 * Finanças → Despesas). Sem despesa ligada (entrada, balões), cria uma já paga.
 */
export async function POST(req: NextRequest) {
  const { supabase, unauthorized } = await requireAuth(req)
  if (unauthorized) return unauthorized

  try {
    const body = await req.json()
    const parcela = CONTRATO_GIARDINI_303.parcelas.find(p => p.id === String(body?.parcelaId ?? ''))
    const dataPagamento = String(body?.dataPagamento ?? '')
    const valorPago = Number(body?.valorPago)
    const valorPrevisto = Number(body?.valorPrevisto)

    if (!parcela) return NextResponse.json({ error: 'Parcela inválida' }, { status: 400 })
    if (!DATA_RE.test(dataPagamento)) return NextResponse.json({ error: 'Data inválida' }, { status: 400 })
    if (!(valorPago > 0)) return NextResponse.json({ error: 'Informe o valor pago' }, { status: 400 })

    const despesas = await buscarDespesas(supabase)
    const despesa = vincularDespesas(CONTRATO_GIARDINI_303.parcelas, despesas).get(parcela.id)

    if (despesa) {
      const { error } = await supabase.from('planejamento')
        .update({ pago: true, valor_real: valorPago, data_pagamento: dataPagamento })
        .eq('id', despesa.id)
      if (error) return NextResponse.json({ error: error.message }, { status: 500 })
      return NextResponse.json({ ok: true, despesaId: despesa.id, item: despesa.item, criada: false })
    }

    // Mesmo responsável/categoria das despesas Giardini já cadastradas.
    const modelo = despesas.at(-1)
    const novo = {
      mes_referencia: mesReferenciaPara(parcela.vencimento),
      item: nomeDespesaPara(parcela),
      responsavel: modelo?.responsavel || 'Matheus',
      categoria: modelo?.categoria || 'Moradia',
      valor_previsto: valorPrevisto > 0 ? valorPrevisto : valorPago,
      valor_real: valorPago,
      pago: true,
      data_vencimento: parcela.vencimento,
      data_pagamento: dataPagamento,
    }
    const { data, error } = await supabase.from('planejamento').insert([novo]).select('id').single()
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ ok: true, despesaId: data?.id ?? null, item: novo.item, criada: true })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Erro interno no servidor' }, { status: 500 })
  }
}

/** Desfaz o pagamento: a despesa ligada volta a ficar em aberto. DELETE /api/imovel?parcela=M01 */
export async function DELETE(req: NextRequest) {
  const { supabase, unauthorized } = await requireAuth(req)
  if (unauthorized) return unauthorized

  try {
    const parcelaId = req.nextUrl.searchParams.get('parcela') ?? ''
    if (!CONTRATO_GIARDINI_303.parcelas.some(p => p.id === parcelaId)) {
      return NextResponse.json({ error: 'Parcela inválida' }, { status: 400 })
    }
    const despesas = await buscarDespesas(supabase)
    const despesa = vincularDespesas(CONTRATO_GIARDINI_303.parcelas, despesas).get(parcelaId)
    if (!despesa) return NextResponse.json({ error: 'Nenhuma despesa Giardini ligada a esta parcela' }, { status: 404 })

    const { error } = await supabase.from('planejamento')
      .update({ pago: false, valor_real: null, data_pagamento: null })
      .eq('id', despesa.id)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ ok: true, item: despesa.item })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Erro interno no servidor' }, { status: 500 })
  }
}

/** Data do Habite-se (null limpa). */
export async function PATCH(req: NextRequest) {
  const { supabase, unauthorized } = await requireAuth(req)
  if (unauthorized) return unauthorized

  try {
    const body = await req.json()
    const habiteSe = body?.habiteSe ? String(body.habiteSe) : null
    if (habiteSe && !DATA_RE.test(habiteSe)) return NextResponse.json({ error: 'Data inválida' }, { status: 400 })

    const { error } = await supabase.from('imovel_config').upsert({
      imovel: IMOVEL,
      habite_se: habiteSe,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'imovel' })

    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ ok: true })
  } catch {
    return NextResponse.json({ error: 'Erro interno no servidor' }, { status: 500 })
  }
}
