import test from 'node:test'
import assert from 'node:assert/strict'
import { abrirNoProximoMes, faturaPrincipalPaga } from './mesInicial'

const linha = (item: string, valor_previsto: number, pago: boolean) => ({ item, valor_previsto, valor_real: null, pago })

test('fatura do NuBank paga abre no próximo mês, mesmo com outras contas em aberto', () => {
  assert.equal(abrirNoProximoMes([
    linha('[PRINCIPAL] Matheus', 1000, true),
    linha('NuBank Jeniffer', 500, true),
    linha('Aluguel', 9000, false),
    linha('[CARTAO1] Outro', 700, false),
  ]), true)
})

test('fatura paga só em parte continua no mês atual, mesmo com 90% das despesas pagas', () => {
  assert.equal(abrirNoProximoMes([
    linha('[PRINCIPAL] Matheus', 100, true),
    linha('[PRINCIPAL] Jeniffer', 100, false),
    linha('Aluguel', 9000, true),
  ]), false)
})

test('sem fatura cadastrada vale a regra dos 90%, sem contar receitas', () => {
  assert.equal(abrirNoProximoMes([linha('Aluguel', 900, true), linha('Luz', 100, false), linha('[RECEITA] Salário', 5000, false)]), true)
  assert.equal(abrirNoProximoMes([linha('Aluguel', 800, true), linha('Luz', 200, false)]), false)
  assert.equal(abrirNoProximoMes([]), false)
})

test('linha do cartão sem valor previsto não segura nem libera a virada', () => {
  assert.equal(faturaPrincipalPaga([linha('[PRINCIPAL] Matheus', 0, true)]), false)
  assert.equal(faturaPrincipalPaga([linha('[PRINCIPAL] Matheus', 10, true), linha('[PRINCIPAL] Conjunto', 0, false)]), true)
})
