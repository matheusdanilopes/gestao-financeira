import { test } from 'node:test'
import assert from 'node:assert/strict'
import { acumular, serieAcumulada, inccAcimaDoCdi, montarComparativo, rotuloMes, textoAlerta } from '@/lib/indicadores/cdiIncc'

const serie = (pares: [string, number][]) => pares.map(([mes, variacao]) => ({ mes, variacao }))

test('junta pelo mês e fica só com os meses que têm os dois índices', () => {
  const cdi = serie([['2026-05', 1.1], ['2026-06', 1.05], ['2026-07', 1.12]])
  const incc = serie([['2026-06', 0.9], ['2026-07', 1.3], ['2026-08', 0.4]])
  const c = montarComparativo(cdi, incc)
  assert.deepEqual(c.pontos.map(p => p.mes), ['2026-06', '2026-07'])
  assert.deepEqual(c.ultimo, { mes: '2026-07', cdi: 1.12, incc: 1.3 })
  assert.equal(c.inccAcima, true)
})

test('limita aos meses mais recentes e ordena', () => {
  const meses = ['2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08']
  const cdi = serie(meses.map(m => [m, 1]))
  const incc = serie([...meses].reverse().map(m => [m, 0.5]))
  const c = montarComparativo(cdi, incc, 6)
  assert.deepEqual(c.pontos.map(p => p.mes), meses.slice(-6))
  assert.equal(c.inccAcima, false)
})

test('sem dados em comum não alerta', () => {
  const c = montarComparativo(serie([['2026-01', 1]]), serie([['2026-02', 2]]))
  assert.equal(c.ultimo, null)
  assert.equal(c.inccAcima, false)
  assert.equal(c.acumulado, null)
})

test('empate nas 2 casas não conta como acima', () => {
  assert.equal(inccAcimaDoCdi({ mes: '2026-07', cdi: 1.0, incc: 1.004 }), false)
  assert.equal(inccAcimaDoCdi({ mes: '2026-07', cdi: 1.0, incc: 1.01 }), true)
})

test('acumulado é composto', () => {
  assert.equal(acumular([1, 1]), 2.01)
  assert.equal(acumular([]), 0)
})

test('rótulo e texto do alerta', () => {
  assert.equal(rotuloMes('2026-09'), 'set/26')
  const t = textoAlerta({ mes: '2026-09', cdi: 1.12, incc: 1.5 })
  assert.match(t.titulo, /set\/26/)
  assert.match(t.corpo, /INCC-M 1,50% × CDI 1,12%/)
  assert.match(t.corpo, /0,38 p\.p\. acima/)
})

test('série acumulada compõe mês a mês e termina no acumulado', () => {
  assert.deepEqual(serieAcumulada([1, 1, -0.5]), [1, 2.01, 1.5])
  assert.equal(serieAcumulada([1.05, 0.98, 1.1]).at(-1), acumular([1.05, 0.98, 1.1]))
})
