import { supabase } from './supabaseClient'

/** O que ficou no banco quando a troca falhou. */
export class ErroSubstituicao extends Error {
  constructor(readonly revertido: boolean, causa: unknown) {
    super('Falha ao substituir registros', { cause: causa })
  }
}

type Tabela = 'planejamento' | 'investimentos'

/**
 * Insere `novos` e só depois apaga `idsAntigos`. Se a exclusão falhar, remove o
 * que acabou de inserir, para o mês não ficar com tudo em dobro.
 */
export async function substituirRegistros(
  tabela: Tabela,
  novos: Record<string, unknown>[],
  idsAntigos: string[],
  cliente: Pick<typeof supabase, 'from'> = supabase,
): Promise<void> {
  let idsNovos: string[] = []
  if (novos.length > 0) {
    const { data, error } = await cliente.from(tabela).insert(novos).select('id')
    if (error) throw new ErroSubstituicao(true, error)
    idsNovos = (data ?? []).map((r: { id: string }) => r.id)
  }
  if (idsAntigos.length === 0) return

  const { error } = await cliente.from(tabela).delete().in('id', idsAntigos)
  if (!error) return

  if (idsNovos.length === 0) throw new ErroSubstituicao(novos.length === 0, error)
  const { error: erroReversao } = await cliente.from(tabela).delete().in('id', idsNovos)
  throw new ErroSubstituicao(!erroReversao, error)
}

export function mensagemErroSubstituicao(e: unknown): string {
  return e instanceof ErroSubstituicao && !e.revertido
    ? 'A importação falhou no meio: confira os itens do mês, pode haver duplicados.'
    : 'Erro ao importar. Os dados existentes foram preservados.'
}
