import test from 'node:test'
import assert from 'node:assert/strict'
import { montarNotificacaoCompra } from './notificacaoCompra'

const COMPRA = {
  id: 'abc', descricao: 'Padaria Central', valor: 1234.5, data_compra: '2026-12-20',
  responsavel: 'Matheus', categoria: 'Alimentação', projeto_fatura: '2027-01-01',
}
const semNbsp = (s: string) => s.replace(/\u00a0/g, ' ')

test('aviso traz os dados da compra', () => {
  const n = montarNotificacaoCompra(COMPRA, 'NuBank', 1)
  assert.equal(n.title, 'Nova compra: Padaria Central')
  assert.equal(semNbsp(n.body), 'R$ 1.234,50 no NuBank em 20/12\nMatheus · Alimentação · Fatura 01/2027')
})

test('sem responsável e categoria, mostra só a fatura', () => {
  const n = montarNotificacaoCompra({ ...COMPRA, responsavel: null, categoria: null }, 'PicPay', 1)
  assert.equal(semNbsp(n.body), 'R$ 1.234,50 no PicPay em 20/12\nFatura 01/2027')
})

test('abre a compra na fatura certa', () => {
  assert.equal(montarNotificacaoCompra(COMPRA, 'NuBank', 1).url, '/compras?ts=1&mes=2027-01&highlight=abc')
})

test('cada compra tem a própria tag, no prefixo que o service worker fecha ao abrir o app', () => {
  const a = montarNotificacaoCompra(COMPRA, 'NuBank', 1).tag
  const b = montarNotificacaoCompra({ ...COMPRA, id: 'def' }, 'NuBank', 1).tag
  assert.notEqual(a, b)
  assert.ok(a.startsWith('importacao-sucesso-'))
})
