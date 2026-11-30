import { test } from 'node:test'
import assert from 'node:assert/strict'
import { balaoDoAporte, investimentoVaiParaBalao, itensDosAportes, type BalaoAlvo } from '@/lib/imovel/planoBalao'

const baloes: BalaoAlvo[] = [
  { id: 'B2', vencimento: '2028-04-25', dataPagamento: null, valor: 30000 },
  { id: 'B1', vencimento: '2027-04-25', dataPagamento: null, valor: 29000 },
  { id: 'B3', vencimento: '2029-04-25', dataPagamento: null, valor: 31000 },
]

test('só investimentos com Giardini no nome vão para os balões', () => {
  assert.equal(investimentoVaiParaBalao('Giardini'), true)
  assert.equal(investimentoVaiParaBalao('Balões GIARDINI 303'), true)
  assert.equal(investimentoVaiParaBalao('Amortização Apê'), false)
})

test('aporte vai para o próximo balão a vencer', () => {
  assert.equal(balaoDoAporte('2026-12-05', baloes), 'B1')
  assert.equal(balaoDoAporte('2027-04-25', baloes), 'B1')
  assert.equal(balaoDoAporte('2027-04-26', baloes), 'B2')
  assert.equal(balaoDoAporte('2029-05-01', baloes), null)
})

test('balão pago só recebe aportes até a data do pagamento', () => {
  const comPago = baloes.map(b => b.id === 'B1' ? { ...b, dataPagamento: '2027-03-10' } : b)
  assert.equal(balaoDoAporte('2027-03-10', comPago), 'B1')
  assert.equal(balaoDoAporte('2027-03-11', comPago), 'B2')
})

test('aportes viram itens planejados com mês e origem', () => {
  const itens = itensDosAportes([
    { id: 'a1', investimento: 'Giardini', valor: 1000, data: '2026-12-05', observacao: null },
    { id: 'a2', investimento: 'Giardini', valor: 500, data: '2027-05-02', observacao: '13º' },
    { id: 'a3', investimento: 'Giardini', valor: 500, data: '2030-01-01', observacao: null },
  ], baloes)
  assert.deepEqual(itens, [
    { id: 'aporte:a1', parcelaId: 'B1', descricao: 'Aporte Giardini', valor: 1000, mes: '2026-12', origem: 'investimento' },
    { id: 'aporte:a2', parcelaId: 'B2', descricao: 'Aporte Giardini · 13º', valor: 500, mes: '2027-05', origem: 'investimento' },
  ])
})

test('balão 100% planejado é pulado', () => {
  assert.equal(balaoDoAporte('2026-12-05', baloes, { B1: 29000 }), 'B2')
  assert.equal(balaoDoAporte('2026-12-05', baloes, { B1: 28999 }), 'B1')
  // todos cobertos: fica no mais próximo (aparece como sobra)
  assert.equal(balaoDoAporte('2026-12-05', baloes, { B1: 29000, B2: 30000, B3: 31000 }), 'B1')
})

test('lançamentos manuais e aportes anteriores contam para cobrir o balão', () => {
  const manuais = [
    { id: 'm1', parcelaId: 'B1', descricao: '13º', valor: 20000, mes: '2026-12' },
    { id: 'm2', parcelaId: 'B1', descricao: 'tarde demais', valor: 50000, mes: '2027-06' },
  ]
  const itens = itensDosAportes([
    { id: 'a2', investimento: 'Giardini', valor: 5000, data: '2027-01-05', observacao: null },
    { id: 'a1', investimento: 'Giardini', valor: 5000, data: '2026-12-05', observacao: null },
    { id: 'a3', investimento: 'Giardini', valor: 5000, data: '2027-02-05', observacao: null },
  ], baloes, manuais)
  assert.deepEqual(itens.map(i => [i.id, i.parcelaId]), [['aporte:a1', 'B1'], ['aporte:a2', 'B1'], ['aporte:a3', 'B2']])
})
