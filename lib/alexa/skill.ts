/**
 * Conversa da skill: recebe a requisição da Alexa (já verificada) e devolve a
 * resposta falada. Só Mercado e Wishlist — nada de dados financeiros, porque
 * qualquer pessoa perto do Echo ouve a resposta.
 *
 * Os nomes de intents e slots são os de alexa/modelo-pt-BR.json.
 */

import type { SupabaseClient } from '@supabase/supabase-js'
import {
  chaveItem, ehAfirmacao, ehEncerramento, enumerar, falarItem, limparFala, nomeDesejo, separarItens, type Destino,
} from './fala'
import { adicionarMercado, adicionarWishlist, lerMercado, lerWishlist, type ItemMercadoAlexa } from './listas'

export interface RequisicaoAlexa {
  session?: { new?: boolean; application?: { applicationId?: string } }
  context?: { System?: { application?: { applicationId?: string } } }
  request?: {
    type?: string
    timestamp?: string
    intent?: { name?: string; slots?: Record<string, { value?: string }> }
    error?: { message?: string }
  }
}

export interface RespostaAlexa {
  version: '1.0'
  response: Record<string, unknown>
}

/** Avisos a enviar depois de responder. */
export interface Avisos {
  mercado?: ItemMercadoAlexa[]
  wishlist?: { id: string; nome: string }
}

/** Mais que isso fica cansativo de ouvir. */
const MAX_FALADOS = 15
const AJUDA =
  'Você pode dizer: adicionar leite e café na lista de compras, adicionar um fone na lista de desejos, ' +
  'ou: o que tem na lista de compras. O que você quer fazer?'
const MAIS = 'Mais alguma coisa?'

const texto = (t: string) => ({ type: 'PlainText', text: t })

function encerrar(fala?: string): RespostaAlexa {
  return { version: '1.0', response: { ...(fala ? { outputSpeech: texto(fala) } : {}), shouldEndSession: true } }
}

function perguntar(fala: string, repetir: string): RespostaAlexa {
  return {
    version: '1.0',
    response: { outputSpeech: texto(fala), reprompt: { outputSpeech: texto(repetir) }, shouldEndSession: false },
  }
}

const SLOT: Record<Destino, { intent: string; slot: string; pergunta: string }> = {
  mercado: { intent: 'AdicionarMercadoIntent', slot: 'itens', pergunta: 'O que você quer colocar na lista de compras?' },
  wishlist: { intent: 'AdicionarWishlistIntent', slot: 'desejo', pergunta: 'O que você quer colocar na lista de desejos?' },
}

/** Pergunta deixando o microfone aberto para a resposta solta ("feijão"), sem precisar dizer "adicionar". */
function pedirItem(destino: Destino, fala: string, repetir = fala): RespostaAlexa {
  const { intent, slot } = SLOT[destino]
  const r = perguntar(fala, repetir)
  r.response.directives = [{
    type: 'Dialog.ElicitSlot',
    slotToElicit: slot,
    updatedIntent: {
      name: intent,
      confirmationStatus: 'NONE',
      slots: { [slot]: { name: slot, confirmationStatus: 'NONE' } },
    },
  }]
  return r
}

async function adicionar(
  supabase: SupabaseClient, bruto: string | undefined, pedido: Destino, sessaoNova: boolean, avisos: Avisos
): Promise<RespostaAlexa> {
  if (!bruto?.trim()) return pedirItem(pedido, SLOT[pedido].pergunta)
  if (ehEncerramento(bruto)) return encerrar('Combinado.')
  if (ehAfirmacao(bruto)) return pedirItem(pedido, SLOT[pedido].pergunta)

  const limpo = limparFala(bruto)
  const destino = limpo.destino ?? pedido
  if (!limpo.texto) return pedirItem(destino, SLOT[destino].pergunta)

  let fala: string
  if (destino === 'wishlist') {
    const nome = nomeDesejo(limpo.texto)
    const novo = await adicionarWishlist(supabase, nome)
    if (novo) avisos.wishlist = novo
    fala = novo ? `Coloquei ${nome} na lista de desejos.` : `${nome} já está na lista de desejos.`
  } else {
    const r = await adicionarMercado(supabase, separarItens(limpo.texto))
    const gravados = [...r.adicionados, ...r.atualizados]
    if (gravados.length) avisos.mercado = gravados
    fala = [
      r.adicionados.length && `Coloquei ${enumerar(r.adicionados.map(falarItem))} na lista de compras.`,
      r.atualizados.length && `Mudei a quantidade: ${enumerar(r.atualizados.map(falarItem))}.`,
      r.jaEstavam.length &&
        `Já ${r.jaEstavam.length > 1 ? 'estavam' : 'estava'} na lista: ${enumerar(r.jaEstavam.map(falarItem))}.`,
    ].filter(Boolean).join(' ')
  }

  // Pedido de uma frase só termina aqui; com a skill aberta, segue anotando.
  return sessaoNova ? encerrar(fala) : pedirItem(destino, `${fala} ${MAIS}`, MAIS)
}

function falarLista(nomes: string[], lista: string): string {
  if (!nomes.length) return `A ${lista} está vazia.`
  const falados = nomes.slice(0, MAX_FALADOS)
  const sobra = nomes.length - falados.length
  const total = `${nomes.length} ${nomes.length > 1 ? 'itens' : 'item'} na ${lista}`
  return sobra
    ? `Tem ${total}. Os primeiros são: ${enumerar(falados)}. Veja os outros ${sobra} no aplicativo.`
    : `Tem ${total}: ${enumerar(falados)}.`
}

async function verificar(supabase: SupabaseClient, bruto: string | undefined): Promise<string> {
  const item = nomeDesejo(limparFala(bruto ?? '').texto)
  if (!item) return 'Não entendi o item. Tente, por exemplo: tem leite na lista?'
  const palavras = chaveItem(item).split(' ')
  const bate = (i: { nome: string }) => {
    const nome = chaveItem(i.nome).split(' ')
    return palavras.every(p => nome.includes(p))
  }
  const [mercado, wishlist] = await Promise.all([lerMercado(supabase), lerWishlist(supabase)])
  const noMercado = mercado.filter(i => !i.comprado && bate(i))
  const naWishlist = wishlist.filter(bate)
  if (!noMercado.length && !naWishlist.length) return `Não, ${item} não está na lista de compras nem na de desejos.`
  return 'Sim. ' + [
    noMercado.length && `Na lista de compras: ${enumerar(noMercado.slice(0, MAX_FALADOS).map(falarItem))}.`,
    naWishlist.length && `Na lista de desejos: ${enumerar(naWishlist.slice(0, MAX_FALADOS).map(i => i.nome))}.`,
  ].filter(Boolean).join(' ')
}

export async function responder(
  supabase: SupabaseClient, corpo: RequisicaoAlexa, avisos: Avisos = {}
): Promise<RespostaAlexa> {
  const req = corpo.request
  if (req?.type === 'LaunchRequest') {
    return perguntar('Oi! Posso anotar na lista de compras ou na de desejos. O que você quer fazer?', AJUDA)
  }
  if (req?.type !== 'IntentRequest') {
    // SessionEndedRequest não aceita fala. O erro aqui é de uma resposta anterior nossa.
    if (req?.error) console.error('[alexa] sessão encerrada:', req.error.message)
    return { version: '1.0', response: {} }
  }

  const sessaoNova = corpo.session?.new === true
  const slot = (nome: string) => req.intent?.slots?.[nome]?.value
  const consulta = (fala: string) => (sessaoNova ? encerrar(fala) : perguntar(`${fala} ${MAIS}`, MAIS))

  try {
    switch (req.intent?.name) {
      case 'AdicionarMercadoIntent':
        return await adicionar(supabase, slot('itens'), 'mercado', sessaoNova, avisos)
      case 'AdicionarWishlistIntent':
        return await adicionar(supabase, slot('desejo'), 'wishlist', sessaoNova, avisos)
      case 'ListarMercadoIntent': {
        const pendentes = (await lerMercado(supabase)).filter(i => !i.comprado)
        return consulta(falarLista(pendentes.map(falarItem), 'lista de compras'))
      }
      case 'ListarWishlistIntent':
        return consulta(falarLista((await lerWishlist(supabase)).map(i => i.nome), 'lista de desejos'))
      case 'VerificarItemIntent':
        return consulta(await verificar(supabase, slot('item')))
      case 'AMAZON.YesIntent':
      case 'AMAZON.HelpIntent':
        return perguntar(AJUDA, AJUDA)
      case 'AMAZON.NoIntent':
      case 'AMAZON.StopIntent':
      case 'AMAZON.CancelIntent':
      case 'AMAZON.NavigateHomeIntent':
        return encerrar('Até logo.')
      default:
        return perguntar(`Não entendi. ${AJUDA}`, AJUDA)
    }
  } catch (err) {
    console.error('[alexa]', req.intent?.name, err instanceof Error ? err.message : err)
    return encerrar('Não consegui acessar as listas agora. Tente de novo daqui a pouco.')
  }
}
