import { test } from 'node:test'
import assert from 'node:assert/strict'
import { filtrarOpcoes } from './filtrarOpcoes'

const opcoes = ['Sem categoria', 'Alimentação', 'Saúde', 'Educação'].map(label => ({ value: label, label }))
const labels = (texto: string) => filtrarOpcoes(opcoes, texto).map(o => o.label)

test('ignora acento e maiúscula e acha no meio do texto', () => {
  assert.deepEqual(labels('SAUDE'), ['Saúde'])
  assert.deepEqual(labels('cacao'), ['Educação'])
})

test('exige todos os termos, em qualquer ordem', () => {
  assert.deepEqual(labels('categoria sem'), ['Sem categoria'])
  assert.deepEqual(labels('saude sem'), [])
})

test('texto vazio devolve todas', () => {
  assert.equal(labels('  ').length, 4)
})
