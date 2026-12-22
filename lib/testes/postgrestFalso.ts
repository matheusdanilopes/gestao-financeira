/**
 * PostgREST mínimo em memória, no formato de `fetch`: permite testar com o cliente
 * real do supabase-js, inclusive o índice único de hash_linha. Não toca a rede.
 */
import { createClient } from '@supabase/supabase-js'

export type Linha = Record<string, unknown>

const OPERADORES: Record<string, (a: unknown, b: string) => boolean> = {
  eq: (a, b) => String(a) === b,
  neq: (a, b) => String(a) !== b,
  gt: (a, b) => a != null && Number(a) > Number(b),
  gte: (a, b) => String(a) >= b,
  lte: (a, b) => String(a) <= b,
  in: (a, b) => b.slice(1, -1).split(',').map(v => v.replace(/^"|"$/g, '')).includes(String(a)),
  is: (a, b) => String(a ?? null) === b,
}

export function criarPostgrestFalso(tabelas: Record<string, Linha[]> = {}) {
  let seq = 0
  const responder = (status: number, corpo: unknown) =>
    new Response(JSON.stringify(corpo), { status, headers: { 'content-type': 'application/json' } })

  const fetchFalso = async (entrada: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = new URL(String(entrada))
    const tabela = url.pathname.split('/').pop()!
    const linhas = (tabelas[tabela] ??= [])
    const metodo = init?.method ?? 'GET'
    const headers = new Headers(init?.headers)

    if (metodo === 'POST') {
      const corpo = JSON.parse(String(init?.body))
      const ignorar = headers.get('prefer')?.includes('ignore-duplicates')
      const novas: Linha[] = []
      for (const l of (Array.isArray(corpo) ? corpo : [corpo]) as Linha[]) {
        if (l.hash_linha && linhas.some(x => x.hash_linha === l.hash_linha)) {
          if (ignorar) continue
          return responder(409, { code: '23505', message: 'duplicate key value violates unique constraint' })
        }
        const nova = { id: `00000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`, ...l }
        linhas.push(nova)
        novas.push(nova)
      }
      return responder(201, headers.get('accept')?.includes('pgrst.object') ? novas[0] : novas)
    }

    let sel = linhas
    for (const [coluna, filtro] of url.searchParams) {
      if (['select', 'order', 'limit', 'offset', 'or'].includes(coluna)) continue
      const nega = filtro.startsWith('not.')
      const [op, ...resto] = (nega ? filtro.slice(4) : filtro).split('.')
      const testar = OPERADORES[op]
      if (!testar) return responder(400, { message: `operador não suportado: ${op}` })
      sel = sel.filter(l => testar(l[coluna], resto.join('.')) !== nega)
    }
    if (metodo === 'PATCH') for (const l of sel) Object.assign(l, JSON.parse(String(init?.body)))
    return responder(200, headers.get('accept')?.includes('pgrst.object') ? sel[0] ?? null : sel)
  }

  const cliente = createClient('http://banco.teste', 'chave', {
    global: { fetch: fetchFalso as typeof fetch }, auth: { persistSession: false },
  })
  return { tabelas, cliente, fetchFalso }
}
