'use client'

import { useState } from 'react'
import { Receipt, X } from 'lucide-react'
import { BottomSheet } from '@/components/BottomSheet'
import { formatBRL, formatarMoedaInput, mascaraMoeda, parseMoeda } from '@/lib/format'
import { log } from '@/lib/logger'
import type { ParcelaCalculada } from '@/lib/imovel/correcao'
import { mesReferenciaPara, nomeDespesaPara, type DespesaGiardini } from '@/lib/imovel/despesas'
import { INPUT_CLASS, dataBr, hojeIso, mesCurto, pct } from './formato'

interface Props {
  parcela: ParcelaCalculada
  /** Despesa Giardini ligada à parcela (null: será criada ao pagar). */
  despesa: DespesaGiardini | null
  onClose: () => void
  onSalvo: () => void
}

export default function PagamentoParcelaSheet({ parcela, despesa, onClose, onSalvo }: Props) {
  const pag = parcela.pagamento
  const hoje = hojeIso()
  const [data, setData] = useState(pag?.dataPagamento ?? (parcela.vencimentoEfetivo < hoje ? parcela.vencimentoEfetivo : hoje))
  const [valor, setValor] = useState(formatarMoedaInput(pag?.valorPago ?? parcela.valorCorrigido))
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)

  const valorNum = parseMoeda(valor)
  const fatorBoleto = parcela.corrigida && valorNum > 0 ? valorNum / parcela.valor : null
  const diferenca = Number.isFinite(valorNum) ? valorNum - parcela.valorPelosIndices : null
  const nomeDespesa = despesa?.item ?? nomeDespesaPara(parcela)
  const mesDespesa = mesCurto((despesa?.mes_referencia ?? mesReferenciaPara(parcela.vencimento)).slice(0, 7))

  async function salvar(close: () => void) {
    setErro(null)
    if (!(valorNum > 0)) { setErro('Informe o valor pago.'); return }
    setSalvando(true)
    try {
      const res = await fetch('/api/imovel', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ parcelaId: parcela.id, dataPagamento: data, valorPago: valorNum, valorPrevisto: parcela.valorCorrigido }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.error ?? 'Falha ao salvar')
      if (json.criada) log('inserir', 'planejamento', `Novo item: ${json.item} — ${formatBRL(valorNum)}`, valorNum)
      log('pagar', 'planejamento', `Pago: ${json.item ?? nomeDespesa} — ${formatBRL(valorNum)}`, valorNum)
      onSalvo()
      close()
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Falha ao salvar')
    } finally {
      setSalvando(false)
    }
  }

  async function desfazer(close: () => void) {
    if (!confirm(`Desfazer o pagamento de ${parcela.rotulo}? A despesa "${nomeDespesa}" volta a ficar em aberto.`)) return
    setSalvando(true)
    try {
      const res = await fetch(`/api/imovel?parcela=${encodeURIComponent(parcela.id)}`, { method: 'DELETE', credentials: 'include' })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.error ?? 'Falha ao desfazer')
      log('editar', 'planejamento', `Pagamento desfeito: ${json.item ?? nomeDespesa}`)
      onSalvo()
      close()
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Falha ao desfazer')
    } finally {
      setSalvando(false)
    }
  }

  return (
    <BottomSheet onClose={onClose} sheetClassName="max-h-[90vh] overflow-y-auto md:max-w-lg md:mx-auto">
      {close => (
        <div className="p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
          <div className="flex items-start justify-between gap-3 mb-4">
            <div>
              <p className="text-xs text-gray-500 dark:text-gray-400">Vencimento {dataBr(parcela.vencimentoEfetivo)}</p>
              <h3 className="text-lg font-bold text-gray-900 dark:text-white">{parcela.rotulo}</h3>
            </div>
            <button onClick={close} aria-label="Fechar" className="tap-scale p-2 -m-2 text-gray-400">
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="flex items-start gap-2 rounded-2xl bg-gray-50 dark:bg-gray-800/60 p-3 mb-3">
            <Receipt className="w-4 h-4 text-gray-500 shrink-0 mt-0.5" />
            <p className="text-xs text-gray-600 dark:text-gray-300">
              {despesa
                ? <>Pagamento pela despesa <b>{despesa.item}</b> de {mesDespesa} em Finanças → Despesas{despesa.pago ? ' (paga)' : ''}.</>
                : <>Ainda não existe despesa para esta parcela. Ao registrar, será criada a despesa <b>{nomeDespesa}</b> em {mesDespesa}, já paga.</>}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2 mb-4">
            <div className="rounded-2xl bg-gray-50 dark:bg-gray-800/60 p-3">
              <p className="text-[11px] text-gray-500 dark:text-gray-400">Valor nominal</p>
              <p className="text-sm font-bold text-gray-800 dark:text-gray-100">{formatBRL(parcela.valor)}</p>
            </div>
            <div className="rounded-2xl bg-gray-50 dark:bg-gray-800/60 p-3">
              <p className="text-[11px] text-gray-500 dark:text-gray-400">
                {parcela.corrigida ? 'Corrigido pelos índices' : 'Sem correção'}
              </p>
              <p className="text-sm font-bold text-gray-800 dark:text-gray-100">{formatBRL(parcela.valorPelosIndices)}</p>
              {parcela.projetado && <p className="text-[10px] text-gray-400">com índice projetado</p>}
            </div>
          </div>

          <div className="space-y-3">
            <label className="block">
              <span className="text-xs font-semibold text-gray-600 dark:text-gray-300">Data do pagamento</span>
              <input type="date" value={data} onChange={e => setData(e.target.value)} className={`${INPUT_CLASS} mt-1`} />
            </label>
            <label className="block">
              <span className="text-xs font-semibold text-gray-600 dark:text-gray-300">Valor pago no boleto (R$)</span>
              <input inputMode="numeric" value={valor} onChange={e => setValor(mascaraMoeda(e.target.value))} className={`${INPUT_CLASS} mt-1`} placeholder="0,00" />
            </label>
          </div>

          {parcela.corrigida && fatorBoleto !== null && diferenca !== null && (
            <div className="mt-4 rounded-2xl bg-indigo-50 dark:bg-indigo-900/20 p-3 text-xs text-indigo-800 dark:text-indigo-300">
              Correção no boleto: <b>{pct(fatorBoleto - 1)}</b> sobre o nominal.{' '}
              {Math.abs(diferenca) < 0.5
                ? 'Bate com o cálculo pelos índices.'
                : <>Diferença de <b>{formatBRL(diferenca)}</b> em relação ao cálculo pelos índices — as parcelas seguintes passam a usar a correção do boleto.</>}
            </div>
          )}

          {erro && <p className="mt-3 text-xs text-red-600">{erro}</p>}

          <div className="flex gap-2 mt-5">
            {pag && despesa && (
              <button
                onClick={() => desfazer(close)}
                disabled={salvando}
                className="tap-scale px-4 py-3 rounded-2xl text-sm font-semibold text-red-600 bg-red-50 dark:bg-red-900/20 disabled:opacity-50"
              >
                Desfazer
              </button>
            )}
            <button
              onClick={() => salvar(close)}
              disabled={salvando}
              className="tap-scale flex-1 py-3 rounded-2xl text-sm font-semibold text-white bg-primary-600 disabled:opacity-50"
            >
              {salvando ? 'Salvando…' : pag ? 'Atualizar pagamento' : 'Pagar despesa'}
            </button>
          </div>
        </div>
      )}
    </BottomSheet>
  )
}
