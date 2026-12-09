import { NextRequest, NextResponse } from 'next/server'
import webpush from 'web-push'
import type { SupabaseClient } from '@supabase/supabase-js'
import { requireCronSecret } from '@/lib/serverAuth'
import { criarSupabaseServer } from '@/lib/supabaseServer'
import { criarSupabaseAdmin } from '@/lib/supabaseAdmin'
import { notificarTelegram } from '@/lib/telegram/notificacoes'
import { buscarComparativoCdiIncc } from '@/lib/indicadores/cdiInccServer'
import { textoAlerta } from '@/lib/indicadores/cdiIncc'
import { getNotificacaoMeta } from '@/lib/notificationTypes'

export const dynamic = 'force-dynamic'

const ACAO = 'incc_acima_cdi'

const VAPID_PUBLIC  = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? ''
const VAPID_PRIVATE = process.env.VAPID_PRIVATE_KEY ?? ''
const VAPID_EMAIL   = process.env.VAPID_EMAIL ?? 'mailto:admin@gestaofinanceira.app'

/**
 * GET|POST /api/notificacoes/cdi-incc
 *
 * Cron diário (vercel.json). Compara o INCC-M com o CDI do último mês em que
 * os dois foram divulgados; se o INCC-M passou o CDI, avisa no sino, por push
 * e pelo Telegram — uma única vez por mês de referência (o sino guarda o mês
 * em metadata.mes e serve de controle).
 */
async function executar(req: NextRequest) {
  const cronUnauthorized = requireCronSecret(req)
  if (cronUnauthorized) return cronUnauthorized

  let comparativo
  try {
    comparativo = await buscarComparativoCdiIncc()
  } catch (err) {
    const motivo = err instanceof Error ? err.message : 'falha'
    console.error('[cdi-incc] Banco Central:', motivo)
    return NextResponse.json({ ok: false, error: motivo }, { status: 502 })
  }

  const { ultimo, inccAcima } = comparativo
  if (!ultimo || !inccAcima) {
    return NextResponse.json({ ok: true, alerta: false, mes: ultimo?.mes ?? null })
  }

  // O cron não tem sessão: sem a service role, a RLS esconde as notificações.
  const supabase: SupabaseClient = criarSupabaseAdmin() ?? criarSupabaseServer(req)

  const { data: jaAvisado, error: erroConsulta } = await supabase
    .from('notificacoes')
    .select('id')
    .eq('acao', ACAO)
    .eq('metadata->>mes', ultimo.mes)
    .limit(1)
  if (erroConsulta) {
    console.error('[cdi-incc] consulta notificações:', erroConsulta.message)
    return NextResponse.json({ ok: false, error: erroConsulta.message }, { status: 500 })
  }
  if (jaAvisado?.length) {
    return NextResponse.json({ ok: true, alerta: true, mes: ultimo.mes, jaAvisado: true })
  }

  const { titulo, corpo, resumo } = textoAlerta(ultimo)
  const meta = getNotificacaoMeta(ACAO)

  const { error: erroInsert } = await supabase.from('notificacoes').insert({
    de_usuario: 'sistema',
    nome_usuario: 'Sistema',
    acao: ACAO,
    descricao: `${resumo} — acima do CDI no mês`,
    metadata: { mes: ultimo.mes, cdi: ultimo.cdi, incc: ultimo.incc },
  })
  if (erroInsert) {
    // Sem a linha no sino não há como evitar repetir amanhã: não envia nada.
    console.error('[cdi-incc] gravar notificação:', erroInsert.message)
    return NextResponse.json({ ok: false, error: erroInsert.message }, { status: 500 })
  }

  const [push, telegram] = await Promise.all([
    enviarPush(supabase, { title: titulo, body: corpo, url: meta.rota, tag: meta.pushTag, requireInteraction: meta.exigeInteracao }),
    notificarTelegram('indices', () => ({ titulo, corpo, caminho: meta.rota })),
  ])

  return NextResponse.json({ ok: true, alerta: true, mes: ultimo.mes, push, telegram })
}

export const GET = executar
export const POST = executar

interface PayloadPush {
  title: string
  body: string
  url: string
  tag: string
  requireInteraction: boolean
}

async function enviarPush(supabase: SupabaseClient, payload: PayloadPush): Promise<number> {
  if (!VAPID_PUBLIC || !VAPID_PRIVATE) return 0
  webpush.setVapidDetails(VAPID_EMAIL, VAPID_PUBLIC, VAPID_PRIVATE)

  const { data: subs } = await supabase.from('push_subscriptions').select('usuario, subscription')
  if (!subs?.length) return 0

  const resultados = await Promise.allSettled(
    subs.map(sub => webpush.sendNotification(sub.subscription, JSON.stringify(payload), { urgency: 'normal', TTL: 86400 }))
  )

  let enviados = 0
  const expiradas = new Set<string>()
  resultados.forEach((r, i) => {
    if (r.status === 'fulfilled') {
      enviados++
      return
    }
    const status = (r.reason as { statusCode?: number })?.statusCode
    if (status === 410 || status === 404) expiradas.add(subs[i].usuario)
  })
  if (expiradas.size > 0) {
    await supabase.from('push_subscriptions').delete().in('usuario', Array.from(expiradas))
  }
  return enviados
}
