import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/serverAuth'
import { CONTRATO_GIARDINI_303 } from '@/lib/imovel/contrato'

const IMOVEL = CONTRATO_GIARDINI_303.id
const PARCELAS = new Set(CONTRATO_GIARDINI_303.parcelas.map(p => p.id))
const DATA_RE = /^\d{4}-\d{2}-\d{2}$/

/** Tabela ainda não criada (migration_imovel.sql não rodou). */
function tabelaFaltando(error: { code?: string; message?: string } | null) {
  if (!error) return false
  return error.code === '42P01' || error.code === 'PGRST205' || /does not exist|schema cache/i.test(error.message ?? '')
}

export async function GET(req: NextRequest) {
  const { supabase, unauthorized } = await requireAuth(req)
  if (unauthorized) return unauthorized

  try {
    const [pag, idx, cfg] = await Promise.all([
      supabase.from('imovel_pagamentos')
        .select('parcela_id, data_pagamento, valor_pago, valor_encargos, observacao')
        .eq('imovel', IMOVEL),
      supabase.from('imovel_indices').select('indice, mes, variacao, fonte, updated_at').order('mes'),
      supabase.from('imovel_config').select('habite_se').eq('imovel', IMOVEL).maybeSingle(),
    ])

    if (tabelaFaltando(pag.error) || tabelaFaltando(idx.error) || tabelaFaltando(cfg.error)) {
      return NextResponse.json({ semTabelas: true, pagamentos: [], indices: [], config: null })
    }
    const erro = pag.error ?? idx.error ?? cfg.error
    if (erro) return NextResponse.json({ error: erro.message }, { status: 500 })

    return NextResponse.json({
      pagamentos: pag.data ?? [],
      indices: idx.data ?? [],
      config: cfg.data ?? null,
    })
  } catch {
    return NextResponse.json({ error: 'Erro interno no servidor' }, { status: 500 })
  }
}

/** Registra (ou corrige) o pagamento de uma parcela. */
export async function POST(req: NextRequest) {
  const { supabase, unauthorized } = await requireAuth(req)
  if (unauthorized) return unauthorized

  try {
    const body = await req.json()
    const parcelaId = String(body?.parcelaId ?? '')
    const dataPagamento = String(body?.dataPagamento ?? '')
    const valorPago = Number(body?.valorPago)
    const valorEncargos = Number(body?.valorEncargos ?? 0)
    const observacao = typeof body?.observacao === 'string' ? body.observacao.trim().slice(0, 500) || null : null

    if (!PARCELAS.has(parcelaId)) return NextResponse.json({ error: 'Parcela inválida' }, { status: 400 })
    if (!DATA_RE.test(dataPagamento)) return NextResponse.json({ error: 'Data inválida' }, { status: 400 })
    if (!(valorPago > 0)) return NextResponse.json({ error: 'Informe o valor pago' }, { status: 400 })
    if (!(valorEncargos >= 0) || valorEncargos >= valorPago) {
      return NextResponse.json({ error: 'Encargos inválidos' }, { status: 400 })
    }

    const { error } = await supabase.from('imovel_pagamentos').upsert({
      imovel: IMOVEL,
      parcela_id: parcelaId,
      data_pagamento: dataPagamento,
      valor_pago: valorPago,
      valor_encargos: valorEncargos,
      observacao,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'imovel,parcela_id' })

    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ ok: true })
  } catch {
    return NextResponse.json({ error: 'Erro interno no servidor' }, { status: 500 })
  }
}

/** Desfaz o pagamento de uma parcela: DELETE /api/imovel?parcela=M01 */
export async function DELETE(req: NextRequest) {
  const { supabase, unauthorized } = await requireAuth(req)
  if (unauthorized) return unauthorized

  const parcelaId = req.nextUrl.searchParams.get('parcela') ?? ''
  if (!PARCELAS.has(parcelaId)) return NextResponse.json({ error: 'Parcela inválida' }, { status: 400 })

  const { error } = await supabase.from('imovel_pagamentos').delete().eq('imovel', IMOVEL).eq('parcela_id', parcelaId)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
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
