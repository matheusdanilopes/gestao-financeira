/**
 * Endpoint da skill da Alexa (Mercado e Wishlist).
 *
 * Público, mas só atende requisições assinadas pela Amazon e vindas da skill
 * ALEXA_SKILL_ID — ver lib/alexa/verificacao.ts. Instalação no README.
 */

import { NextRequest, NextResponse, after } from 'next/server'
import { assinaturaValida, horarioValido } from '@/lib/alexa/verificacao'
import { responder, type Avisos, type RequisicaoAlexa } from '@/lib/alexa/skill'
import { criarSupabaseAdmin } from '@/lib/supabaseAdmin'
import { notificarListaMercadoServer, notificarWishlistServer } from '@/lib/notificacoesServer'

export const dynamic = 'force-dynamic'
export const maxDuration = 30

/** Sem saber quem falou, o aviso vai para todos, em nome da Alexa. */
const AUTOR = 'Alexa'

export async function POST(req: NextRequest) {
  const skillId = process.env.ALEXA_SKILL_ID
  const supabase = criarSupabaseAdmin()
  if (!skillId || !supabase) {
    console.error('[alexa] faltam ALEXA_SKILL_ID ou SUPABASE_SERVICE_ROLE_KEY')
    return NextResponse.json({ error: 'Alexa não configurada' }, { status: 503 })
  }

  // A assinatura é sobre os bytes recebidos: não dá para reserializar o JSON.
  const bruto = Buffer.from(await req.arrayBuffer())
  if (!(await assinaturaValida(req.headers, bruto))) {
    return NextResponse.json({ error: 'Assinatura inválida' }, { status: 400 })
  }

  let corpo: RequisicaoAlexa
  try {
    corpo = JSON.parse(bruto.toString('utf8'))
  } catch {
    return NextResponse.json({ error: 'JSON inválido' }, { status: 400 })
  }
  const app = corpo.context?.System?.application?.applicationId ?? corpo.session?.application?.applicationId
  if (app !== skillId || !horarioValido(corpo.request?.timestamp)) {
    return NextResponse.json({ error: 'Requisição recusada' }, { status: 400 })
  }

  const avisos: Avisos = {}
  const resposta = await responder(supabase, corpo, avisos)

  const { mercado, wishlist } = avisos
  if (mercado) {
    after(() => notificarListaMercadoServer(
      supabase, mercado.map(i => ({ ...i, unit: i.unit ?? 'unidade' })), AUTOR
    ))
  }
  if (wishlist) after(() => notificarWishlistServer(supabase, wishlist, AUTOR))

  return NextResponse.json(resposta)
}
