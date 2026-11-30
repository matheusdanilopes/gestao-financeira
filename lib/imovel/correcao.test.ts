import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CONTRATO_GIARDINI_303 as contrato } from '@/lib/imovel/contrato'
import { calcularImovel, montarCenarios, incc12Meses, somarMeses, type Cenario, type Indices } from '@/lib/imovel/correcao'
import { parseSerieBcb } from '@/lib/imovel/bcb'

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
