/**
 * Leitura e gravação das listas a pedido da Alexa.
 *
 * A skill não sabe quem está falando: no Mercado o item fica sem autor e na
 * Wishlist entra como "conjunto" — gravar "alexa" criaria uma pessoa a mais
 * nos filtros da Wishlist, que são montados a partir de `criado_por`.
 */

import type { SupabaseClient } from '@supabase/supabase-js'
import { detectarSetor } from '../setoresMercado'
import { registrarHistoricoServer } from '../notificacoesServer'
import { chaveItem, type ItemFalado } from './fala'

export interface ItemMercadoAlexa {
  id: string
  nome: string
  quantidade: number
  unit: string | null
  comprado: boolean
}

export interface ResultadoMercado {
  /** Novos, ou que estavam marcados como comprados e voltaram para a lista. */
  adicionados: ItemMercadoAlexa[]
  /** Já estavam na lista; só a quantidade mudou. */
  atualizados: ItemMercadoAlexa[]
  jaEstavam: ItemMercadoAlexa[]
}

export async function lerMercado(supabase: SupabaseClient): Promise<ItemMercadoAlexa[]> {
  const { data, error } = await supabase
    .from('lista_mercado_itens')
    .select('id, nome, quantidade, unit, comprado')
    .order('created_at', { ascending: true })
  if (error) throw new Error(error.message)
  return (data ?? []) as ItemMercadoAlexa[]
}

/** Não duplica: como na tela do Mercado, um nome só aparece uma vez na lista. */
export async function adicionarMercado(supabase: SupabaseClient, falados: ItemFalado[]): Promise<ResultadoMercado> {
  const unicos = [...new Map(falados.map(f => [chaveItem(f.nome), f])).values()]
  const atuais = new Map<string, ItemMercadoAlexa>()
  for (const i of await lerMercado(supabase)) {
    const chave = chaveItem(i.nome)
    // Havendo um pendente e um comprado de mesmo nome, vale o pendente.
    if (!atuais.has(chave) || !i.comprado) atuais.set(chave, i)
  }

  const r: ResultadoMercado = { adicionados: [], atualizados: [], jaEstavam: [] }
  const novos: ItemFalado[] = []
  const mudancas: { antes: ItemMercadoAlexa; depois: ItemMercadoAlexa }[] = []

  for (const f of unicos) {
    const antes = atuais.get(chaveItem(f.nome))
    if (!antes) {
      novos.push(f)
      continue
    }
    const unit = f.unit !== 'unidade' ? f.unit : antes.unit
    const quantidade = f.quantidade ?? (antes.comprado ? 1 : antes.quantidade)
    const depois = { ...antes, comprado: false, quantidade, unit }
    if (antes.comprado) r.adicionados.push(depois)
    else if (quantidade !== antes.quantidade || unit !== antes.unit) r.atualizados.push(depois)
    else {
      r.jaEstavam.push(antes)
      continue
    }
    mudancas.push({ antes, depois })
  }

  if (novos.length) {
    const { data, error } = await supabase
      .from('lista_mercado_itens')
      .insert(novos.map(f => ({
        nome: f.nome,
        quantidade: f.quantidade ?? 1,
        unit: f.unit,
        category: detectarSetor(f.nome),
        comprado: false,
      })))
      .select('id, nome, quantidade, unit, comprado')
    if (error) throw new Error(error.message)
    r.adicionados.unshift(...(data as ItemMercadoAlexa[]))
  }

  await Promise.all(mudancas.map(async ({ depois }) => {
    const { error } = await supabase
      .from('lista_mercado_itens')
      .update({
        comprado: false,
        quantidade: depois.quantidade,
        unit: depois.unit ?? 'unidade',
        updated_at: new Date().toISOString(),
      })
      .eq('id', depois.id)
    if (error) throw new Error(error.message)
  }))

  const antesDe = new Map(mudancas.map(m => [m.depois.id, m.antes]))
  await Promise.all([...r.adicionados, ...r.atualizados].map(i => {
    const antes = antesDe.get(i.id)
    return registrarHistoricoServer(supabase, {
      item_id: i.id,
      action: !antes ? 'created' : antes.comprado ? 'unchecked' : 'updated',
      user_id: null,
      criado_por: 'alexa',
      item_nome: i.nome,
      old_values: antes && { quantidade: antes.quantidade, comprado: antes.comprado },
      new_values: { quantidade: i.quantidade, comprado: false },
    })
  }))

  return r
}

export async function lerWishlist(supabase: SupabaseClient): Promise<{ id: string; nome: string }[]> {
  const { data, error } = await supabase
    .from('wishlist_items')
    .select('id, nome')
    .eq('realizado', false)
    .order('created_at', { ascending: false })
  if (error) throw new Error(error.message)
  return data ?? []
}

/** Devolve null se o desejo já estava na wishlist. */
export async function adicionarWishlist(
  supabase: SupabaseClient,
  nome: string
): Promise<{ id: string; nome: string } | null> {
  const chave = chaveItem(nome)
  if ((await lerWishlist(supabase)).some(i => chaveItem(i.nome) === chave)) return null
  const { data, error } = await supabase
    .from('wishlist_items')
    .insert({ nome, prioridade: 'media', favoritado: false, realizado: false, criado_por: 'conjunto' })
    .select('id, nome')
    .single()
  if (error) throw new Error(error.message)
  return data
}
