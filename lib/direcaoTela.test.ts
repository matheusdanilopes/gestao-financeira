import test from 'node:test'
import assert from 'node:assert/strict'
import { direcaoTela } from './direcaoTela'

test('entrar num detalhe avança e sair dele volta', () => {
  assert.equal(direcaoTela('/relatorios', '/relatorios/mensal'), 'avancar')
  assert.equal(direcaoTela('/relatorios/mensal', '/relatorios'), 'voltar')
})

test('entre telas do menu vale a ordem da navegação', () => {
  assert.equal(direcaoTela('/dashboard', '/compras'), 'avancar')
  assert.equal(direcaoTela('/compras', '/financas'), 'voltar')
  assert.equal(direcaoTela('/wishlist', '/dashboard'), 'voltar')
})

test('tela fora do menu entra avançando e sai voltando', () => {
  assert.equal(direcaoTela('/dashboard', '/importar'), 'avancar')
  assert.equal(direcaoTela('/importar', '/dashboard'), 'voltar')
})

test('prefixo parecido não conta como detalhe', () => {
  assert.equal(direcaoTela('/compras-previstas', '/compras'), 'voltar')
  assert.equal(direcaoTela('/compras', '/compras-previstas'), 'avancar')
})
