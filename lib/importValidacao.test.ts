import test from 'node:test'
import assert from 'node:assert/strict'
import { conciliarLote } from './conciliacao'
import { processarTransacoesJSON } from './csvparser'
import {
  linhaDeTransacao, patchDesfazerConciliacao, patchReaplicarConciliacao, type EstadoAnteriorConciliacao,
} from './importValidacao'
import { criarPostgrestFalso } from './testes/postgrestFalso'

test('conciliação que corrigiu a fatura pode ser desfeita e reaplicada', async () => {
  const original = {
    id: 'a', hash_linha: 'x', descricao: 'Padaria Central', valor: 12.5, valor_final: null, data: '2026-12-02',
    cartao: 'nubank', projeto_fatura: '2026-12-01', is_estorno: false, status: 'PENDENTE',
  }
  const { cliente, tabelas } = criarPostgrestFalso({ transacoes_nubank: [{ ...original }] })
  const [item] = processarTransacoesJSON([{ date: '2026-12-03', title: 'Padaria Central Ltda', amount: 12.5 }])
  item.projeto_fatura = '2027-01-01'

  const [resultado] = await conciliarLote(cliente, [item], 'csv')
  const linha = linhaDeTransacao(item, resultado)!
  assert.equal(linha.decisao, 'conciliada')
  const conciliada = { ...tabelas.transacoes_nubank[0] }
  assert.equal(conciliada.data, '2026-12-03')
  assert.equal(conciliada.projeto_fatura, '2027-01-01')

  const anterior = linha.estado_anterior as unknown as EstadoAnteriorConciliacao
  const aplicar = (patch: Record<string, unknown>) =>
    cliente.from('transacoes_nubank').update(patch).eq('id', 'a').select('id')

  assert.equal((await aplicar(patchDesfazerConciliacao(anterior))).error, null)
  assert.deepEqual(tabelas.transacoes_nubank[0], original)

  assert.equal((await aplicar(patchReaplicarConciliacao(linha.dados_linha, linha.valor, anterior))).error, null)
  assert.deepEqual(tabelas.transacoes_nubank[0], conciliada)
})

test('sem correção de fatura, data e fatura não são tocadas', () => {
  const anterior = { status: 'PENDENTE', valor: 10, valor_final: null }
  assert.deepEqual(patchDesfazerConciliacao(anterior), anterior)
  assert.deepEqual(
    patchReaplicarConciliacao({ valor: 11, data_compra: '2026-12-03', projeto_fatura: '2027-01-01' }, 11, anterior),
    { status: 'CONCILIADO', valor: 11, valor_final: 11 }
  )
})
