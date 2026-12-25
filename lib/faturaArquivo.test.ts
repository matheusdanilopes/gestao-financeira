import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  extrairFaturaDoArquivo, aplicarFaturaDoArquivo, inferirFaturaPelasParcelas, definirFaturaDoArquivo,
} from '@/lib/faturaArquivo'
import { processarExtrato } from '@/lib/csvparser'
import { conciliarLote, conciliarEstornosLote } from '@/lib/conciliacao'
import { criarPostgrestFalso } from './testes/postgrestFalso'
import type { TransacaoNubank } from '@/lib/csvparser'

function t(data_compra: string, projeto_fatura: string): TransacaoNubank {
  return {
    data_compra, projeto_fatura, descricao: 'x', valor: 1, responsavel: 'Matheus', hash_linha: data_compra,
    parcela_atual: null, total_parcelas: null, is_estorno: false,
  }
}

test('lê a fatura do nome do arquivo do NuBank ou de um valor explícito', () => {
  assert.equal(extrairFaturaDoArquivo('Nubank_2027-01-01.csv'), '2027-01-01')
  assert.equal(extrairFaturaDoArquivo('Nubank_2026-12-10.csv'), '2026-12-01')
  assert.equal(extrairFaturaDoArquivo('2027-01'), '2027-01-01')
  assert.equal(extrairFaturaDoArquivo('Nubank_2027-02-01 (1).csv'), '2027-02-01')
  assert.equal(extrairFaturaDoArquivo('Nubank_2027-02-01 (2).ofx'), '2027-02-01')
  assert.equal(extrairFaturaDoArquivo('extrato.csv'), null)
  assert.equal(extrairFaturaDoArquivo(null), null)
})

test('coloca todas as linhas na fatura do arquivo (compras da virada incluídas)', () => {
  const linhas = [t('2026-11-23', '2026-12-01'), t('2026-11-24', '2027-01-01')]
  assert.ok(aplicarFaturaDoArquivo(linhas, '2027-01-01'))
  assert.deepEqual(linhas.map(l => l.projeto_fatura), ['2027-01-01', '2027-01-01'])
})

test('ignora a fatura do arquivo se ela não bate com as datas (ex.: data de exportação)', () => {
  const linhas = [t('2026-08-10', '2026-09-01'), t('2026-11-20', '2026-12-01')]
  assert.ok(!aplicarFaturaDoArquivo(linhas, '2027-01-01'))
  assert.deepEqual(linhas.map(l => l.projeto_fatura), ['2026-09-01', '2026-12-01'])
})

// Virada real de dez/2026: compras de 24/12 cobradas em fevereiro com a data original.
type Linha = [data: string, descricao: string, valor: number]
const VIRADA: Linha[] = [
  ['2026-12-24', 'Pilates Conce', 210],
  ['2026-12-24', 'Estorno de "Loja Azul" (x)', -50],
  ['2026-12-25', 'Genko Mulher - Parcela 8/10', 32],
]
const csv = (l: Linha[]) => ['date,title,amount', ...l.map(([d, t, v]) => `${d},"${t.replace(/"/g, '""')}",${v}`)].join('\n')
const ofx = (l: Linha[]) => 'OFXHEADER:100\n<OFX><BANKTRANLIST>' + l.map(([d, t, v]) =>
  `<STMTTRN><DTPOSTED>${d.replace(/-/g, '')}000000[-3:BRT]<TRNAMT>${-v}<MEMO>${t}</STMTTRN>`).join('') + '</BANKTRANLIST></OFX>'
const inferir = (l: Linha[], vencimento = 1) => inferirFaturaPelasParcelas(processarExtrato(csv(l), vencimento), vencimento)

for (const [formato, gerar] of [['CSV', csv], ['OFX', ofx]] as const) {
  test(`${formato} sem fatura: compra e estorno da véspera vão para a fatura das parcelas`, async () => {
    const { cliente, tabelas } = criarPostgrestFalso({ transacoes_nubank: [], notificacoes: [] })
    const importar = async (linhas: Linha[]) => {
      const lote = processarExtrato(gerar(linhas), 1)
      const faturaAutoritativa = definirFaturaDoArquivo(lote, null, 1)
      await conciliarLote(cliente, lote.filter(x => !x.is_estorno), 'api', { faturaAutoritativa })
      await conciliarEstornosLote(cliente, lote.filter(x => x.is_estorno), { faturaAutoritativa })
    }
    const faturas = () => tabelas.transacoes_nubank.map(x => x.projeto_fatura)

    await importar(VIRADA.slice(0, 2))
    assert.deepEqual(faturas(), ['2027-01-01', '2027-01-01'])
    await importar(VIRADA)
    assert.deepEqual(faturas(), ['2027-02-01', '2027-02-01', '2027-02-01'])
    await importar(VIRADA)
    assert.equal(tabelas.transacoes_nubank.length, 3)
  })
}

test('infere mesmo se a fatura abrir até 3 dias antes ou depois do estimado', () => {
  for (const dia of ['22', '24', '25', '28']) {
    assert.equal(inferir([[`2026-12-${dia}`, 'Loja - Parcela 2/3', 10], ['2027-01-15', 'Outra', 5]]), '2027-02-01', dia)
  }
})

test('não infere sem parcela em andamento, fora da virada ou com mais de uma fatura', () => {
  assert.equal(inferir([['2026-12-24', 'A', 10], ['2026-12-25', 'Loja - Parcela 1/3', 10]]), null)
  assert.equal(inferir([['2026-12-10', 'Loja - Parcela 2/3', 10]]), null)
  assert.equal(inferir([['2026-11-24', 'Loja - Parcela 2/3', 10], ['2026-12-25', 'Loja - Parcela 3/3', 10]]), null)
  assert.equal(inferir([['2026-12-10', 'Compra do ciclo anterior', 10], ['2026-12-25', 'Loja - Parcela 3/3', 10]]), null)
})

test('a fatura indicada pelo arquivo tem prioridade sobre a inferida', () => {
  const lote = processarExtrato(csv(VIRADA), 1)
  assert.ok(definirFaturaDoArquivo(lote, '2027-01-01', 1))
  assert.ok(lote.every(x => x.projeto_fatura === '2027-01-01'))
})
