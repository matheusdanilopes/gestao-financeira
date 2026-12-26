import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ErroSubstituicao, mensagemErroSubstituicao, substituirRegistros } from './substituirRegistros'

/** Banco falso: guarda as linhas e falha nas exclusões cujo índice foi pedido. */
function banco(falharInsert = false, falharDeletes: number[] = []) {
  let linhas = ['a', 'b']
  let deletes = 0
  const cliente = {
    from: () => ({
      insert: (novos: unknown[]) => ({
        select: async () => {
          if (falharInsert) return { data: null, error: { message: 'x' } }
          const ids = novos.map((_, i) => `novo${i}`)
          linhas = [...linhas, ...ids]
          return { data: ids.map(id => ({ id })), error: null }
        },
      }),
      delete: () => ({
        in: async (_: string, ids: string[]) => {
          if (falharDeletes.includes(deletes++)) return { error: { message: 'x' } }
          linhas = linhas.filter(l => !ids.includes(l))
          return { error: null }
        },
      }),
    }),
  }
  return { cliente: cliente as never, linhas: () => linhas }
}

const novos = [{ item: '1' }, { item: '2' }]

test('troca os registros antigos pelos novos', async () => {
  const b = banco()
  await substituirRegistros('planejamento', novos, ['a', 'b'], b.cliente)
  assert.deepEqual(b.linhas(), ['novo0', 'novo1'])
})

test('falha no insert preserva os antigos', async () => {
  const b = banco(true)
  await assert.rejects(substituirRegistros('planejamento', novos, ['a', 'b'], b.cliente), ErroSubstituicao)
  assert.deepEqual(b.linhas(), ['a', 'b'])
})

test('falha ao apagar os antigos remove os recém-inseridos', async () => {
  const b = banco(false, [0])
  await assert.rejects(
    substituirRegistros('planejamento', novos, ['a', 'b'], b.cliente),
    (e: ErroSubstituicao) => e.revertido && mensagemErroSubstituicao(e).includes('preservados'),
  )
  assert.deepEqual(b.linhas(), ['a', 'b'])
})

test('se nem a reversão funciona, avisa sobre duplicados', async () => {
  const b = banco(false, [0, 1])
  await assert.rejects(
    substituirRegistros('planejamento', novos, ['a', 'b'], b.cliente),
    (e: ErroSubstituicao) => !e.revertido && mensagemErroSubstituicao(e).includes('duplicados'),
  )
})
