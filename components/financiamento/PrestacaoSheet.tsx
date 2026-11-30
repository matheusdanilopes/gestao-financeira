'use client'

import { useState } from 'react'
import { CheckCircle2, ChevronDown, X, XCircle } from 'lucide-react'
import { BottomSheet } from '@/components/BottomSheet'
import { formatBRL, formatarMoedaInput, mascaraMoeda, parseMoeda } from '@/lib/format'
import { log } from '@/lib/logger'
import type { Conferencia } from '@/lib/financiamento/calculo'
import { NOME_DESPESA_MONTICELLO, mesReferenciaPara } from '@/lib/financiamento/despesas'
import type { PrestacaoTela } from '@/lib/financiamento/useFinanciamento'
import { INPUT_CLASS, dataBr, hojeIso, mesCurto, pct } from '@/components/imovel/formato'
import { parsePct, pctInput } from './ParametrosSheet'

interface Props {
  prestacao: PrestacaoTela
  conferencias: Conferencia[]
  onClose: () => void
  onSalvo: () => void
}

type CampoExtrato = 'amortizacaoJuros' | 'juros' | 'amortizacao' | 'seguro' | 'taxa' | 'correcaoMonetaria' | 'valorDevido' | 'valorPago' | 'saldoApos'

const CAMPOS: [CampoExtrato, string][] = [
  ['amortizacaoJuros', 'Amort. + juros'],
  ['juros', 'Juros'],
  ['amortizacao', 'Amortização'],
  ['seguro', 'Seguro'],
  ['taxa', 'Taxa adm.'],
  ['correcaoMonetaria', 'Correção (TR)'],
  ['valorDevido', 'Valor devido'],
  ['valorPago', 'Pago (extrato)'],
  ['saldoApos', 'Saldo após'],
]

export default function PrestacaoSheet({ prestacao: p, conferencias, onClose, onSalvo }: Props) {
  const hoje = hojeIso()
  const pag = p.pagamento
  const pagoNaDespesa = pag?.fonte === 'despesa'
  const [data, setData] = useState(pagoNaDespesa ? pag.data : (p.vencimento < hoje ? p.vencimento : hoje))
  const [valor, setValor] = useState(formatarMoedaInput(pagoNaDespesa ? pag.valor : (p.registrada?.valorDevido ?? p.total)))
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)

  const reg = p.registrada
  const [extratoAberto, setExtratoAberto] = useState(false)
  const [campos, setCampos] = useState<Record<CampoExtrato, string>>(() => {
    const out = {} as Record<CampoExtrato, string>
    for (const [k] of CAMPOS) out[k] = formatarMoedaInput(reg?.[k] ?? null)
    return out
  })
  const [trTexto, setTrTexto] = useState(reg?.trMes != null ? pctInput(reg.trMes) : '')
  const [dataExtrato, setDataExtrato] = useState(reg?.dataPagamento ?? '')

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
        body: JSON.stringify({ numero: p.numero, dataPagamento: data, valorPago: v, valorPrevisto: p.total }),
      }, 'Falha ao salvar')
      if (json.criada) log('inserir', 'planejamento', `Novo item: ${json.item} — ${formatBRL(v)}`, v)
      log('pagar', 'planejamento', `Pago: ${json.item ?? despesaNome} — ${formatBRL(v)}`, v)
      onSalvo(); close()
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Falha ao salvar')
    } finally { setSalvando(false) }
  }

  async function desfazer(close: () => void) {
    if (!confirm(`Desfazer o pagamento da prestação ${p.numero}? A despesa "${despesaNome}" volta a ficar em aberto.`)) return
    setSalvando(true); setErro(null)
    try {
      const json = await chamar(`/api/financiamento/pagamento?numero=${p.numero}`, { method: 'DELETE' }, 'Falha ao desfazer')
      log('editar', 'planejamento', `Pagamento desfeito: ${json.item ?? despesaNome}`)
      onSalvo(); close()
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Falha ao desfazer')
    } finally { setSalvando(false) }
  }

  async function salvarExtrato(close: () => void) {
    const body: Record<string, unknown> = { numero: p.numero, origem: 'extrato', dataPagamento: dataExtrato || null }
    for (const [k] of CAMPOS) {
      const n = parseMoeda(campos[k])
      body[k] = Number.isFinite(n) ? n : null
    }
    const tr = parsePct(trTexto)
    if (trTexto.trim() && !(tr >= 0)) { setErro('TR inválida (use % ao mês).'); return }
    body.trMes = trTexto.trim() ? tr : null
    setSalvando(true); setErro(null)
    try {
      await chamar('/api/financiamento/prestacao', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      }, 'Falha ao salvar')
      onSalvo(); close()
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Falha ao salvar')
    } finally { setSalvando(false) }
  }

  async function limparExtrato(close: () => void) {
    if (!confirm(`Apagar os valores do extrato da prestação ${p.numero}? A projeção volta a calcular este mês.`)) return
    setSalvando(true); setErro(null)
    try {
      await chamar(`/api/financiamento/prestacao?numero=${p.numero}`, { method: 'DELETE' }, 'Falha ao apagar')
      onSalvo(); close()
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Falha ao apagar')
    } finally { setSalvando(false) }
  }

  const linhas: [string, string][] = [
    ['Saldo antes', formatBRL(p.saldoInicial)],
    [`Correção TR (${pct(p.tr, 3)})`, `+ ${formatBRL(p.correcao)}`],
    ['Juros', formatBRL(p.juros)],
    ['Amortização', formatBRL(p.amortizacao)],
    ['Seguro', formatBRL(p.seguro)],
    ['Taxa de administração', formatBRL(p.taxa)],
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
            <p className="text-[11px] text-gray-500 dark:text-gray-400">{pag ? 'Valor pago' : 'Valor da prestação'}</p>
            <p className="text-2xl font-bold text-gray-900 dark:text-white">{formatBRL(pag ? pag.valor : (reg?.valorDevido ?? p.total))}</p>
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
            {pag && <p className="text-[10px] text-gray-400 dark:text-gray-500 mt-2">{origemValores}</p>}
          </div>

          {conferencias.length > 0 && (
            <div className="mb-4 space-y-1.5">
              <p className="text-xs font-semibold text-gray-600 dark:text-gray-300">Conferência com o extrato</p>
              {conferencias.map(c => <LinhaConferencia key={c.id} c={c} />)}
            </div>
          )}

          <p className="text-xs font-semibold text-gray-600 dark:text-gray-300 mb-2">Pagamento</p>
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="text-[11px] text-gray-500 dark:text-gray-400">Valor pago (R$)</span>
              <input inputMode="numeric" value={valor} onChange={e => setValor(mascaraMoeda(e.target.value))} className={`${INPUT_CLASS} mt-1`} placeholder="0,00" />
            </label>
            <label className="block">
              <span className="text-[11px] text-gray-500 dark:text-gray-400">Data</span>
              <input type="date" value={data} onChange={e => setData(e.target.value)} className={`${INPUT_CLASS} mt-1`} />
            </label>
          </div>
          <p className="text-[11px] text-gray-400 dark:text-gray-500 mt-2">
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

          <button
            onClick={() => setExtratoAberto(v => !v)}
            className="tap-scale w-full mt-5 flex items-center justify-between rounded-2xl border border-gray-100 dark:border-gray-800 px-3 py-2.5 text-left"
            aria-expanded={extratoAberto}
          >
            <span className="text-xs font-semibold text-gray-700 dark:text-gray-200">
              Valores do extrato da Caixa {reg ? '' : '(não informados)'}
            </span>
            <ChevronDown className={`w-4 h-4 text-gray-400 transition-transform ${extratoAberto ? 'rotate-180' : ''}`} />
          </button>

          {extratoAberto && (
            <div className="mt-3">
              <div className="grid grid-cols-2 gap-2">
                {CAMPOS.map(([k, rotulo]) => (
                  <label key={k} className="block">
                    <span className="text-[11px] text-gray-500 dark:text-gray-400">{rotulo}</span>
                    <input
                      inputMode="numeric"
                      value={campos[k]}
                      onChange={e => setCampos(c => ({ ...c, [k]: mascaraMoeda(e.target.value) }))}
                      className={`${INPUT_CLASS} mt-1`}
                      placeholder="—"
                    />
                  </label>
                ))}
                <label className="block">
                  <span className="text-[11px] text-gray-500 dark:text-gray-400">TR do mês (%)</span>
                  <input inputMode="decimal" value={trTexto} onChange={e => setTrTexto(e.target.value)} className={`${INPUT_CLASS} mt-1`} placeholder={pctInput(p.tr)} />
                </label>
                <label className="block col-span-2">
                  <span className="text-[11px] text-gray-500 dark:text-gray-400">Data do pagamento (extrato)</span>
                  <input type="date" value={dataExtrato} onChange={e => setDataExtrato(e.target.value)} className={`${INPUT_CLASS} mt-1`} />
                </label>
              </div>
              <p className="text-[11px] text-gray-400 dark:text-gray-500 mt-2">
                Copie do Demonstrativo de Evolução ou do app Habitação. Com o saldo após informado, esta prestação vira o novo ponto de partida da projeção.
              </p>
              <div className="flex gap-2 mt-3">
                {reg && (
                  <button onClick={() => limparExtrato(close)} disabled={salvando} className="tap-scale px-4 py-3 rounded-2xl text-sm font-semibold text-red-600 bg-red-50 dark:bg-red-900/20 disabled:opacity-50">
                    Apagar
                  </button>
                )}
                <button onClick={() => salvarExtrato(close)} disabled={salvando} className="tap-scale flex-1 py-3 rounded-2xl text-sm font-semibold text-primary-700 dark:text-primary-300 bg-primary-50 dark:bg-primary-900/30 disabled:opacity-50">
                  {salvando ? 'Salvando…' : 'Salvar valores do extrato'}
                </button>
              </div>
            </div>
          )}

          {erro && <p className="mt-3 text-xs text-red-600">{erro}</p>}
        </div>
      )}
    </BottomSheet>
  )
}

export function LinhaConferencia({ c }: { c: Conferencia }) {
  const Icon = c.ok ? CheckCircle2 : XCircle
  return (
    <div className={`flex items-start gap-2 rounded-xl px-2.5 py-2 ${c.ok ? 'bg-emerald-50/60 dark:bg-emerald-900/10' : 'bg-rose-50 dark:bg-rose-900/20'}`}>
      <Icon className={`w-4 h-4 shrink-0 mt-0.5 ${c.ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`} />
      <div className="flex-1 min-w-0">
        <p className="text-[11px] font-semibold text-gray-700 dark:text-gray-200">{c.rotulo}</p>
        <p className="text-[10px] text-gray-500 dark:text-gray-400">
          calculado {formatBRL(c.calculado)} · oficial {formatBRL(c.oficial)}
        </p>
      </div>
      <span className={`text-[11px] font-bold ${c.ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
        {c.diferenca === 0 ? 'ok' : `${c.diferenca > 0 ? '+' : ''}${formatBRL(c.diferenca)}`}
      </span>
    </div>
  )
}
