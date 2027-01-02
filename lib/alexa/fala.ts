/**
 * Do que a Alexa transcreveu para itens das listas — e de volta para fala.
 *
 * O texto livre chega num slot AMAZON.SearchQuery, sem pontuação e às vezes
 * com pedaços da frase em volta ("leite na lista de compras", "dois leites e
 * café").
 */

import { normalizarNomeItem } from '../listaMercadoDuplicados'

export type Destino = 'mercado' | 'wishlist'

export interface ItemFalado {
  nome: string
  /** null quando a pessoa não disse quantos. */
  quantidade: number | null
  unit: string
}

const LISTA_DESEJOS = '(?:lista de desejos?|lista dos desejos|wish ?list|desejos)'
const LISTA_MERCADO = '(?:lista(?: d[eoa] (?:compras?|mercado|supermercado|feira))?|mercado)'
const PREPOSICAO = '(?:n[ao]|à|ao?|em|pra|pro|para(?: [ao])?)(?: (?:minha|nossa|meu))?'

const VERBO =
  /^(?:(?:pode |quero |queria )?(?:adicion(?:ar|a|e)|acrescent(?:ar|a|e)|coloc(?:ar|a)|coloque|botar|põe|ponha|pôr|inclu(?:ir|i|a)|anot(?:ar|a|e))|quero|mais|também)\s+(?=\S)/i

/** Tira verbo, "por favor" e o nome da lista; diz para qual lista, se foi dito. */
export function limparFala(texto: string): { texto: string; destino: Destino | null } {
  let t = texto.replace(/\s+/g, ' ').trim()
  let destino: Destino | null = null

  t = t.replace(/[.!?]+$/, '').replace(/^por favor\s+|\s+por favor$/gi, '')
  t = t.replace(VERBO, '')
  for (const [alvo, lista] of [['wishlist', LISTA_DESEJOS], ['mercado', LISTA_MERCADO]] as const) {
    const sem = t
      .replace(new RegExp(`^${PREPOSICAO} ${lista}(?:\\s+|$)`, 'i'), '')
      .replace(new RegExp(`(?:^|\\s+)${PREPOSICAO} ${lista}$`, 'i'), '')
    if (sem !== t) {
      destino = alvo
      t = sem
      break
    }
  }
  return { texto: t.trim(), destino }
}

/** Resposta a "mais alguma coisa?" que encerra a conversa. */
export function ehEncerramento(texto: string): boolean {
  const t = normalizarNomeItem(texto).replace(/[.,!?]/g, '')
  return /^(?:nao|nada|so|e so|so isso|e so isso|nao so isso|pronto|chega|acabou|terminei|parar|para|sair|cancelar|nada mais|mais nada|nao nada mais|(?:nao )?obrigad[oa])(?: (?:obrigad[oa]|por enquanto|so isso|por hoje))?$/.test(t)
}

export function ehAfirmacao(texto: string): boolean {
  return /^(?:sim|quero|tem|claro|isso|ok)$/.test(normalizarNomeItem(texto))
}

function maiuscula(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1)
}

const NUMEROS: Record<string, number> = {
  um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8,
  nove: 9, dez: 10, onze: 11, doze: 12, quinze: 15, vinte: 20, trinta: 30,
}

/** Medidas que viram `unit`. Gramas e ml ficam no nome: "500" não é quantidade de itens. */
const UNIDADES: Record<string, string> = {
  quilo: 'kg', kg: 'kg', litro: 'litro', pacote: 'pacote', caixa: 'caixa', lata: 'lata',
  garrafa: 'garrafa', saco: 'saco', pote: 'pote', barra: 'barra', bandeja: 'bandeja',
  fardo: 'fardo', unidade: 'unidade',
}

function interpretarItem(trecho: string): ItemFalado | null {
  const t = trecho.trim()
  if (!t) return null

  const duzia = t.match(/^(meia|uma|\d+|duas|três) dúzias?(?: de)? (.+)$/i)
  if (duzia) {
    const n = normalizarNomeItem(duzia[1])
    const quantidade = n === 'meia' ? 6 : 12 * (NUMEROS[n] ?? Number(n))
    return { nome: maiuscula(duzia[2]), quantidade, unit: 'unidade' }
  }

  const [primeira, ...resto] = t.split(' ')
  const numero = NUMEROS[normalizarNomeItem(primeira)] ?? (/^\d{1,3}$/.test(primeira) ? Number(primeira) : null)
  if (!numero || !resto.length) return { nome: maiuscula(t), quantidade: null, unit: 'unidade' }

  const medida = normalizarNomeItem(resto[0])
  if (/^(?:gramas?|g|mls?|mililitros?|metros?)$/.test(medida)) {
    return { nome: maiuscula(t), quantidade: null, unit: 'unidade' }
  }

  const depois = resto.slice(2).join(' ')
  const unit = UNIDADES[medida.replace(/s$/, '')]
  // "2 sacos de lixo" são sacos, não lixo.
  const ehMedida = unit && resto[1]?.toLowerCase() === 'de' && depois && !/^lixo\b/i.test(depois)
  const artigo = /^uma?$/i.test(primeira)
  return {
    nome: maiuscula(ehMedida ? depois : resto.join(' ')),
    quantidade: artigo && !ehMedida ? null : numero,
    unit: ehMedida ? unit : 'unidade',
  }
}

/** "dois leites, pão e 2 quilos de arroz" → três itens. */
export function separarItens(texto: string): ItemFalado[] {
  return texto
    // "quilo e meio" não separa
    .split(/\s*,\s*(?:e\s+)?|\s+e\s+(?!mei[oa]\b)/i)
    .map(interpretarItem)
    .filter((i): i is ItemFalado => i !== null)
}

/** Nome do desejo, sem o artigo: "um fone novo" → "Fone novo". */
export function nomeDesejo(texto: string): string {
  return maiuscula(texto.replace(/^uma?\s+(?=\S)/i, '').trim())
}

/** Chave de comparação que ignora também o plural: "Leites" = "leite". */
export function chaveItem(nome: string): string {
  return normalizarNomeItem(nome).split(' ').map(p => (p.length > 3 ? p.replace(/s$/, '') : p)).join(' ')
}

/** "a, b e c" */
export function enumerar(partes: string[]): string {
  if (partes.length <= 1) return partes[0] ?? ''
  return `${partes.slice(0, -1).join(', ')} e ${partes[partes.length - 1]}`
}

export function falarItem(i: { nome: string; quantidade: number; unit?: string | null }): string {
  const nome = i.nome.charAt(0).toLowerCase() + i.nome.slice(1)
  const unidade = i.unit && i.unit !== 'unidade' ? (i.unit === 'kg' ? 'quilo' : i.unit) : null
  if (unidade) return `${i.quantidade} ${unidade}${i.quantidade > 1 ? 's' : ''} de ${nome}`
  return i.quantidade > 1 ? `${i.quantidade} ${nome}` : nome
}
