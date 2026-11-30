'use client'

import { useState } from 'react'
import { X } from 'lucide-react'
import { BottomSheet } from '@/components/BottomSheet'
import { formatBRL, formatarMoedaInput, mascaraMoeda, parseMoeda } from '@/lib/format'
import type { ParcelaCalculada } from '@/lib/imovel/correcao'
import { INPUT_CLASS, dataBr, hojeIso, pct } from './formato'

interface Props {
  parcela: ParcelaCalculada
  onClose: () => void
  onSalvo: () => void
}

export default function PagamentoParcelaSheet({ parcela, onClose, onSalvo }: Props) {
  const pag = parcela.pagamento
  const hoje = hojeIso()
  const [data, setData] = useState(pag?.dataPagamento ?? (parcela.vencimentoEfetivo < hoje ? parcela.vencimentoEfetivo : hoje))
  const [valor, setValor] = useState(formatarMoedaInput(pag?.valorPago ?? parcela.valorCorrigido))
  const [encargos, setEncargos] = useState(pag?.valorEncargos ? formatarMoedaInput(pag.valorEncargos) : '')
  const [obs, setObs] = useState(pag?.observacao ?? '')
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)

  const valorNum = parseMoeda(valor)
  const encargosNum = parseMoeda(encargos) || 0
  const liquido = Number.isFinite(valorNum) ? valorNum - encargosNum : NaN
  const fatorBoleto = parcela.corrigida && liquido > 0 ? liquido / parcela.valor : null
  const diferenca = Number.isFinite(liquido) ? liquido - parcela.valorPelosIndices : null

  async function salvar(close: () => void) {
    setErro(null)
    if (!(valorNum > 0)) { setErro('Informe o valor pago.'); return }
    if (encargosNum >= valorNum) { setErro('Encargos não podem ser maiores que o valor pago.'); return }
    setSalvando(true)
    try {
      const res = await fetch('/api/imovel', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ parcelaId: parcela.id, dataPagamento: data, valorPago: valorNum, valorEncargos: encargosNum, observacao: obs }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.error ?? 'Falha ao salvar')
      onSalvo()
      close()
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Falha ao salvar')
    } finally {
      setSalvando(false)
    }
  }

  async function remover(close: () => void) {
    if (!confirm(`Remover o pagamento de ${parcela.rotulo}?`)) return
    setSalvando(true)
    try {
      const res = await fetch(`/api/imovel?parcela=${encodeURIComponent(parcela.id)}`, { method: 'DELETE', credentials: 'include' })
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'Falha ao remover')
      onSalvo()
      close()
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Falha ao remover')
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
            <label className="block">
              <span className="text-xs font-semibold text-gray-600 dark:text-gray-300">Multa/juros por atraso incluídos (R$)</span>
              <input inputMode="numeric" value={encargos} onChange={e => setEncargos(mascaraMoeda(e.target.value))} className={`${INPUT_CLASS} mt-1`} placeholder="0,00" />
              <span className="text-[10px] text-gray-400">Separados para não distorcer a correção usada na projeção.</span>
            </label>
            <label className="block">
              <span className="text-xs font-semibold text-gray-600 dark:text-gray-300">Observação</span>
              <input value={obs} onChange={e => setObs(e.target.value)} className={`${INPUT_CLASS} mt-1`} placeholder="Opcional" maxLength={500} />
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
            {pag && (
              <button
                onClick={() => remover(close)}
                disabled={salvando}
                className="tap-scale px-4 py-3 rounded-2xl text-sm font-semibold text-red-600 bg-red-50 dark:bg-red-900/20 disabled:opacity-50"
              >
                Remover
              </button>
            )}
            <button
              onClick={() => salvar(close)}
              disabled={salvando}
              className="tap-scale flex-1 py-3 rounded-2xl text-sm font-semibold text-white bg-primary-600 disabled:opacity-50"
            >
              {salvando ? 'Salvando…' : pag ? 'Atualizar pagamento' : 'Registrar pagamento'}
            </button>
          </div>
        </div>
      )}
    </BottomSheet>
  )
}
