import { createHash, timingSafeEqual } from 'crypto'
import { NextRequest, NextResponse, after } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { requireAuth } from '@/lib/serverAuth'
import { criarSupabaseAdmin } from '@/lib/supabaseAdmin'
import { criarSupabaseServer } from '@/lib/supabaseServer'
import { registrarCompra, validarCompra } from '@/lib/compraIndividual'
import { categorizarTransacoes } from '@/lib/categorizarTransacoes'
import { notificarImportacao } from '@/lib/pushImportacao'

export const maxDuration = 120
const PRAZO_CATEGORIZACAO_MS = 100_000

function chavesIguais(a: string, b: string): boolean {
  const hash = (s: string) => createHash('sha256').update(s).digest()
  return timingSafeEqual(hash(a), hash(b))
}

/**
 * Com header Authorization: exige a API key (COMPRAS_API_KEY ou, na falta dela, a
 * NUBANK_IMPORT_API_KEY, que já dá acesso à gravação de compras).
 * Sem o header: sessão do app.
 */
async function autenticar(req: NextRequest): Promise<{ supabase: SupabaseClient } | { resposta: NextResponse }> {
  const header = req.headers.get('authorization')
  if (header === null) {
    const { supabase, unauthorized } = await requireAuth(req)
    return unauthorized ? { resposta: unauthorized } : { supabase }
  }
  const apiKey = process.env.COMPRAS_API_KEY || process.env.NUBANK_IMPORT_API_KEY
  const enviada = header.match(/^Bearer\s+(.+)$/i)?.[1].trim()
  if (!apiKey || !enviada || !chavesIguais(enviada, apiKey)) {
    return { resposta: NextResponse.json({ error: 'API key inválida' }, { status: 401 }) }
  }
  // Sem sessão, a RLS só deixa gravar com a service role.
  return { supabase: criarSupabaseAdmin() ?? criarSupabaseServer(req) }
}

/** Registra uma única compra. Documentação: docs/api-compras.pdf */
export async function POST(req: NextRequest) {
  const inicio = Date.now()
  const auth = await autenticar(req)
  if ('resposta' in auth) return auth.resposta
  const { supabase } = auth

  let corpo: unknown
  try {
    corpo = await req.json()
  } catch {
    return NextResponse.json({ error: 'Corpo inválido: esperado JSON.' }, { status: 400 })
  }

  const validacao = validarCompra(corpo)
  if (!validacao.ok) {
    return NextResponse.json({ error: 'Dados inválidos', detalhes: validacao.erros }, { status: 400 })
  }

  try {
    const resultado = await registrarCompra(supabase, validacao.compra)

    if (resultado.situacao === 'categoria_invalida') {
      return NextResponse.json({
        error: 'Dados inválidos',
        detalhes: [{ campo: 'categoria', mensagem: `Categoria não cadastrada. Use uma de: ${resultado.categorias.join(', ')}.` }],
      }, { status: 400 })
    }
    if (resultado.situacao === 'ocorrencia_invalida') {
      return NextResponse.json({
        error: `Há ${resultado.existentes} compra(s) igual(is) neste dia. Registre as anteriores antes da ocorrência ${validacao.compra.ocorrencia}.`,
      }, { status: 409 })
    }

    const { situacao, compra, item } = resultado
    if (situacao === 'registrada') {
      after(() => finalizar(supabase, resultado.compra, item.hash_linha, inicio, resultado.estorno))
    }

    return NextResponse.json({
      success: true,
      situacao,
      ...(resultado.estorno ? { estorno: resultado.estorno } : {}),
      compra: {
        id: compra.id,
        descricao: compra.descricao,
        valor: Number(compra.valor),
        data: compra.data_compra,
        cartao: compra.cartao,
        responsavel: compra.responsavel,
        categoria: compra.categoria,
        fatura: compra.projeto_fatura.slice(0, 7),
        parcela_atual: compra.parcela_atual,
        total_parcelas: compra.total_parcelas,
      },
    }, { status: situacao === 'registrada' ? 201 : 200 })
  } catch (error) {
    console.error('[compras] Falha ao registrar:', error)
    return NextResponse.json({ error: 'Erro interno ao registrar a compra' }, { status: 500 })
  }
}

/** Depois da resposta: histórico, aviso (push/Telegram) e categoria automática. */
async function finalizar(
  supabase: SupabaseClient,
  compra: { descricao: string; valor: number; data_compra: string; cartao: string; categoria: string | null; projeto_fatura: string },
  hash: string,
  inicio: number,
  estorno?: { aplicado: boolean },
) {
  const registrarLog = async () => {
    const { error } = await supabase.from('activity_logs').insert({
      acao: 'inserir',
      tabela: 'transacoes_nubank',
      descricao: `${estorno ? 'Estorno' : 'Compra'} via API: ${compra.descricao}`,
      valor: compra.valor,
    })
    if (error) throw new Error(error.message)
  }
  const categorizar = async () => {
    if (estorno || compra.categoria) return
    await categorizarTransacoes(supabase, process.env.GEMINI_API_KEY, {
      hashLinhas: [hash], modo: 'novas', deadlineMs: inicio + PRAZO_CATEGORIZACAO_MS,
    })
  }
  const resultados = await Promise.allSettled([
    registrarLog(),
    notificarImportacao(supabase, 'sucesso', estorno ? 0 : 1, 0, compra.cartao, undefined, {
      purchaseDates: [compra.data_compra], projetoFaturas: [compra.projeto_fatura], importTs: inicio,
      estornosAplicados: estorno?.aplicado ? 1 : 0,
      estornosRegistrados: estorno && !estorno.aplicado ? 1 : 0,
    }),
    categorizar(),
  ])
  for (const r of resultados) if (r.status === 'rejected') console.error('[compras] Falha pós-registro:', r.reason)
}
