'use client'

import { useConfirmar } from '@/components/ConfirmSheet'
import { useState } from 'react'
import { RotateCcw, X } from 'lucide-react'
import { BottomSheet } from '@/components/BottomSheet'
import { formatBRL, formatarMoedaInput, mascaraMoeda, parseMoeda } from '@/lib/format'
import { log } from '@/lib/logger'
import { NOME_DESPESA_MONTICELLO, mesReferenciaPara } from '@/lib/financiamento/despesas'
import type { PrestacaoTela } from '@/lib/financiamento/useFinanciamento'
import { INPUT_CLASS, dataBr, hojeIso, mesCurto, pct } from '@/components/imovel/formato'

interface Props {
  prestacao: PrestacaoTela
  onClose: () => void
  onSalvo: () => void
}

export default function PrestacaoSheet({ prestacao: p, onClose, onSalvo }: Props) {
  const confirmar = useConfirmar()
  const hoje = hojeIso()
  const pag = p.pagamento
  const pagoNaDespesa = pag?.fonte === 'despesa'
  const [data, setData] = useState(pagoNaDespesa ? pag.data : (p.vencimento < hoje ? p.vencimento : hoje))
  const [valor, setValor] = useState(formatarMoedaInput(pagoNaDespesa ? pag.valor : p.aPagar))
  const [fgts, setFgts] = useState(formatarMoedaInput(p.fgts?.valor ?? 0))
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)

  const despesaNome = p.despesa?.item ?? NOME_DESPESA_MONTICELLO
  const mesDespesa = mesCurto((p.despesa?.mes_referencia ?? mesReferenciaPara(p.vencimento)).slice(0, 7))

  async function chamar(url: string, init: RequestInit, falha: string) {
    const res = await fetch(url, { credentials: 'include', ...init })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(json.error ?? falha)
    return json
  }

  async function pagar(close: () => void) {
    const v = parseMoeda(valor)
    if (!(v > 0)) { setErro('Informe o valor pago.'); return }
    setSalvando(true); setErro(null)
    try {
      const json = await chamar('/api/financiamento/pagamento', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ numero: p.numero, dataPagamento: data, valorPago: v, valorPrevisto: p.aPagar }),
      }, 'Falha ao salvar')
      if (json.criada) log('inserir', 'planejamento', `Novo item: ${json.item} — ${formatBRL(v)}`, v)
      log('pagar', 'planejamento', `Pago: ${json.item ?? despesaNome} — ${formatBRL(v)}`, v)
      onSalvo(); close()
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Falha ao salvar')
    } finally { setSalvando(false) }
  }

  async function salvarFgts() {
    const v = parseMoeda(fgts)
    if (!(v >= 0)) { setErro('Informe o valor do FGTS.'); return }
    setSalvando(true); setErro(null)
    try {
      await chamar('/api/financiamento/fgts', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ parcela: p.numero, valorFgts: v }),
      }, 'Falha ao salvar o FGTS')
      log('editar', 'financiamento', `FGTS da prestação ${p.numero}: ${formatBRL(v)}`, v)
      if (!pagoNaDespesa) setValor(formatarMoedaInput(Math.max(0, Math.round((p.parcela - v) * 100) / 100)))
      onSalvo()
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Falha ao salvar o FGTS')
    } finally { setSalvando(false) }
  }

  async function desfazer(close: () => void) {
    if (!(await confirmar({ titulo: `Desfazer o pagamento da prestação ${p.numero}?`, descricao: `A despesa “${despesaNome}” volta a ficar em aberto.`, botao: 'Desfazer', tom: 'alerta', icone: RotateCcw }))) return
    setSalvando(true); setErro(null)
    try {
      const json = await chamar(`/api/financiamento/pagamento?numero=${p.numero}`, { method: 'DELETE' }, 'Falha ao desfazer')
      log('editar', 'planejamento', `Pagamento desfeito: ${json.item ?? despesaNome}`)
      onSalvo(); close()
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Falha ao desfazer')
    } finally { setSalvando(false) }
  }



  const linhas: [string, string][] = [
    ['Saldo antes', formatBRL(p.saldoInicial)],
    [`Correção TR (${pct(p.tr, 3)})`, `+ ${formatBRL(p.correcao)}`],
    ['Juros', formatBRL(p.juros)],
    ['Amortização', formatBRL(p.amortizacao)],
    ['Seguro', formatBRL(p.seguro)],
    ['Taxa de administração', formatBRL(p.taxa)],
    ...(p.fgts ? [
      ['Parcela', formatBRL(p.parcela)],
      ['FGTS usado', `− ${formatBRL(p.fgts.valor)}`],
      ['A pagar', formatBRL(p.aPagar)],
    ] as [string, string][] : []),
    ...(p.extra > 0 ? [['Amortização extra', `− ${formatBRL(p.extra)}`] as [string, string]] : []),
    ['Saldo após', formatBRL(p.saldoFinal)],
  ]
  const origemValores = p.realizada
    ? (p.estimado ? 'Juros, amortização e saldo estimados a partir do extrato' : 'Valores do extrato')
    : p.oficial ? 'Valores do extrato' : 'Valores projetados pelo app'

  return (
    <BottomSheet onClose={onClose} sheetClassName="max-h-[90vh] overflow-y-auto md:max-w-lg md:mx-auto">
      {close => (
        <div className="p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
          <div className="flex items-start justify-between gap-3 mb-4">
            <div>
              <p className="text-xs text-gray-500 dark:text-gray-400">Vencimento {dataBr(p.vencimento)}</p>
              <h3 className="text-lg font-bold text-gray-900 dark:text-white">Prestação {p.numero}</h3>
            </div>
            <button onClick={close} aria-label="Fechar" className="tap-scale p-2 -m-2 text-gray-400">
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="rounded-2xl bg-gray-50 dark:bg-gray-800/60 p-4 mb-4">
            <p className="text-xs text-gray-500 dark:text-gray-400">{pag ? 'Valor pago' : 'Valor da prestação'}</p>
            <p className="text-2xl font-bold text-gray-900 dark:text-white">{formatBRL(pag ? pag.valor : (p.fgts ? p.aPagar : p.parcela))}</p>
            {p.fgts && !pag && (
              <p className="text-xs text-violet-600 dark:text-violet-400 mt-0.5">
                A pagar: parcela {formatBRL(p.parcela)} − FGTS {formatBRL(p.fgts.valor)}
              </p>
            )}
            {pag
              ? <p className="text-xs text-emerald-600 dark:text-emerald-400 mt-0.5">Pago em {dataBr(pag.data)} · {pag.fonte === 'despesa' ? 'despesa do app' : 'extrato da Caixa'}</p>
              : <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">{origemValores}</p>}
            <dl className="mt-3 space-y-1">
              {linhas.map(([k, v]) => (
                <div key={k} className="flex justify-between text-xs">
                  <dt className="text-gray-500 dark:text-gray-400">{k}</dt>
                  <dd className="font-medium text-gray-800 dark:text-gray-100">{v}</dd>
                </div>
              ))}
            </dl>
            {pag && <p className="text-xs text-gray-400 dark:text-gray-500 mt-2">{origemValores}</p>}
          </div>


          {p.fgts && (
            <div className="mb-4">
              <p className="text-xs font-semibold text-gray-600 dark:text-gray-300 mb-2">FGTS nesta parcela</p>
              <div className="flex gap-2 items-end">
                <label className="block flex-1">
                  <span className="text-xs text-gray-500 dark:text-gray-400">FGTS usado (R$)</span>
                  <input inputMode="numeric" value={fgts} onChange={e => setFgts(mascaraMoeda(e.target.value))} className={`${INPUT_CLASS} mt-1`} placeholder="0,00" />
                </label>
                <button onClick={salvarFgts} disabled={salvando} className="tap-scale px-4 py-3 rounded-2xl text-sm font-semibold text-violet-700 bg-violet-50 dark:text-violet-300 dark:bg-violet-900/30 disabled:opacity-50">
                  Salvar FGTS
                </button>
              </div>
              <p className="text-xs text-gray-400 dark:text-gray-500 mt-2">
                Não é amortização extra: saldo, juros e amortização não mudam. {p.fgts.observacao ?? ''}
              </p>
            </div>
          )}

          <p className="text-xs font-semibold text-gray-600 dark:text-gray-300 mb-2">Pagamento</p>
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="text-xs text-gray-500 dark:text-gray-400">Valor pago (R$)</span>
              <input inputMode="numeric" value={valor} onChange={e => setValor(mascaraMoeda(e.target.value))} className={`${INPUT_CLASS} mt-1`} placeholder="0,00" />
            </label>
            <label className="block">
              <span className="text-xs text-gray-500 dark:text-gray-400">Data</span>
              <input type="date" value={data} onChange={e => setData(e.target.value)} className={`${INPUT_CLASS} mt-1`} />
            </label>
          </div>
          <p className="text-xs text-gray-400 dark:text-gray-500 mt-2">
            {p.despesa
              ? <>{pagoNaDespesa ? 'Baixa feita' : 'Ao confirmar, a baixa é feita'} na despesa <b>{p.despesa.item}</b> de {mesDespesa} em Finanças → Despesas.</>
              : <>Ao confirmar, será criada a despesa <b>{despesaNome}</b> em {mesDespesa}, já com a baixa.</>}
          </p>
          <div className="flex gap-2 mt-3">
            {pagoNaDespesa && (
              <button onClick={() => desfazer(close)} disabled={salvando} className="tap-scale px-4 py-3 rounded-2xl text-sm font-semibold text-red-600 bg-red-50 dark:bg-red-900/20 disabled:opacity-50">
                Desfazer
              </button>
            )}
            <button onClick={() => pagar(close)} disabled={salvando} className="tap-scale flex-1 py-3 rounded-2xl text-sm font-semibold text-white bg-primary-600 disabled:opacity-50">
              {salvando ? 'Salvando…' : pagoNaDespesa ? 'Atualizar pagamento' : 'Pagar despesa'}
            </button>
          </div>


          {erro && <p className="mt-3 text-xs text-red-600">{erro}</p>}
        </div>
      )}
    </BottomSheet>
  )
}
