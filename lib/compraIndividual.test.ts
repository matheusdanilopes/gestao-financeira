import test from 'node:test'
import assert from 'node:assert/strict'
import { hojeBrasil, registrarCompra, validarCompra, type CompraEntrada } from './compraIndividual'
import { conciliarLote } from './conciliacao'
import { processarTransacoesJSON } from './csvparser'
import { criarPostgrestFalso } from './testes/postgrestFalso'

const HOJE = '2026-12-22'
const CONFIGS = [{ chave: 'dia_vencimento', valor: '10' }, { chave: 'ajuste_fechamento', valor: '0' }]

function compra(extra: Record<string, unknown> = {}): CompraEntrada {
  const r = validarCompra({ descricao: 'Padaria Central', valor: 12.5, data: '2026-12-20', ...extra }, HOJE)
  assert.ok(r.ok, JSON.stringify(r))
  return r.compra
}
function camposComErro(corpo: unknown): string[] {
  const r = validarCompra(corpo, HOJE)
  return r.ok ? [] : r.erros.map(e => e.campo)
}
const banco = (transacoes: Record<string, unknown>[] = [], extra = {}) =>
  criarPostgrestFalso({ configuracoes: [...CONFIGS], transacoes_nubank: transacoes, ...extra })

test('valores padrão: hoje, nubank e primeira ocorrência', () => {
  const r = validarCompra({ descricao: '  Uber   Trip ', valor: 20 }, HOJE)
  assert.ok(r.ok)
  assert.equal(r.compra.descricao, 'Uber Trip')
  assert.equal(r.compra.data, HOJE)
  assert.equal(r.compra.cartao, 'nubank')
  assert.equal(r.compra.ocorrencia, 1)
})

test('hoje segue o fuso do Brasil, não o UTC', () => {
  assert.equal(hojeBrasil(new Date('2026-12-23T01:30:00Z')), '2026-12-22')
})

test('valor aceita número e formato brasileiro, e recusa ambíguos', () => {
  for (const [v, esperado] of [[45.9, 45.9], ['45,90', 45.9], ['R$ 1.234,56', 1234.56], ['1234.5', 1234.5], [0.29, 0.29], [1.15, 1.15]] as const) {
    assert.equal(compra({ valor: v }).valor, esperado)
  }
  for (const v of ['1.234', '1,234.56', 0, -5, 10.999, 'abc', '', null, true, Infinity]) {
    assert.deepEqual(camposComErro({ descricao: 'X', valor: v }), ['valor'], String(v))
  }
})

test('recusa data inexistente ou futura, campo desconhecido e corpo que não é objeto', () => {
  assert.deepEqual(camposComErro({ descricao: 'X', valor: 1, data: '2026-02-30' }), ['data'])
  assert.deepEqual(camposComErro({ descricao: 'X', valor: 1, data: '2026-12-23' }), ['data'])
  assert.deepEqual(camposComErro({ descricao: 'X', valor: 1, categria: 'Lazer' }), ['categria'])
  assert.deepEqual(camposComErro([{ descricao: 'X', valor: 1 }]), ['body'])
  assert.deepEqual(camposComErro({}), ['descricao', 'valor'])
  assert.equal(compra({ data: '20/12/2026' }).data, '2026-12-20')
})

test('parcela informada entra na descrição no formato do extrato', () => {
  assert.equal(compra({ parcela_atual: 1, total_parcelas: 10 }).descricao, 'Padaria Central - Parcela 1/10')
  const jaTem = compra({ descricao: 'Loja - Parcela 2/3', parcela_atual: 2, total_parcelas: 3 })
  assert.equal(jaTem.descricao, 'Loja - Parcela 2/3')
  assert.deepEqual(camposComErro({ descricao: 'X', valor: 1, parcela_atual: 1 }), ['parcela_atual'])
  assert.deepEqual(camposComErro({ descricao: 'X', valor: 1, parcela_atual: 4, total_parcelas: 3 }), ['parcela_atual'])
  assert.deepEqual(camposComErro({ descricao: 'Loja 2/3', valor: 1, parcela_atual: 1, total_parcelas: 3 }), ['parcela_atual'])
})

test('grava a compra com fatura, responsável e categoria', async () => {
  const { cliente, tabelas } = banco()
  const r = await registrarCompra(cliente, compra({ responsavel: 'Conjunto', categoria: 'alimentacao' }))
  assert.equal(r.situacao, 'registrada')
  const [l] = tabelas.transacoes_nubank
  assert.equal(l.data, '2026-12-20')
  assert.ok('compra' in r && r.compra.data_compra === '2026-12-20')
  assert.equal(l.projeto_fatura, '2027-01-01')
  assert.equal(l.responsavel, 'Conjunto')
  assert.equal(l.categoria, 'Alimentação')
  assert.equal(l.categoria_origem, 'MANUAL')
  assert.ok(!('occurrence_index' in l))
})

test('fechamento real cadastrado vale sobre o estimado', async () => {
  const { cliente, tabelas } = banco([], {
    faturas: [{ cartao: 'nubank', mes_referencia: '2026-12-01', data_fechamento: '2026-12-05' }],
  })
  await registrarCompra(cliente, compra({ data: '2026-12-04' }))
  assert.equal(tabelas.transacoes_nubank[0].projeto_fatura, '2026-12-01')
})

test('reenvio não duplica; mesmo valor em dias seguidos são duas compras', async () => {
  const { cliente, tabelas } = banco()
  const primeira = await registrarCompra(cliente, compra())
  const reenvio = await registrarCompra(cliente, compra())
  assert.equal(reenvio.situacao, 'ja_registrada')
  assert.ok('compra' in primeira && 'compra' in reenvio)
  assert.equal(reenvio.compra.id, primeira.compra.id)
  assert.equal((await registrarCompra(cliente, compra({ data: '2026-12-21' }))).situacao, 'registrada')
  assert.equal(tabelas.transacoes_nubank.length, 2)
})

test('envios simultâneos gravam uma vez só', async () => {
  const { cliente, tabelas } = banco()
  const rs = await Promise.all([registrarCompra(cliente, compra()), registrarCompra(cliente, compra())])
  assert.deepEqual(rs.map(r => r.situacao).sort(), ['ja_registrada', 'registrada'])
  assert.equal(tabelas.transacoes_nubank.length, 1)
})

test('ocorrencia registra compras iguais no mesmo dia, em ordem', async () => {
  const { cliente, tabelas } = banco()
  assert.deepEqual(await registrarCompra(cliente, compra({ ocorrencia: 2 })), { situacao: 'ocorrencia_invalida', existentes: 0 })
  await registrarCompra(cliente, compra())
  assert.equal((await registrarCompra(cliente, compra({ ocorrencia: 2 }))).situacao, 'registrada')
  assert.equal((await registrarCompra(cliente, compra({ ocorrencia: 2 }))).situacao, 'ja_registrada')
  assert.equal(tabelas.transacoes_nubank.length, 2)
})

test('categoria não cadastrada é recusada sem gravar', async () => {
  const { cliente, tabelas } = banco()
  assert.equal((await registrarCompra(cliente, compra({ categoria: 'Foguetes' }))).situacao, 'categoria_invalida')
  assert.equal(tabelas.transacoes_nubank.length, 0)
})

test('compra já importada não é alterada', async () => {
  const importada = {
    id: 'a', hash_linha: 'x', descricao: 'Padaria Central Ltda', valor: 12.5, data: '2026-12-20',
    cartao: 'nubank', projeto_fatura: '2026-12-01', is_estorno: false, status: 'PENDENTE',
  }
  const { cliente, tabelas } = banco([{ ...importada }])
  assert.equal((await registrarCompra(cliente, compra())).situacao, 'ja_registrada')
  assert.deepEqual(tabelas.transacoes_nubank, [importada])
})

test('parcela herda o responsável da anterior, salvo se informado', async () => {
  const anterior = {
    id: 'a', hash_linha: 'x', descricao: 'Loja Azul - Parcela 1/3', valor: 50, data: '2026-11-20', cartao: 'nubank',
    projeto_fatura: '2026-12-01', is_estorno: false, parcela_atual: 1, total_parcelas: 3, responsavel: 'Jeniffer',
  }
  const p2 = { descricao: 'Loja Azul', valor: 50, parcela_atual: 2, total_parcelas: 3 }
  const a = banco([{ ...anterior }])
  await registrarCompra(a.cliente, compra(p2))
  assert.equal(a.tabelas.transacoes_nubank[1].responsavel, 'Jeniffer')
  const b = banco([{ ...anterior }])
  await registrarCompra(b.cliente, compra({ ...p2, responsavel: 'Matheus' }))
  assert.equal(b.tabelas.transacoes_nubank[1].responsavel, 'Matheus')
})

test('o extrato importado depois reconhece as compras registradas', async () => {
  const { cliente, tabelas } = banco()
  await registrarCompra(cliente, compra({ categoria: 'Lazer' }))
  await registrarCompra(cliente, compra({ ocorrencia: 2 }))
  await registrarCompra(cliente, compra({ descricao: 'Loja Azul', valor: 50, parcela_atual: 1, total_parcelas: 3 }))
  const extrato = processarTransacoesJSON([
    { date: '2026-12-20', title: 'Padaria Central', amount: 12.5 },
    { date: '2026-12-20', title: 'Padaria Central Ltda', amount: 12.5 }, // título variou
    { date: '2026-12-20', title: 'Loja Azul - Parcela 1/3', amount: 50 },
    { date: '2026-12-21', title: 'Mercado Novo', amount: 80 },
  ])
  const acoes = (await conciliarLote(cliente, extrato, 'csv')).map(r => r.acao)
  assert.deepEqual(acoes, ['ignorado', 'conciliado', 'ignorado', 'inserido'])
  assert.equal(tabelas.transacoes_nubank.length, 4)
  assert.equal(tabelas.transacoes_nubank[0].categoria, 'Lazer')
})

test('estorno marca a compra original e reenviar não duplica', async () => {
  const { cliente, tabelas } = banco()
  await registrarCompra(cliente, compra({ descricao: 'Lanchonete New Coffe', valor: 8 }))
  const estorno = compra({ descricao: 'Lanchonete New Coffe', valor: '8,00', data: '2026-12-21', estorno: true })
  assert.equal(estorno.descricao, 'Estorno de "Lanchonete New Coffe"')

  const r = await registrarCompra(cliente, estorno)
  assert.ok('compra' in r && r.situacao === 'registrada' && r.estorno?.aplicado)
  assert.deepEqual(tabelas.transacoes_nubank.map(l => [l.status, !!l.is_estorno]), [['ESTORNADO', false], ['ESTORNO', true]])

  const repetido = await registrarCompra(cliente, estorno)
  assert.ok('compra' in repetido && repetido.situacao === 'ja_registrada')
  assert.equal(tabelas.transacoes_nubank.length, 2)
})

test('estorno sem compra original é gravado sozinho; recusa parcela', async () => {
  const { cliente, tabelas } = banco()
  const r = await registrarCompra(cliente, compra({ valor: 30, estorno: true }))
  assert.ok('compra' in r && r.situacao === 'registrada' && r.estorno?.aplicado === false)
  assert.equal(tabelas.transacoes_nubank.length, 1)
  assert.deepEqual(camposComErro({ descricao: 'X', valor: 1, estorno: true, parcela_atual: 1, total_parcelas: 2 }), ['estorno'])
})
