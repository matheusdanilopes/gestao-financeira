import test from 'node:test'
import assert from 'node:assert/strict'
import { criarPostgrestFalso } from './testes/postgrestFalso'

// O módulo cria o cliente do navegador ao ser importado; os testes usam o simulado.
process.env.NEXT_PUBLIC_SUPABASE_URL ??= 'http://banco.teste'
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= 'chave'

const HOJE = new Date(2026, 11, 22)
const compra = (extra = {}) => ({
  data: '2026-11-20', descricao: 'Padaria Central', categoria: 'Alimentação', responsavel: 'Matheus',
  cartao: 'nubank', valor: 12.5, projeto_fatura: '2026-12-01', status: 'PENDENTE', ...extra,
})
const banco = () => criarPostgrestFalso({
  transacoes_nubank: [compra(), compra({ descricao: 'Estornada', status: 'ESTORNADO' })],
}).cliente

test('compras linha a linha usam a coluna data e deixam estornos de fora', async () => {
  const { buscarDadosIA } = await import('./relatorioDadosIA')
  const r = await buscarDadosIA(1, ['compras'], 'detalhado', HOJE, banco())
  assert.deepEqual(r.erros, [])
  const secao = r.secoes.find(s => s.titulo.startsWith('Compras no cartão'))
  assert.equal(secao?.linhas.length, 1)
  assert.deepEqual(secao?.linhas[0].slice(1), ['20/11/2026', 'Padaria Central', 'Alimentação', 'Matheus', 'nubank', 12.5])
})

test('resumo mensal inclui o total das compras no cartão', async () => {
  const { buscarDadosIA } = await import('./relatorioDadosIA')
  const r = await buscarDadosIA(1, ['resumo'], 'resumido', HOJE, banco())
  assert.deepEqual(r.erros, [])
  const secao = r.secoes.find(s => s.titulo === 'Resumo mensal')
  assert.equal(secao?.linhas[0][secao.colunas.indexOf('Compras no cartão')], 12.5)
})
