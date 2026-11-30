import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/serverAuth'
import { MONTICELLO, type FontesMeta } from '@/lib/financiamento/contrato'
import { configDaLinha } from '@/lib/financiamento/dados'
import { ID_FINANCIAMENTO, MES_RE, buscarConfigLinha, buscarDespesasMonticello, tabelaFaltando } from '@/lib/financiamento/servidor'

/** Tudo que a tela do Monticello usa: parâmetros, extrato, aportes, cenários e despesas. */
export async function GET(req: NextRequest) {
  const { supabase, unauthorized } = await requireAuth(req)
  if (unauthorized) return unauthorized

  try {
    const [despesas, cfg, prest, extras, cenarios, tr] = await Promise.all([
      buscarDespesasMonticello(supabase),
      supabase.from('financiamento').select('*').eq('id', ID_FINANCIAMENTO).maybeSingle(),
      supabase.from('financiamento_prestacao').select('*').eq('financiamento_id', ID_FINANCIAMENTO).order('numero'),
      supabase.from('financiamento_amortizacao_extra').select('*').eq('financiamento_id', ID_FINANCIAMENTO).order('data'),
      supabase.from('financiamento_cenario').select('*').eq('financiamento_id', ID_FINANCIAMENTO).order('created_at'),
      supabase.from('financiamento_tr').select('mes, tr, fonte, updated_at').order('mes'),
    ])
    // TR é opcional: sem a tabela (migration_financiamento_tr.sql), a projeção usa a TR padrão.
    const trLinhas = tr.error ? [] : (tr.data ?? [])

    if ([cfg, prest, extras, cenarios].some(r => tabelaFaltando(r.error))) {
      return NextResponse.json({ semTabelas: true, config: null, prestacoes: [], extras: [], cenarios: [], tr: [], despesas })
    }
    const erro = cfg.error ?? prest.error ?? extras.error ?? cenarios.error
    if (erro) return NextResponse.json({ error: erro.message }, { status: 500 })

    return NextResponse.json({
      config: cfg.data ?? null,
      prestacoes: prest.data ?? [],
      extras: extras.data ?? [],
      cenarios: cenarios.data ?? [],
      tr: trLinhas,
      trSemTabela: tabelaFaltando(tr.error),
      despesas,
    })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Erro interno no servidor' }, { status: 500 })
  }
}

const faixa = (v: unknown, min: number, max: number) => {
  const n = Number(v)
  return Number.isFinite(n) && n >= min && n <= max ? n : undefined
}
const mesOuNull = (v: unknown) => (typeof v === 'string' && MES_RE.test(v) ? v : null)

/** Parâmetros editáveis: TR padrão, seguro, taxa, meta de quitação e fontes. */
export async function PATCH(req: NextRequest) {
  const { supabase, unauthorized } = await requireAuth(req)
  if (unauthorized) return unauthorized

  try {
    const body = await req.json()
    const atual = configDaLinha(await buscarConfigLinha(supabase))
    const update: Record<string, unknown> = { updated_at: new Date().toISOString() }

    if (body?.trPadraoMensal !== undefined) {
      const v = faixa(body.trPadraoMensal, 0, 0.05)
      if (v === undefined) return NextResponse.json({ error: 'TR inválida' }, { status: 400 })
      update.tr_padrao_mensal = v
    }
    if (body?.trAutomatica !== undefined) update.tr_automatica = Boolean(body.trAutomatica)
    if (body?.seguro !== undefined) {
      const v = faixa(body.seguro, 0, 10000)
      if (v === undefined) return NextResponse.json({ error: 'Seguro inválido' }, { status: 400 })
      update.seguro = v
    }
    if (body?.taxaAdministracao !== undefined) {
      const v = faixa(body.taxaAdministracao, 0, 10000)
      if (v === undefined) return NextResponse.json({ error: 'Taxa inválida' }, { status: 400 })
      update.taxa_administracao = v
    }
    if (body?.metaQuitacao !== undefined) {
      const m = mesOuNull(body.metaQuitacao)
      if (body.metaQuitacao && !m) return NextResponse.json({ error: 'Meta inválida' }, { status: 400 })
      update.meta_quitacao = m ? `${m}-01` : null
    }
    if (body?.fontes && typeof body.fontes === 'object') {
      const f = body.fontes as Partial<Record<keyof FontesMeta, unknown>>
      const fontes: FontesMeta = { ...atual.fontes }
      const din = (k: 'fgtsSaldo' | 'fgtsEsposaSaldo' | 'reservaSaldo' | 'reservaAporteMensal') => {
        if (f[k] !== undefined) fontes[k] = faixa(f[k], 0, 1e8) ?? fontes[k]
      }
      din('fgtsSaldo'); din('fgtsEsposaSaldo'); din('reservaSaldo'); din('reservaAporteMensal')
      if (f.fgtsUltimoUso !== undefined) fontes.fgtsUltimoUso = mesOuNull(f.fgtsUltimoUso)
      if (f.fgtsEsposaUltimoUso !== undefined) fontes.fgtsEsposaUltimoUso = mesOuNull(f.fgtsEsposaUltimoUso)
      if (f.reservaPctCdi !== undefined) fontes.reservaPctCdi = faixa(f.reservaPctCdi, 0, 5) ?? fontes.reservaPctCdi
      if (f.cdiAA !== undefined) fontes.cdiAA = faixa(f.cdiAA, 0, 1) ?? fontes.cdiAA
      if (f.fgtsJurosAA !== undefined) fontes.fgtsJurosAA = faixa(f.fgtsJurosAA, 0, 1) ?? fontes.fgtsJurosAA
      update.fontes = fontes
    }

    // Garante a linha (se a carga da migração não rodou) e aplica as mudanças.
    const base = {
      id: ID_FINANCIAMENTO,
      nome: MONTICELLO.nome,
      credor: MONTICELLO.credor,
      contrato: MONTICELLO.contrato,
      valor_financiado: MONTICELLO.valorFinanciado,
      prazo_meses: MONTICELLO.prazoMeses,
      juros_nominais_aa: MONTICELLO.jurosAA,
      dia_vencimento: MONTICELLO.diaVencimento,
      tr_padrao_mensal: atual.trPadraoMensal,
      tr_automatica: atual.trAutomatica,
      seguro: atual.seguro,
      taxa_administracao: atual.taxaAdministracao,
      saldo_inicial: atual.ancora.saldoApos,
      data_saldo_inicial: atual.ancora.vencimento,
      numero_prestacao_inicial: atual.ancora.numero,
      amortizacao_juros_inicial: atual.ancora.amortizacaoJuros,
      meta_quitacao: atual.metaQuitacao ? `${atual.metaQuitacao}-01` : null,
      fontes: atual.fontes,
    }
    const { error } = await supabase.from('financiamento').upsert({ ...base, ...update }, { onConflict: 'id' })
    if (error) return NextResponse.json({ error: error.message }, { status: tabelaFaltando(error) ? 409 : 500 })
    return NextResponse.json({ ok: true })
  } catch {
    return NextResponse.json({ error: 'Erro interno no servidor' }, { status: 500 })
  }
}
