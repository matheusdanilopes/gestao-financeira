import test from 'node:test'
import assert from 'node:assert/strict'
import { conciliarLote } from './conciliacao'
import { processarTransacoesJSON } from './csvparser'
import { criarPostgrestFalso } from './testes/postgrestFalso'

type Linha = [date: string, title: string, amount: number]
const GENERICO = 'IOF de compra internacional'
const CLAUDE = 'IOF de "Anthropic* Claude Sub"'

function banco() {
  const { cliente, tabelas } = criarPostgrestFalso({ transacoes_nubank: [], notificacoes: [] })
  const importar = async (linhas: Linha[]) => {
    const lote = processarTransacoesJSON(linhas.map(([date, title, amount]) => ({ date, title, amount })), 1)
    return (await conciliarLote(cliente, lote, 'api', { faturaAutoritativa: true })).map(r => r.acao)
  }
  const gravadas = () => tabelas.transacoes_nubank.map(t => [t.data, t.descricao, t.valor])
  return { importar, gravadas }
}

const ABERTA: Linha[] = [['2026-12-07', GENERICO, 1.09], ['2026-12-12', GENERICO, 4], ['2026-12-15', GENERICO, 4]]
const FECHADA: Linha[] = [['2026-12-07', 'IOF de "Anthropic"', 1.09], ['2026-12-12', CLAUDE, 4], ['2026-12-15', CLAUDE, 4]]

test('IOF que ganha o nome da loja no fechamento não duplica, em qualquer ordem de reimportação', async () => {
  const { importar, gravadas } = banco()
  await importar(ABERTA)
  assert.deepEqual(await importar(FECHADA), ['conciliado', 'conciliado', 'conciliado'])
  assert.deepEqual(gravadas(), FECHADA)
  await importar(FECHADA)
  await importar(ABERTA)
  assert.deepEqual(gravadas(), FECHADA)
})

test('extrato da fatura aberta depois do da fechada mantém o nome da loja', async () => {
  const { importar, gravadas } = banco()
  await importar(FECHADA)
  await importar(ABERTA)
  assert.deepEqual(gravadas(), FECHADA)
})

test('IOFs de valor ou data diferentes continuam sendo cobranças distintas', async () => {
  const { importar, gravadas } = banco()
  await importar([['2026-12-12', GENERICO, 4], ['2026-12-20', GENERICO, 4]])
  assert.deepEqual(
    await importar([['2026-12-12', CLAUDE, 3.95], ['2026-12-18', CLAUDE, 4]]),
    ['inserido', 'inserido'],
  )
  assert.equal(gravadas().length, 4)
})

test('dois IOFs iguais no mesmo dia casam um para um', async () => {
  const { importar, gravadas } = banco()
  await importar([['2026-12-12', GENERICO, 4]])
  assert.deepEqual(await importar([['2026-12-12', CLAUDE, 4], ['2026-12-12', 'IOF de "Lovable"', 4]]), ['conciliado', 'inserido'])
  assert.equal(gravadas().length, 2)
})
