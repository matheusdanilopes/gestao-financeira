import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CONTRATO_GIARDINI_303 as contrato } from '@/lib/imovel/contrato'
import { calcularImovel, montarCenarios, incc12Meses, somarMeses, type Cenario, type Indices } from '@/lib/imovel/correcao'
import { parseSerieBcb } from '@/lib/imovel/bcb'
import {
  vincularDespesas, pagamentosDasDespesas, previstosParaAtualizar, mesReferenciaPara, nomeDespesaPara, type DespesaGiardini,
} from '@/lib/imovel/despesas'

const zero: Cenario = { id: 'base', nome: 'Base', taxaAnual: 0, taxaMensal: 0 }
const semIndices: Indices = { 'INCC-M': {}, 'IGP-M': {} }

test('cronograma bate com o contrato', () => {
  const t = (tipo: string) => contrato.parcelas.filter(p => p.tipo === tipo)
  assert.equal(t('entrada').length, 1)
  assert.equal(t('mensal').length, 33)
  assert.equal(t('balao').length, 3)
  assert.equal(t('chaves').length, 1)
  assert.equal(t('mensal').reduce((s, p) => s + p.valor, 0), 100500)
  assert.equal(t('mensal')[0].vencimento, '2026-09-10')
  assert.equal(t('mensal')[10].vencimento, '2027-07-10')
  assert.equal(t('mensal')[10].valor, 3500)
  assert.equal(t('mensal')[32].vencimento, '2029-05-10')
  const total = contrato.parcelas.reduce((s, p) => s + p.valor, 0)
  assert.ok(Math.abs(total - contrato.precoTotal) < 0.02)
})

test('sem correção, o total final é o preço contratado', () => {
  const r = calcularImovel({ contrato, indices: semIndices, pagamentos: [], cenario: zero, hoje: '2026-08-01' })
  assert.ok(Math.abs(r.resumo.totalFinal - contrato.precoTotal) < 0.02)
  assert.equal(r.resumo.correcaoTotal, r.resumo.totalFinal - r.resumo.precoContratado)
  assert.equal(r.evolucao.at(-1)!.saldoCorrigido, 0)
})

test('usa o índice do 2º mês anterior e não aplica deflação', () => {
  const indices: Indices = {
    'INCC-M': { '2026-07': 1, '2026-08': -0.5, '2026-09': 2 },
    'IGP-M': {},
  }
  const r = calcularImovel({ contrato, indices, pagamentos: [], cenario: zero, hoje: '2026-08-20' })
  const m = (mes: string) => r.meses.find(x => x.mes === mes)!
  assert.equal(m('2026-08').fator, 1)
  assert.equal(m('2026-09').mesIndice, '2026-07')
  assert.ok(Math.abs(m('2026-09').fator - 1.01) < 1e-12)
  assert.ok(Math.abs(m('2026-10').fator - 1.01) < 1e-12) // -0,5% vira 0
  assert.ok(Math.abs(m('2026-11').fator - 1.01 * 1.02) < 1e-12)
  assert.equal(m('2026-11').projetado, false)
  assert.equal(m('2026-12').projetado, true)

  const set = r.parcelas.find(p => p.id === 'M01')!
  assert.equal(set.valorCorrigido, 2020)
  const entrada = r.parcelas.find(p => p.id === 'E1')!
  assert.equal(entrada.valorCorrigido, 50647.03)
})

test('cenário projeta meses sem índice publicado', () => {
  const cen: Cenario = { id: 'base', nome: 'Base', taxaAnual: 0.12, taxaMensal: 0.01 }
  const r = calcularImovel({ contrato, indices: semIndices, pagamentos: [], cenario: cen, hoje: '2026-08-20' })
  const chaves = r.parcelas.find(p => p.id === 'C1')!
  // set/26 a mai/29 = 33 reajustes
  assert.ok(Math.abs(chaves.fator - Math.pow(1.01, 33)) < 1e-9)
  assert.equal(chaves.projetado, true)
  assert.ok(r.resumo.totalFinal > contrato.precoTotal)
})

test('boleto pago ajusta a projeção e mede a diferença para o índice', () => {
  const indices: Indices = { 'INCC-M': { '2026-07': 0.5, '2026-08': 0.5, '2026-09': 0.5 }, 'IGP-M': {} }
  const r = calcularImovel({
    contrato, indices, cenario: zero, hoje: '2026-11-30',
    pagamentos: [
      { parcelaId: 'E1', dataPagamento: '2026-08-19', valorPago: 50647.03, valorEncargos: 0 },
      { parcelaId: 'M01', dataPagamento: '2026-09-10', valorPago: 2010, valorEncargos: 0 },
      { parcelaId: 'M02', dataPagamento: '2026-10-13', valorPago: 2060.2, valorEncargos: 40 }, // 2020,20 + encargos
      { parcelaId: 'M03', dataPagamento: '2026-11-10', valorPago: 2040, valorEncargos: 0 },
    ],
  })
  const m03 = r.parcelas.find(p => p.id === 'M03')!
  assert.equal(m03.valorPelosIndices, 2030.15) // 2000 × 1,005³
  assert.equal(m03.diferencaBoleto, 9.85)
  assert.equal(r.resumo.mesAjusteBoleto, '2026-11')
  assert.ok(Math.abs(r.resumo.ajusteBoleto - 1.02 / Math.pow(1.005, 3)) < 1e-12)

  const m02 = r.parcelas.find(p => p.id === 'M02')!
  assert.equal(m02.valorConsiderado, 2020.2)
  assert.equal(r.resumo.encargosPagos, 40)
  assert.equal(r.resumo.parcelasPagas, 4)
  assert.equal(r.resumo.proximaParcela!.id, 'M04')

  // dez/26 em diante usa o fator do boleto (sem índice novo, cenário zero)
  const m04 = r.parcelas.find(p => p.id === 'M04')!
  assert.equal(m04.valorCorrigido, 2040)
  assert.equal(r.resumo.correcaoPaga, Math.round((10 + 20.2 + 40) * 100) / 100)
})

test('parcela vencida sem pagamento fica atrasada', () => {
  const r = calcularImovel({ contrato, indices: semIndices, pagamentos: [], cenario: zero, hoje: '2026-09-15' })
  assert.deepEqual(r.resumo.atrasadas.map(p => p.id), ['E1', 'M01'])
})

test('após o Habite-se usa IGP-M + 1% e antecipa o saldo', () => {
  const r = calcularImovel({
    contrato, cenario: zero, hoje: '2026-08-20', habiteSe: '2028-10-15', pagamentos: [],
    indices: { 'INCC-M': {}, 'IGP-M': { '2028-09': 0.5 } },
  })
  const nov = r.meses.find(m => m.mes === '2028-11')!
  assert.equal(nov.indice, 'IGP-M')
  assert.ok(Math.abs(nov.taxa - (1.005 * 1.01 - 1)) < 1e-12)
  assert.equal(r.meses.find(m => m.mes === '2028-10')!.indice, 'INCC-M')
  const chaves = r.parcelas.find(p => p.id === 'C1')!
  assert.equal(chaves.vencimentoEfetivo, '2029-01-13') // Habite-se + 90 dias
  assert.equal(r.evolucao.at(-1)!.mes, '2029-01')
})

test('cenários a partir do INCC-M dos últimos 12 meses', () => {
  const incc: Record<string, number> = {}
  for (let i = 0; i < 14; i++) incc[somarMeses('2025-09', i)] = 0.5
  const acum = incc12Meses(incc, '2026-10')
  assert.equal(acum.meses, 12)
  assert.ok(Math.abs(acum.anual - (Math.pow(1.005, 12) - 1)) < 1e-12)
  const [oti, base, pes] = montarCenarios(incc, '2026-10')
  assert.ok(Math.abs(base.taxaMensal - 0.005) < 1e-12)
  assert.ok(Math.abs(pes.taxaAnual - base.taxaAnual - 0.03) < 1e-12)
  assert.ok(oti.taxaAnual >= 0 && oti.taxaAnual < base.taxaAnual)
})

test('lê a série do Banco Central', () => {
  assert.deepEqual(
    parseSerieBcb([{ data: '01/09/2026', valor: '0.25' }, { data: 'x', valor: '1' }, { data: '01/10/2026', valor: '-0.1' }]),
    [{ mes: '2026-09', variacao: 0.25 }, { mes: '2026-10', variacao: -0.1 }],
  )
  assert.deepEqual(parseSerieBcb(null), [])
})

// ─── Ligação com as despesas Giardini ────────────────────────────────────────

const despesa = (id: string, item: string, mesRef: string, venc: string | null, pago = false, valorReal: number | null = null): DespesaGiardini => ({
  id, item, mes_referencia: mesRef, categoria: 'Moradia', responsavel: 'Matheus',
  valor_previsto: 2050, valor_real: valorReal, pago, data_pagamento: pago ? venc : null, data_vencimento: venc,
})

test('liga as despesas às parcelas pela data de vencimento', () => {
  const despesas = [
    despesa('a', 'Giardini', '2026-08-01', '2026-09-10', true, 2017),
    despesa('b', 'Prestação Giardini', '2026-09-01', '2026-10-10', true, 2022.04),
    despesa('c', 'Prestação Giardini', '2026-11-01', '2026-12-10'),
    despesa('d', 'Prestação Giardini', '2027-03-01', '2027-04-10'),
    despesa('e', 'Prestação Giardini – Balão 1/3', '2027-03-01', '2027-04-25'),
    despesa('f', 'Prestação Giardini', '2027-04-01', null), // sem vencimento: mês seguinte
    despesa('g', 'Giardini balão', '2028-03-01', '2028-04-20'), // data diferente, mesmo mês
  ]
  const v = vincularDespesas(contrato.parcelas, despesas)
  assert.equal(v.get('M01')?.id, 'a')
  assert.equal(v.get('M02')?.id, 'b')
  assert.equal(v.get('M04')?.id, 'c')
  assert.equal(v.get('M08')?.id, 'd')
  assert.equal(v.get('B1')?.id, 'e')
  assert.equal(v.get('M09')?.id, 'f')
  assert.equal(v.get('B2')?.id, 'g')
  assert.equal(v.has('M03'), false)

  const pags = pagamentosDasDespesas(v)
  assert.deepEqual(pags.map(p => [p.parcelaId, p.valorPago]), [['M01', 2017], ['M02', 2022.04]])
})

test('nova despesa fica no mês anterior ao vencimento', () => {
  assert.equal(mesReferenciaPara('2027-04-25'), '2027-03-01')
  assert.equal(mesReferenciaPara('2026-08-19'), '2026-07-01')
  const b1 = contrato.parcelas.find(p => p.id === 'B1')!
  assert.equal(nomeDespesaPara(b1), 'Prestação Giardini – Balão 1/3')
  assert.equal(nomeDespesaPara(contrato.parcelas.find(p => p.id === 'M05')!), 'Prestação Giardini')
})

test('atualiza só o previsto das despesas em aberto', () => {
  const v = vincularDespesas(contrato.parcelas, [
    despesa('a', 'Giardini', '2026-08-01', '2026-09-10', true, 2017),
    despesa('c', 'Prestação Giardini', '2026-11-01', '2026-12-10'),
  ])
  const cen: Cenario = { id: 'base', nome: 'Base', taxaAnual: 0, taxaMensal: 0 }
  const r = calcularImovel({ contrato, indices: semIndices, pagamentos: pagamentosDasDespesas(v), cenario: cen, hoje: '2026-11-30' })
  const itens = previstosParaAtualizar(r.parcelas, v)
  assert.deepEqual(itens, [{ id: 'c', valor: 2017 }]) // fator do boleto de set (1,0085) × 2.000
})

test('plano do balão: previsto, restante e quanto guardar por mês', async () => {
  const { resumirPlanoBalao, diferencaMeses } = await import('@/lib/imovel/planoBalao')
  assert.equal(diferencaMeses('2026-11', '2027-04'), 5)
  const itens = [
    { id: '1', parcelaId: 'B1', descricao: '13º', valor: 10000, mes: '2026-12' },
    { id: '2', parcelaId: 'B1', descricao: 'Reserva', valor: 5000, mes: null },
    { id: '3', parcelaId: 'B1', descricao: 'PLR', valor: 4000, mes: '2027-06' }, // depois do vencimento
  ]
  const r = resumirPlanoBalao(29000, '2027-04-25', itens, '2026-11-30')
  assert.equal(r.planejado, 15000)
  assert.equal(r.restante, 14000)
  assert.equal(r.excedente, 0)
  assert.equal(r.mesesAteVencimento, 5)
  assert.equal(r.porMes, 2800)
  assert.deepEqual(r.depoisDoVencimento.map(i => i.id), ['3'])

  const coberto = resumirPlanoBalao(10000, '2027-04-25', [{ id: 'x', parcelaId: 'B1', descricao: 'a', valor: 12000, mes: null }], '2026-11-30')
  assert.equal(coberto.restante, 0)
  assert.equal(coberto.excedente, 2000)
  assert.equal(coberto.porMes, null)
  assert.equal(coberto.cobertura, 1)
})
