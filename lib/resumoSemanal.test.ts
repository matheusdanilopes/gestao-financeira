import test from 'node:test'
import assert from 'node:assert/strict'
import { createClient } from '@supabase/supabase-js'
import { buscarSemanas } from './resumoSemanal'
import { criarPostgrestFalso } from './testes/postgrestFalso'

const HOJE = new Date(2026, 11, 21) // segunda-feira
const compra = (valor: number, data: string, status = 'PENDENTE') =>
  ({ valor, data, status, responsavel: 'Matheus', categoria: 'Lazer' })

test('separa as compras da semana e da anterior pela coluna data, sem estornos', async () => {
  const { cliente } = criarPostgrestFalso({
    transacoes_nubank: [
      compra(1, '2026-12-21'), // hoje: fica para o próximo resumo
      compra(2, '2026-12-20'),
      compra(3, '2026-12-14'),
      compra(4, '2026-12-13'),
      compra(5, '2026-12-07'),
      compra(6, '2026-12-06'),
      compra(7, '2026-12-18', 'ESTORNO'),
      compra(8, '2026-12-18', 'ESTORNADO'),
    ],
  })
  const { atual, anterior } = await buscarSemanas(cliente, HOJE)
  assert.deepEqual(atual.map(t => t.valor), [2, 3])
  assert.deepEqual(anterior.map(t => t.valor), [4, 5])
  assert.deepEqual(atual[0], { valor: 2, responsavel: 'Matheus', categoria: 'Lazer' })
})

test('erro na consulta não vira "semana sem compras"', async () => {
  const cliente = createClient('http://banco.teste', 'chave', {
    global: { fetch: async () => new Response(JSON.stringify({ message: 'falhou' }), { status: 400 }) },
    auth: { persistSession: false },
  })
  await assert.rejects(buscarSemanas(cliente, HOJE), /falhou/)
})
