import test from 'node:test'
import assert from 'node:assert/strict'
import { conciliarEstornosLote } from './conciliacao'
import { processarTransacoesJSON } from './csvparser'
import { criarPostgrestFalso } from './testes/postgrestFalso'

const GENERICO = 'Estorno de compra (iFood)'
const ESPECIFICO = 'Estorno de "Ifd*Elaine Felipe da S" (iFood)'

const estornoGravado = (extra = {}) => ({
  id: 'e1', hash_linha: 'hash-antigo', descricao: GENERICO, valor: 42.9, data: '2026-12-10', cartao: 'nubank',
  status: 'ESTORNO', is_estorno: true, conciliacao_ref: null, ...extra,
})
const extrato = (title: string, date = '2026-12-11') => processarTransacoesJSON([{ date, title, amount: -42.9 }])

test('estorno já gravado com outra descrição é reconhecido na reimportação', async () => {
  const compra = {
    id: 'c1', hash_linha: 'hash-compra', descricao: 'Ifd*Elaine Felipe da S', valor: 42.9, data: '2026-12-05',
    cartao: 'nubank', status: 'PENDENTE', is_estorno: false, conciliacao_ref: null,
  }
  const { cliente, tabelas } = criarPostgrestFalso({ transacoes_nubank: [compra, estornoGravado()] })
  const lote = extrato(ESPECIFICO)
  assert.equal(lote[0].is_estorno, true)

  const [r] = await conciliarEstornosLote(cliente, lote)
  assert.equal(r.acao, 'ignorado')
  assert.equal(r.registroConflitante?.id, 'e1')
  assert.equal(r.registroConflitante?.data_compra, '2026-12-10')
  assert.equal(tabelas.transacoes_nubank.length, 2)

  // O existente é completado: descrição específica, hash dela e a compra original.
  const [original, estorno] = tabelas.transacoes_nubank
  assert.equal(estorno.descricao, ESPECIFICO)
  assert.equal(estorno.hash_linha, lote[0].hash_linha)
  assert.equal(estorno.conciliacao_ref, 'c1')
  assert.equal(estorno.data, '2026-12-10')
  assert.equal(original.status, 'ESTORNADO')

  // Segunda reimportação casa direto pelo hash.
  assert.equal((await conciliarEstornosLote(cliente, lote))[0].acao, 'ignorado')
  assert.equal(tabelas.transacoes_nubank.length, 2)
})

test('estorno fora da janela de 3 dias continua sendo gravado como novo', async () => {
  const { cliente, tabelas } = criarPostgrestFalso({ transacoes_nubank: [estornoGravado({ data: '2026-12-01' })] })
  const [r] = await conciliarEstornosLote(cliente, extrato(ESPECIFICO))
  assert.equal(r.acao, 'registrado')
  assert.equal(tabelas.transacoes_nubank.length, 2)
  assert.equal(tabelas.transacoes_nubank[1].data, '2026-12-11')
})
