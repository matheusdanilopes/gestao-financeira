import test from 'node:test'
import assert from 'node:assert/strict'
import { calcularResumoSaldo, type PlanejamentoSaldoRow } from './faturaEfetiva'

const linha = (item: string, valor: number, extra: Partial<PlanejamentoSaldoRow> = {}): PlanejamentoSaldoRow => ({
  item, valor_previsto: valor, valor_real: null, pago: false, ...extra,
})

test('receita destinada a investimentos conta no total, mas não no saldo', () => {
  const r = calcularResumoSaldo([
    linha('[RECEITA] Salário', 5000),
    linha('[RECEITA] Bônus', 1000, { para_investimento: true }),
    linha('Aluguel', 3000),
  ], [])
  assert.equal(r.receitaTotal, 6000)
  assert.equal(r.receitasInvestimento, 1000)
  assert.equal(r.saldo, 2000)
  assert.equal(r.saldoPrevisto, 2000)
})

test('sem receita marcada (ou coluna ausente) o saldo não muda; em despesa a marca é ignorada', () => {
  const r = calcularResumoSaldo([
    linha('[RECEITA] Salário', 5000),
    linha('Aluguel', 3000, { para_investimento: true }),
  ], [])
  assert.equal(r.receitasInvestimento, 0)
  assert.equal(r.saldo, 2000)
})
