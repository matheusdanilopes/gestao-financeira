import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/serverAuth'
import { vencimentoDoNumero } from '@/lib/financiamento/calculo'
import { configDaLinha } from '@/lib/financiamento/dados'
import { DATA_RE, ID_FINANCIAMENTO, buscarConfigLinha } from '@/lib/financiamento/servidor'

const CAMPOS = [
  ['amortizacaoJuros', 'amortizacao_juros'],
  ['juros', 'juros'],
  ['amortizacao', 'amortizacao'],
  ['seguro', 'seguro'],
  ['taxa', 'taxa'],
  ['correcaoMonetaria', 'correcao_monetaria'],
  ['trMes', 'tr_mes'],
  ['valorDevido', 'valor_devido'],
  ['valorPago', 'valor_pago'],
  ['saldoApos', 'saldo_devedor_apos'],
] as const

/** Grava (ou corrige) os valores do extrato de uma prestação. Campos vazios ficam null. */
export async function PUT(req: NextRequest) {
  const { supabase, unauthorized } = await requireAuth(req)
  if (unauthorized) return unauthorized

  try {
    const body = await req.json()
    const numero = Number(body?.numero)
    if (!Number.isInteger(numero) || numero < 1 || numero > 600) {
      return NextResponse.json({ error: 'Prestação inválida' }, { status: 400 })
    }
    const config = configDaLinha(await buscarConfigLinha(supabase))
    const linha: Record<string, unknown> = {
      financiamento_id: ID_FINANCIAMENTO,
      numero,
      vencimento: vencimentoDoNumero(config, numero),
      origem: body?.origem === 'extrato' ? 'extrato' : 'manual',
      updated_at: new Date().toISOString(),
    }
    for (const [campo, coluna] of CAMPOS) {
      const v = body?.[campo]
      if (v === null || v === undefined || v === '') { linha[coluna] = null; continue }
      const n = Number(v)
      if (!Number.isFinite(n) || n < 0 || n > 1e8) return NextResponse.json({ error: `Valor inválido em ${campo}` }, { status: 400 })
      linha[coluna] = campo === 'trMes' ? n : Math.round(n * 100) / 100
    }
    const dataPagamento = body?.dataPagamento ? String(body.dataPagamento) : null
    if (dataPagamento && !DATA_RE.test(dataPagamento)) return NextResponse.json({ error: 'Data inválida' }, { status: 400 })
    linha.data_pagamento = dataPagamento

    const { error } = await supabase.from('financiamento_prestacao').upsert(linha, { onConflict: 'financiamento_id,numero' })
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ ok: true })
  } catch {
    return NextResponse.json({ error: 'Erro interno no servidor' }, { status: 500 })
  }
}

/** DELETE /api/financiamento/prestacao?numero=28 — apaga os valores do extrato daquela prestação. */
export async function DELETE(req: NextRequest) {
  const { supabase, unauthorized } = await requireAuth(req)
  if (unauthorized) return unauthorized

  const numero = Number(req.nextUrl.searchParams.get('numero'))
  if (!Number.isInteger(numero) || numero < 1) return NextResponse.json({ error: 'Prestação inválida' }, { status: 400 })
  const { error } = await supabase.from('financiamento_prestacao').delete()
    .eq('financiamento_id', ID_FINANCIAMENTO).eq('numero', numero)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}
