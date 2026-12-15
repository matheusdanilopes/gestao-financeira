import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MONTICELLO } from '@/lib/financiamento/contrato'
import { historico, projetar } from '@/lib/financiamento/calculo'
import { CARGA_MONTICELLO } from '@/lib/financiamento/contrato'
import { REGISTRADAS_MONTICELLO } from '@/lib/financiamento/dados'
import { previstosParaAtualizar, vincularDespesas, type DespesaFinanciamento } from '@/lib/financiamento/despesas'
import { fgtsDaLinha, fgtsPorParcela, valorAPagar } from '@/lib/financiamento/fgts'

const registradas = REGISTRADAS_MONTICELLO

// FGTS de 12/12/2026: parcelas 28 (jan/27) a 39 (dez/27), 914,86 cada.
const fgts = Array.from({ length: 12 }, (_, k) => fgtsDaLinha({
  parcela_num: 28 + k, mes: `2027-${String(k + 1).padStart(2, '0')}-01`, valor_fgts: '914.86', observacao: null,
}))

test('parcela 28: valor devido da Caixa (1.143,56) − FGTS 914,86 = 228,70 a pagar', () => {
  const r28 = registradas.find(r => r.numero === 28)!
  assert.equal(r28.valorDevido, 1143.56)
  assert.equal(valorAPagar(r28.valorDevido!, fgtsPorParcela(fgts).get(28)!), 228.7)
  assert.equal(valorAPagar(100, 150), 0)
})

test('valor devido da 28 não mexe no saldo, juros nem amortização (não é amortização extra)', () => {
  const soCarga = CARGA_MONTICELLO.map(c => registradas.find(r => r.numero === c.numero)!)
  const com = projetar({ config: MONTICELLO, registradas })
  const sem = projetar({ config: MONTICELLO, registradas: soCarga })
  assert.deepEqual(com.linhas, sem.linhas)
  assert.equal(com.ancora.numero, 27)
  assert.equal(com.extrasTotal, 0)
  assert.equal(com.linhas[0].oficial, false)
  assert.deepEqual(historico(MONTICELLO, registradas), historico(MONTICELLO, soCarga))
})

test('previsto das despesas em aberto = parcela − FGTS nas parcelas com FGTS', () => {
  const d = (id: string, mes: string): DespesaFinanciamento => ({
    id, item: 'Prestação Monticello', mes_referencia: `${mes}-01`, categoria: 'Moradia', responsavel: 'Matheus',
    valor_previsto: 1150, valor_real: null, pago: false, data_pagamento: null, data_vencimento: null,
  })
  // Referência dez/26 → vence jan/27 (28); nov/27 → dez/27 (39); dez/27 → jan/28 (40, sem FGTS).
  const v = vincularDespesas(MONTICELLO, [d('p28', '2026-12'), d('p39', '2027-11'), d('p40', '2027-12')])
  const p = projetar({ config: MONTICELLO, registradas })
  const valorDevido = new Map(registradas.filter(r => r.valorDevido !== null).map(r => [r.numero, r.valorDevido!]))
  const alvo = new Map(previstosParaAtualizar(p.linhas, v, { valorDevido, fgts: fgtsPorParcela(fgts) }).map(i => [i.id, i.valor]))

  assert.equal(alvo.get('p28'), 228.7)
  const l39 = p.linhas.find(l => l.numero === 39)!
  assert.equal(alvo.get('p39'), Math.round((l39.total - 914.86) * 100) / 100)
  const l40 = p.linhas.find(l => l.numero === 40)!
  assert.equal(alvo.get('p40'), l40.total)
})

test('FGTS do banco: linha vira parcela/mês/valor; zero não entra no mapa', () => {
  const f = fgtsDaLinha({ parcela_num: 30, mes: '2027-03-01', valor_fgts: '914.86', observacao: 'x' })
  assert.deepEqual(f, { parcela: 30, mes: '2027-03', valor: 914.86, observacao: 'x' })
  assert.equal(fgtsPorParcela([{ ...f, valor: 0 }]).size, 0)
})

test('coluna inexistente não é tratada como tabela faltando', async () => {
  const { tabelaFaltando } = await import('@/lib/financiamento/servidor')
  assert.equal(tabelaFaltando({ code: '42703', message: 'column financiamento_tr.fonte does not exist' }), false)
  assert.equal(tabelaFaltando({ message: 'column financiamento_tr.fonte does not exist' }), false)
  assert.equal(tabelaFaltando({ code: '42P01', message: 'relation "financiamento_tr" does not exist' }), true)
  assert.equal(tabelaFaltando({ code: 'PGRST205', message: "Could not find the table 'public.financiamento_tr' in the schema cache" }), true)
})
