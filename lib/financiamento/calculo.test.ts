import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CARGA_MONTICELLO, MONTICELLO, type ConfigFinanciamento } from '@/lib/financiamento/contrato'
import {
  alertasFgts, ancoraEfetiva, comparar, historico, jurosMensal, liberacaoFgts, numeroDoMes,
  planejarMeta, projetar, vencimentoDoNumero, type PrestacaoRegistrada,
} from '@/lib/financiamento/calculo'
import { mediaTr12, trPorMesPrestacao } from '@/lib/financiamento/tr'
import { pagamentosPrestacoes, previstosParaAtualizar, vincularDespesas, type DespesaFinanciamento } from '@/lib/financiamento/despesas'

const registradas: PrestacaoRegistrada[] = CARGA_MONTICELLO.map(c => ({
  numero: c.numero,
  vencimento: c.vencimento,
  amortizacaoJuros: c.amortizacaoJuros,
  juros: c.juros ?? null,
  amortizacao: c.amortizacao ?? null,
  seguro: c.seguro,
  taxa: c.taxa,
  correcaoMonetaria: c.correcaoMonetaria ?? null,
  trMes: null,
  valorDevido: c.valorDevido,
  valorPago: c.valorPago,
  dataPagamento: null,
  saldoApos: c.saldoApos ?? null,
  origem: 'extrato',
}))

const p27 = CARGA_MONTICELLO.find(c => c.numero === 27)!

test('juros da prestação 27 recalculado = R$ 821,34 (±0,05)', () => {
  const saldoCorrigidoAntes = p27.saldoApos! + p27.amortizacao!
  const juros = saldoCorrigidoAntes * jurosMensal(MONTICELLO)
  assert.ok(Math.abs(juros - 821.34) <= 0.05, `juros ${juros}`)
  assert.equal(Math.round((p27.amortizacaoJuros - p27.juros!) * 100) / 100, p27.amortizacao)
})

test('carga: amortização + juros + seguro + taxa fecha com o devido', () => {
  for (const c of CARGA_MONTICELLO) {
    assert.ok(Math.abs(c.amortizacaoJuros + c.seguro + c.taxa - c.valorDevido) <= 0.011, `prestação ${c.numero}`)
  }
})

test('âncora e saldo atual = R$ 137.390,24 depois da 27', () => {
  const a = ancoraEfetiva(MONTICELLO, registradas)
  assert.equal(a.numero, 27)
  assert.equal(a.saldoApos, 137390.24)
  const p = projetar({ config: MONTICELLO, registradas })
  assert.equal(p.linhas[0].numero, 28)
  assert.equal(p.linhas[0].saldoInicial, 137390.24)
  assert.equal(p.linhas[0].vencimento, '2027-01-01')
})

test('próxima prestação reajusta a amortização + juros pela TR', () => {
  const p = projetar({ config: MONTICELLO, registradas })
  const l = p.linhas[0]
  assert.equal(l.amortizacaoJuros, Math.round(1086.45 * 1.0012 * 100) / 100)
  assert.equal(l.correcao, Math.round(137390.24 * 0.0012 * 100) / 100)
  assert.equal(l.juros, Math.round(l.saldoCorrigido * 0.0716 / 12 * 100) / 100)
  assert.equal(l.total, Math.round((l.amortizacaoJuros + l.seguro + l.taxa) * 100) / 100)
  // Seguro acompanha o saldo (≈ R$ 30,25 no início).
  assert.ok(Math.abs(l.seguro - 30.25) < 0.01)
})

test('cronograma quita o saldo e informa a data final; TR editável muda o prazo', () => {
  const p = projetar({ config: MONTICELLO, registradas })
  assert.ok(p.quitacao, 'deveria quitar')
  assert.equal(p.linhas.at(-1)!.saldoFinal, 0)
  // Ordem de grandeza do app Habitação (234 meses antes da 27).
  assert.ok(p.mesesRestantes > 200 && p.mesesRestantes < 260, `meses ${p.mesesRestantes}`)

  const semTr = projetar({ config: { ...MONTICELLO, trPadraoMensal: 0 }, registradas })
  assert.ok(semTr.quitacao)
  assert.notEqual(semTr.jurosTotal, p.jurosTotal)
})

test('amortização extra reduz o prazo e mostra meses e juros economizados', () => {
  const base = projetar({ config: MONTICELLO, registradas })
  const com = projetar({ config: MONTICELLO, registradas, extras: [{ data: '2027-09-15', valor: 30000, fonte: 'fgts' }] })
  const c = comparar(base, com)
  assert.ok(c.mesesEconomizados > 0)
  assert.ok(c.jurosEconomizados > 0)
  assert.equal(c.totalAportes, 30000)
  // A prestação continua a mesma ("reduzir prazo").
  const antes = base.linhas.find(l => l.mes === '2027-10')!
  const depois = com.linhas.find(l => l.mes === '2027-10')!
  assert.equal(depois.amortizacaoJuros, antes.amortizacaoJuros)
  assert.ok(depois.saldoInicial < antes.saldoInicial - 29000)
})

test('aporte maior que o saldo quita no mês', () => {
  const p = projetar({ config: MONTICELLO, registradas, extras: [{ data: '2027-03-10', valor: 1e6, fonte: 'outro' }] })
  assert.equal(p.quitacao, '2027-03')
  assert.equal(p.linhas.at(-1)!.saldoFinal, 0)
})

test('aporte anterior à âncora é ignorado (já está no saldo)', () => {
  const p = projetar({ config: MONTICELLO, registradas, extras: [{ data: '2025-09-10', valor: 20000, fonte: 'fgts' }] })
  assert.equal(p.extrasTotal, 0)
})

test('prestação registrada depois da âncora vira a nova âncora', () => {
  const r28: PrestacaoRegistrada = {
    ...registradas.at(-1)!, numero: 28, vencimento: '2027-01-01', amortizacaoJuros: 1087.8, juros: 820.5, amortizacao: 267.3,
    correcaoMonetaria: 160, saldoApos: 137282.94, valorDevido: 1143.05, valorPago: null,
  }
  const p = projetar({ config: MONTICELLO, registradas: [...registradas, r28] })
  assert.equal(p.ancora.numero, 28)
  assert.equal(p.linhas[0].numero, 29)
  assert.equal(p.linhas[0].saldoInicial, 137282.94)
})

test('histórico reconstrói juros e saldo das prestações 15 a 27', () => {
  const h = historico(MONTICELLO, registradas)
  assert.equal(h.length, 13)
  assert.equal(h[0].numero, 15)
  const u = h.at(-1)!
  assert.equal(u.numero, 27)
  assert.equal(u.juros, 821.34)
  assert.equal(u.saldoFinal, 137390.24)
  assert.equal(u.estimado, false)
  // 26 termina com o saldo de partida da 27.
  assert.equal(h.at(-2)!.saldoFinal, u.saldoInicial)
  assert.equal(Math.round(u.saldoInicial * 100) / 100, 137490.94)
  assert.ok(h.slice(0, -1).every(l => l.estimado))
  // Saldo cai ao longo do histórico (amortização maior que a TR).
  assert.ok(h[0].saldoInicial > u.saldoFinal)
})

test('FGTS: 24 meses desde o último uso', () => {
  assert.equal(liberacaoFgts('2025-09'), '2027-09')
  const alertas = alertasFgts([
    { data: '2027-05-10', valor: 10000, fonte: 'fgts' },
    { data: '2027-10-10', valor: 10000, fonte: 'fgts' },
    { data: '2028-02-10', valor: 10000, fonte: 'fgts' },
    { data: '2027-01-10', valor: 10000, fonte: 'fgts_esposa' },
  ], { fgtsUltimoUso: '2025-09', fgtsEsposaUltimoUso: null })
  assert.deepEqual(alertas.map(a => a.indice).sort(), [0, 2])
})

test('meta de quitação: FGTS usado na liberação e falta coberta pela reserva', () => {
  const config: ConfigFinanciamento = {
    ...MONTICELLO,
    fontes: { ...MONTICELLO.fontes, fgtsSaldo: 20000, fgtsEsposaSaldo: 10000, reservaSaldo: 30000, reservaAporteMensal: 2000 },
  }
  const m = planejarMeta({ config, registradas, extras: [], mesAtual: '2026-11', alvo: '2028-12' })
  assert.equal(m.usoFgts?.mes, '2027-09')
  assert.equal(m.usoFgtsEsposa?.mes, '2026-12')
  assert.ok(m.usoFgts!.valor > 20000)
  assert.ok(m.saldoNoAlvo > 0)
  assert.ok(m.reservaNoAlvo > 30000 + 2000 * 25)
  assert.equal(m.falta, Math.round(Math.max(0, m.saldoNoAlvo - m.reservaNoAlvo) * 100) / 100)

  // Reserva suficiente: nada falta.
  const rica = planejarMeta({ config: { ...config, fontes: { ...config.fontes, reservaSaldo: 500000 } }, registradas, extras: [], mesAtual: '2026-11', alvo: '2028-12' })
  assert.equal(rica.falta, 0)
  assert.equal(rica.guardarPorMes, 0)
})

test('despesas ligam pela data de vencimento e o pagamento vem delas', () => {
  const d = (over: Partial<DespesaFinanciamento>): DespesaFinanciamento => ({
    id: 'x', item: 'Prestação Monticello', mes_referencia: '2026-11-01', categoria: 'Moradia', responsavel: 'Matheus',
    valor_previsto: 1150, valor_real: null, pago: false, data_pagamento: null, data_vencimento: null, ...over,
  })
  const despesas = [
    d({ id: 'a', mes_referencia: '2026-11-01', data_vencimento: '2026-12-01', pago: true, valor_real: 1141.62, data_pagamento: '2026-11-25' }),
    d({ id: 'b', mes_referencia: '2026-10-01', data_vencimento: '2026-11-03', pago: true, valor_real: 1140.4, data_pagamento: '2026-10-23' }),
    d({ id: 'c', mes_referencia: '2026-12-01', data_vencimento: '2027-01-01' }),
    d({ id: 'e', mes_referencia: '2027-01-01' }),
  ]
  const v = vincularDespesas(MONTICELLO, despesas)
  assert.equal(v.get(27)?.id, 'a')
  assert.equal(v.get(26)?.id, 'b')
  assert.equal(v.get(28)?.id, 'c')
  assert.equal(v.get(29)?.id, 'e')
  assert.equal(numeroDoMes(MONTICELLO, '2027-01'), 28)
  assert.equal(vencimentoDoNumero(MONTICELLO, 28), '2027-01-01')

  const pags = pagamentosPrestacoes(v, registradas)
  assert.equal(pags.get(27)?.valor, 1141.62)
  assert.equal(pags.get(27)?.fonte, 'despesa')
  assert.equal(pags.get(15)?.fonte, 'extrato')

  const p = projetar({ config: MONTICELLO, registradas })
  const alvo = previstosParaAtualizar(p.linhas, v)
  assert.deepEqual(alvo.map(a => a.id), ['c', 'e'])
  assert.equal(alvo[0].valor, p.linhas[0].total)
})

test('TR do Banco Central: mês M corrige a prestação de M+1 e a média de 12 meses vira o padrão', () => {
  const linhas = [
    { mes: '2026-11', tr: 0.12, fonte: 'bcb' as const, updated_at: '' },
    { mes: '2026-12', tr: 0.2, fonte: 'bcb' as const, updated_at: '' },
  ]
  const porMes = trPorMesPrestacao(linhas)
  assert.equal(porMes['2027-01'], 0.002)
  const m = mediaTr12(linhas)!
  assert.equal(m.meses, 2)
  assert.equal(m.ultimoMes, '2026-12')
  assert.ok(Math.abs(m.media - (Math.sqrt(1.0012 * 1.002) - 1)) < 1e-12)

  const p = projetar({ config: { ...MONTICELLO, trPorMes: porMes, trPadraoMensal: 0.001 }, registradas })
  assert.equal(p.linhas[0].tr, 0.002)
  assert.equal(p.linhas[0].correcao, Math.round(137390.24 * 0.002 * 100) / 100)
  assert.equal(p.linhas[1].tr, 0.001)
  assert.equal(mediaTr12([]), null)
})
