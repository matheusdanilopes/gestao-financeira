import { test, describe, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createSign } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { criarPostgrestFalso, type Linha } from '../testes/postgrestFalso'
import { chaveItem, ehEncerramento, limparFala, separarItens } from './fala'
import { responder, type Avisos, type RespostaAlexa } from './skill'
import { assinaturaValida, certificadoConfiavel, horarioValido, urlCertificadoValida } from './verificacao'
import modelo from '../../alexa/modelo-pt-BR.json'

const resumo = (t: string) => separarItens(t).map(i => [i.nome, i.quantidade, i.unit])

describe('fala', () => {
  test('separa itens, quantidades e medidas', () => {
    assert.deepEqual(resumo('dois leites e pão e 3 quilos de arroz'), [
      ['Leites', 2, 'unidade'], ['Pão', null, 'unidade'], ['Arroz', 3, 'kg'],
    ])
    assert.deepEqual(resumo('uma dúzia de ovos'), [['Ovos', 12, 'unidade']])
    assert.deepEqual(resumo('meia dúzia de ovos'), [['Ovos', 6, 'unidade']])
    assert.deepEqual(resumo('500 gramas de queijo'), [['500 gramas de queijo', null, 'unidade']])
    assert.deepEqual(resumo('2 sacos de lixo'), [['Sacos de lixo', 2, 'unidade']])
    assert.deepEqual(resumo('um quilo e meio de carne'), [['Quilo e meio de carne', null, 'unidade']])
    assert.deepEqual(resumo('uma caixa de leite'), [['Leite', 1, 'caixa']])
  })

  test('tira verbo e nome da lista', () => {
    assert.deepEqual(limparFala('adicionar leite na lista de compras'), { texto: 'leite', destino: 'mercado' })
    assert.deepEqual(limparFala('na lista de mercado café'), { texto: 'café', destino: 'mercado' })
    assert.deepEqual(limparFala('um fone na minha lista de desejos'), { texto: 'um fone', destino: 'wishlist' })
    assert.deepEqual(limparFala('bota de chuva'), { texto: 'bota de chuva', destino: null })
    assert.deepEqual(limparFala('pão de queijo'), { texto: 'pão de queijo', destino: null })
  })

  test('encerramento não engole itens', () => {
    for (const t of ['não', 'só isso', 'nada mais', 'não obrigado', 'pronto']) assert.ok(ehEncerramento(t), t)
    for (const t of ['nata', 'sopa pronta', 'pão']) assert.ok(!ehEncerramento(t), t)
    assert.equal(chaveItem('Leites'), chaveItem('leite'))
  })
})

const falaDe = (r: RespostaAlexa) => (r.response.outputSpeech as { text: string }).text
const pedir = (name: string, slots: Record<string, string> = {}, nova = true) => ({
  session: { new: nova },
  request: {
    type: 'IntentRequest',
    intent: { name, slots: Object.fromEntries(Object.entries(slots).map(([k, value]) => [k, { value }])) },
  },
})

describe('skill', () => {
  const item = (nome: string, extra: Linha = {}): Linha =>
    ({ id: nome, nome, quantidade: 1, unit: 'unidade', comprado: false, ...extra })

  test('adiciona novos, atualiza quantidade e não duplica', async () => {
    const { cliente, tabelas } = criarPostgrestFalso({
      lista_mercado_itens: [item('Leite'), item('Café'), item('Sal', { comprado: true, quantidade: 5 })],
    })
    const avisos: Avisos = {}
    const r = await responder(cliente, pedir('AdicionarMercadoIntent', { itens: 'três leites e café e sal e arroz' }), avisos)
    assert.equal(
      falaDe(r),
      'Coloquei arroz e sal na lista de compras. Mudei a quantidade: 3 leite. Já estava na lista: café.'
    )
    assert.equal(r.response.shouldEndSession, true)
    const t = Object.fromEntries(tabelas.lista_mercado_itens.map(i => [i.nome, [i.quantidade, i.comprado]]))
    assert.deepEqual(t, { Leite: [3, false], 'Café': [1, false], Sal: [1, false], Arroz: [1, false] })
    assert.deepEqual(avisos.mercado?.map(i => i.nome), ['Arroz', 'Sal', 'Leite'])
  })

  test('com a skill aberta, continua pedindo itens até "não"', async () => {
    const { cliente, tabelas } = criarPostgrestFalso({ lista_mercado_itens: [] })
    const r = await responder(cliente, pedir('AdicionarMercadoIntent', { itens: 'feijão' }, false))
    assert.equal(r.response.shouldEndSession, false)
    assert.equal((r.response.directives as { slotToElicit: string }[])[0].slotToElicit, 'itens')
    const fim = await responder(cliente, pedir('AdicionarMercadoIntent', { itens: 'não' }, false))
    assert.equal(fim.response.shouldEndSession, true)
    assert.equal(tabelas.lista_mercado_itens.length, 1)
  })

  test('wishlist: grava como conjunto, sem duplicar, mesmo vinda do intent do mercado', async () => {
    const { cliente, tabelas } = criarPostgrestFalso({ wishlist_items: [], lista_mercado_itens: [] })
    const fala = { itens: 'um fone novo na lista de desejos' }
    await responder(cliente, pedir('AdicionarMercadoIntent', fala))
    const r = await responder(cliente, pedir('AdicionarMercadoIntent', fala))
    assert.match(falaDe(r), /já está/)
    assert.equal(tabelas.lista_mercado_itens.length, 0)
    assert.equal(tabelas.wishlist_items.length, 1)
    assert.equal(tabelas.wishlist_items[0].nome, 'Fone novo')
    assert.equal(tabelas.wishlist_items[0].criado_por, 'conjunto')
  })

  test('consulta: só pendentes', async () => {
    const { cliente } = criarPostgrestFalso({
      lista_mercado_itens: [item('Arroz', { quantidade: 2, unit: 'kg' }), item('Sal', { comprado: true })],
      wishlist_items: [{ id: 'w', nome: 'Fone', realizado: false }, { id: 'x', nome: 'TV', realizado: true }],
    })
    assert.equal(falaDe(await responder(cliente, pedir('ListarMercadoIntent'))), 'Tem 1 item na lista de compras: 2 quilos de arroz.')
    assert.equal(falaDe(await responder(cliente, pedir('ListarWishlistIntent'))), 'Tem 1 item na lista de desejos: Fone.')
    assert.match(falaDe(await responder(cliente, pedir('VerificarItemIntent', { item: 'arroz' }))), /^Sim/)
    assert.match(falaDe(await responder(cliente, pedir('VerificarItemIntent', { item: 'sal' }))), /^Não/)
  })

  test('falha do banco vira fala, não erro', async () => {
    const { cliente } = criarPostgrestFalso()
    cliente.from = () => { throw new Error('fora do ar') }
    assert.match(falaDe(await responder(cliente, pedir('ListarMercadoIntent'))), /Não consegui/)
  })

  test('todo intent próprio do modelo é tratado, e SearchQuery tem frase em volta', async () => {
    const { cliente } = criarPostgrestFalso()
    const amostras: string[] = []
    for (const i of modelo.interactionModel.languageModel.intents) {
      amostras.push(...i.samples)
      if (i.name.startsWith('AMAZON.')) continue
      assert.doesNotMatch(falaDe(await responder(cliente, pedir(i.name))), /^Não entendi\. /, i.name)
    }
    assert.ok(amostras.every(a => !/^\{\w+\}$/.test(a)))
    assert.equal(new Set(amostras).size, amostras.length, 'frases repetidas')
  })
})

describe('verificação da origem', () => {
  let dir = ''
  let raiz = ''
  let pem = ''
  let chave = ''
  const fetchOriginal = globalThis.fetch

  // Certificados de teste gerados na hora: nenhuma chave privada no repositório.
  function emitir(host: string): string {
    const f = (n: string) => join(dir, n)
    const ssl = (...args: string[]) => execFileSync('openssl', args, { stdio: 'pipe' })
    ssl('req', '-new', '-newkey', 'rsa:2048', '-nodes', '-keyout', f('k.pem'), '-out', f('r.csr'), '-subj', '/CN=teste')
    writeFileSync(f('ext'), `subjectAltName=DNS:${host}`)
    ssl('x509', '-req', '-in', f('r.csr'), '-CA', f('ca.pem'), '-CAkey', f('ca.key'), '-CAcreateserial',
      '-days', '2', '-extfile', f('ext'), '-out', f('c.pem'))
    return readFileSync(f('c.pem'), 'utf8')
  }

  before(() => {
    dir = mkdtempSync(join(tmpdir(), 'alexa-'))
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=Raiz',
      '-addext', 'basicConstraints=critical,CA:TRUE', '-keyout', join(dir, 'ca.key'), '-out', join(dir, 'ca.pem')], { stdio: 'pipe' })
    raiz = readFileSync(join(dir, 'ca.pem'), 'utf8')
    pem = emitir('echo-api.amazon.com')
    chave = readFileSync(join(dir, 'k.pem'), 'utf8')
  })
  after(() => {
    globalThis.fetch = fetchOriginal
    rmSync(dir, { recursive: true, force: true })
  })

  test('URL do certificado', () => {
    for (const u of [
      'https://s3.amazonaws.com/echo.api/echo-api-cert.pem',
      'https://s3.amazonaws.com:443/echo.api/echo-api-cert.pem',
      'https://s3.amazonaws.com/echo.api/../echo.api/echo-api-cert.pem',
    ]) assert.ok(urlCertificadoValida(u), u)
    for (const u of [
      null, 'x', 'http://s3.amazonaws.com/echo.api/c.pem', 'https://notamazon.com/echo.api/c.pem',
      'https://s3.amazonaws.com/EcHo.aPi/c.pem', 'https://s3.amazonaws.com:563/echo.api/c.pem',
      'https://s3.amazonaws.com/echo.api/../outro/c.pem', 'https://s3.amazonaws.com@mau.com/echo.api/c.pem',
    ]) assert.equal(urlCertificadoValida(u), null, String(u))
  })

  test('cadeia: raiz, domínio e validade', () => {
    assert.ok(certificadoConfiavel(pem, Date.now(), [raiz]))
    assert.equal(certificadoConfiavel(pem), null, 'raiz desconhecida')
    assert.equal(certificadoConfiavel(pem, Date.now() + 5 * 86_400_000, [raiz]), null, 'vencido')
    assert.equal(certificadoConfiavel(emitir('outro.com'), Date.now(), [raiz]), null, 'outro domínio')
    assert.equal(certificadoConfiavel('lixo', Date.now(), [raiz]), null)
  })

  test('assinatura do corpo', async () => {
    globalThis.fetch = (async () => new Response(pem)) as typeof fetch
    const corpo = Buffer.from('{"a":"ção"}')
    const headers = new Headers({
      signaturecertchainurl: 'https://s3.amazonaws.com/echo.api/teste.pem',
      'signature-256': createSign('RSA-SHA256').update(corpo).sign(chave, 'base64'),
    })
    assert.equal(await assinaturaValida(headers, corpo, { raizes: [raiz] }), true)
    assert.equal(await assinaturaValida(headers, Buffer.from('{"a":"x"}'), { raizes: [raiz] }), false)
    headers.delete('signature-256')
    assert.equal(await assinaturaValida(headers, corpo, { raizes: [raiz] }), false)
  })

  test('horário: 150 s de tolerância', () => {
    const agora = Date.parse('2027-01-02T12:00:00Z')
    assert.ok(horarioValido('2027-01-02T11:58:00Z', agora))
    assert.ok(!horarioValido('2027-01-02T11:57:00Z', agora))
    assert.ok(!horarioValido(undefined, agora))
  })
})
