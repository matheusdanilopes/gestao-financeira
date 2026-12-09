import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ehOFX, parseOFX, processarExtrato, processarCSV } from '@/lib/csvparser'
import { extrairFaturaDoArquivo } from '@/lib/faturaArquivo'

const OFX_NUBANK = `OFXHEADER:100
DATA:OFXSGML
VERSION:102
CHARSET:1252
<OFX>
<CREDITCARDMSGSRSV1><CCSTMTTRNRS><CCSTMTRS>
<BANKTRANLIST>
<DTSTART>20261124000000[-3:BRT]</DTSTART>
<STMTTRN>
<TRNTYPE>DEBIT</TRNTYPE>
<DTPOSTED>20261209000000[-3:BRT]</DTPOSTED>
<TRNAMT>-69.95</TRNAMT>
<FITID>a</FITID>
<MEMO>Lojas Renner Fl - Parcela 1/2</MEMO>
</STMTTRN>
<STMTTRN>
<TRNTYPE>CREDIT</TRNTYPE>
<DTPOSTED>20261125000000[-3:BRT]</DTPOSTED>
<TRNAMT>8884.77</TRNAMT>
<FITID>b</FITID>
<MEMO>Pagamento recebido</MEMO>
</STMTTRN>
<STMTTRN>
<TRNTYPE>CREDIT</TRNTYPE>
<DTPOSTED>20261126000000[-3:BRT]</DTPOSTED>
<TRNAMT>25.00</TRNAMT>
<FITID>c</FITID>
<MEMO>Estorno de &quot;Loja X&quot; &amp; cia</MEMO>
</STMTTRN>
</BANKTRANLIST>
</CCSTMTRS></CCSTMTTRNRS></CREDITCARDMSGSRSV1>
</OFX>`

test('detecta OFX e não confunde com CSV', () => {
  assert.ok(ehOFX(OFX_NUBANK))
  assert.ok(ehOFX('<?xml version="1.0"?>\n<?OFX OFXHEADER="200"?>\n<OFX></OFX>'))
  assert.ok(!ehOFX('date,title,amount\n2026-12-09,Compra,10.00'))
})

test('inverte o sinal do OFX (compra positiva) e lê tags SGML', () => {
  assert.deepEqual(parseOFX(OFX_NUBANK), [
    { date: '2026-12-09', title: 'Lojas Renner Fl - Parcela 1/2', amount: 69.95 },
    { date: '2026-11-25', title: 'Pagamento recebido', amount: -8884.77 },
    { date: '2026-11-26', title: 'Estorno de "Loja X" & cia', amount: -25 },
  ])
})

test('OFX gera as mesmas transações (e hashes) que o CSV equivalente', () => {
  const doOFX = processarExtrato(OFX_NUBANK, 10, 0, 'nubank')
  const doCSV = processarCSV(
    'date,title,amount\n2026-12-09,Lojas Renner Fl - Parcela 1/2,69.95\n2026-11-25,Pagamento recebido,-8884.77\n2026-11-26,"Estorno de ""Loja X"" & cia",-25.00',
    10, 0, 'nubank',
  )
  assert.equal(doOFX.length, 2) // pagamento da fatura ignorado
  assert.deepEqual(doOFX, doCSV)
  assert.equal(doOFX[0].parcela_atual, 1)
  assert.equal(doOFX[0].total_parcelas, 2)
  assert.ok(doOFX[1].is_estorno)
})

test('lê a fatura do nome do arquivo .ofx', () => {
  assert.equal(extrairFaturaDoArquivo('Nubank_2027-01-01.ofx'), '2027-01-01')
})
