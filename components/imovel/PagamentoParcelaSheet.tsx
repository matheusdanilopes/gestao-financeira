'use client'

import { useConfirmar } from '@/components/ConfirmSheet'
import { useState } from 'react'
import { RotateCcw, X } from 'lucide-react'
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
  const confirmar = useConfirmar()
  const pag = parcela.pagamento
  const hoje = hojeIso()
  const [data, setData] = useState(pag?.dataPagamento ?? (parcela.vencimentoEfetivo < hoje ? parcela.vencimentoEfetivo : hoje))
  const [valor, setValor] = useState(formatarMoedaInput(pag?.valorPago ?? parcela.valorCorrigido))
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)

  const valorNum = parseMoeda(valor)
  const correcaoPrevista = parcela.valorCorrigido - parcela.valor
  const correcaoDigitada = valorNum > 0 ? valorNum - parcela.valor : null
  const nomeDespesa = despesa?.item ?? nomeDespesaPara(parcela)
  const mesDespesa = mesCurto((despesa?.mes_referencia ?? mesReferenciaPara(parcela.vencimento)).slice(0, 7))

  async function salvar(close: () => void) {
    setErro(null)
    if (!(valorNum > 0)) { setErro(pag ? 'Informe o valor pago.' : 'Informe o valor do boleto.'); return }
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
    if (!(await confirmar({ titulo: `Desfazer o pagamento de ${parcela.rotulo}?`, descricao: `A despesa “${nomeDespesa}” volta a ficar em aberto.`, botao: 'Desfazer', tom: 'alerta', icone: RotateCcw }))) return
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

          <div className="rounded-2xl bg-gray-50 dark:bg-gray-800/60 p-4 mb-4">
            <p className="text-xs text-gray-500 dark:text-gray-400">
              {pag ? 'Valor pago' : parcela.projetado ? 'Valor previsto do boleto (estimativa)' : 'Valor previsto do boleto'}
            </p>
            <p className="text-2xl font-bold text-gray-900 dark:text-white">
              {formatBRL(pag ? pag.valorPago : parcela.valorCorrigido)}
            </p>
            {parcela.corrigida ? (
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                {formatBRL(parcela.valor)} do contrato + {formatBRL((pag ? pag.valorPago : parcela.valorCorrigido) - parcela.valor)} de correção
              </p>
            ) : (
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">Sem correção (valor fixo do contrato)</p>
            )}
            {pag && <p className="text-xs text-emerald-600 dark:text-emerald-400 mt-1">Pago em {dataBr(pag.dataPagamento)}</p>}
          </div>

          <div className="space-y-3">
            <label className="block">
              <span className="text-xs font-semibold text-gray-600 dark:text-gray-300">{pag ? 'Valor pago (R$)' : 'Valor do boleto (R$)'}</span>
              <input inputMode="numeric" value={valor} onChange={e => setValor(mascaraMoeda(e.target.value))} className={`${INPUT_CLASS} mt-1`} placeholder="0,00" />
              {parcela.corrigida && correcaoDigitada !== null && Math.abs(correcaoDigitada - correcaoPrevista) >= 0.01 && (
                <span className="block text-xs text-gray-500 dark:text-gray-400 mt-1">
                  Correção neste valor: {formatBRL(correcaoDigitada)} ({pct(correcaoDigitada / parcela.valor)})
                </span>
              )}
            </label>
            <label className="block">
              <span className="text-xs font-semibold text-gray-600 dark:text-gray-300">{pag ? 'Data do pagamento' : 'Data de pagamento'}</span>
              <input type="date" value={data} onChange={e => setData(e.target.value)} className={`${INPUT_CLASS} mt-1`} />
            </label>
          </div>

          <p className="text-xs text-gray-400 dark:text-gray-500 mt-3">
            {despesa
              ? <>{pag ? 'Baixa feita' : 'Ao confirmar, a baixa é feita'} na despesa <b>{despesa.item}</b> de {mesDespesa} em Finanças → Despesas.</>
              : <>Ao confirmar, será criada a despesa <b>{nomeDespesa}</b> em {mesDespesa}, já com a baixa.</>}
          </p>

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
