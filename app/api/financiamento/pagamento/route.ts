import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/serverAuth'
import { vencimentoDoNumero } from '@/lib/financiamento/calculo'
import { configDaLinha } from '@/lib/financiamento/dados'
import { NOME_DESPESA_MONTICELLO, mesReferenciaPara, vincularDespesas } from '@/lib/financiamento/despesas'
import { DATA_RE, buscarConfigLinha, buscarDespesasMonticello } from '@/lib/financiamento/servidor'

/**
 * Paga uma prestação pela despesa "Prestação Monticello" ligada a ela (mesmo
 * efeito de pagar em Finanças → Despesas). Sem despesa ligada, cria uma já paga.
 */
export async function POST(req: NextRequest) {
  const { supabase, unauthorized } = await requireAuth(req)
  if (unauthorized) return unauthorized

  try {
    const body = await req.json()
    const numero = Number(body?.numero)
    const dataPagamento = String(body?.dataPagamento ?? '')
    const valorPago = Math.round(Number(body?.valorPago) * 100) / 100
    const valorPrevisto = Math.round(Number(body?.valorPrevisto) * 100) / 100

    if (!Number.isInteger(numero) || numero < 1 || numero > 600) return NextResponse.json({ error: 'Prestação inválida' }, { status: 400 })
    if (!DATA_RE.test(dataPagamento)) return NextResponse.json({ error: 'Data inválida' }, { status: 400 })
    if (!(valorPago > 0)) return NextResponse.json({ error: 'Informe o valor pago' }, { status: 400 })

    const [config, despesas] = await Promise.all([
      buscarConfigLinha(supabase).then(configDaLinha),
      buscarDespesasMonticello(supabase),
    ])
    const despesa = vincularDespesas(config, despesas).get(numero)

    if (despesa) {
      const { error } = await supabase.from('planejamento')
        .update({ pago: true, valor_real: valorPago, data_pagamento: dataPagamento })
        .eq('id', despesa.id)
      if (error) return NextResponse.json({ error: error.message }, { status: 500 })
      return NextResponse.json({ ok: true, despesaId: despesa.id, item: despesa.item, criada: false })
    }

    const vencimento = vencimentoDoNumero(config, numero)
    const modelo = despesas.at(-1)
    const novo = {
      mes_referencia: mesReferenciaPara(vencimento),
      item: NOME_DESPESA_MONTICELLO,
      responsavel: modelo?.responsavel || 'Matheus',
      categoria: modelo?.categoria || 'Moradia',
      valor_previsto: valorPrevisto > 0 ? valorPrevisto : valorPago,
      valor_real: valorPago,
      pago: true,
      data_vencimento: vencimento,
      data_pagamento: dataPagamento,
    }
    const { data, error } = await supabase.from('planejamento').insert([novo]).select('id').single()
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ ok: true, despesaId: data?.id ?? null, item: novo.item, criada: true })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Erro interno no servidor' }, { status: 500 })
  }
}

/** Desfaz o pagamento: a despesa ligada volta a ficar em aberto. DELETE ?numero=28 */
export async function DELETE(req: NextRequest) {
  const { supabase, unauthorized } = await requireAuth(req)
  if (unauthorized) return unauthorized

  try {
    const numero = Number(req.nextUrl.searchParams.get('numero'))
    if (!Number.isInteger(numero) || numero < 1) return NextResponse.json({ error: 'Prestação inválida' }, { status: 400 })
    const [config, despesas] = await Promise.all([
      buscarConfigLinha(supabase).then(configDaLinha),
      buscarDespesasMonticello(supabase),
    ])
    const despesa = vincularDespesas(config, despesas).get(numero)
    if (!despesa) return NextResponse.json({ error: 'Nenhuma despesa Monticello ligada a esta prestação' }, { status: 404 })

    const { error } = await supabase.from('planejamento')
      .update({ pago: false, valor_real: null, data_pagamento: null })
      .eq('id', despesa.id)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ ok: true, item: despesa.item })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Erro interno no servidor' }, { status: 500 })
  }
}
