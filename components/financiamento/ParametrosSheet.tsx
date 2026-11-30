'use client'

import { useState } from 'react'
import { X } from 'lucide-react'
import { BottomSheet } from '@/components/BottomSheet'
import { formatBRL, formatarMoedaInput, mascaraMoeda, parseMoeda } from '@/lib/format'
import type { ConfigFinanciamento } from '@/lib/financiamento/contrato'
import { INPUT_CLASS, dataBr, pct } from '@/components/imovel/formato'

/** '0,12' → 0.0012 (texto em % → decimal). Vazio/inválido → NaN. */
export function parsePct(texto: string): number {
  const limpo = texto.trim().replace('%', '').replace(',', '.')
  return limpo ? Number(limpo) / 100 : NaN
}

/** 0.0012 → '0,12' (para campos em %). */
export function pctInput(decimal: number, casas = 4): string {
  return String(Number((decimal * 100).toFixed(casas))).replace('.', ',')
}

interface Props {
  config: ConfigFinanciamento
  onClose: () => void
  onSalvo: () => void
}

export default function ParametrosSheet({ config, onClose, onSalvo }: Props) {
  const [tr, setTr] = useState(pctInput(config.trPadraoMensal))
  const [seguro, setSeguro] = useState(formatarMoedaInput(config.seguro))
  const [taxa, setTaxa] = useState(formatarMoedaInput(config.taxaAdministracao))
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)

  async function salvar(close: () => void) {
    const trNum = parsePct(tr)
    const seguroNum = parseMoeda(seguro)
    const taxaNum = parseMoeda(taxa)
    if (!(trNum >= 0) || trNum > 0.05) { setErro('TR inválida (use % ao mês, ex.: 0,12).'); return }
    if (!(seguroNum >= 0) || !(taxaNum >= 0)) { setErro('Informe seguro e taxa.'); return }
    setSalvando(true)
    setErro(null)
    try {
      const res = await fetch('/api/financiamento', {
        method: 'PATCH', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ trPadraoMensal: trNum, seguro: seguroNum, taxaAdministracao: taxaNum }),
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

  const fixos: [string, string][] = [
    ['Credor', config.credor],
    ['Contrato', config.contrato],
    ['Valor financiado', formatBRL(config.valorFinanciado)],
    ['Prazo contratado', `${config.prazoMeses} meses`],
    ['Juros nominais', `${pct(config.jurosAA)} a.a. (${pct(config.jurosAA / 12, 4)} a.m.)`],
    ['Sistema', 'PRICE · saldo corrigido pela TR'],
    ['Vencimento', `dia ${config.diaVencimento}`],
    ['Ponto de partida', `prestação ${config.ancora.numero} (${dataBr(config.ancora.vencimento)}) · saldo ${formatBRL(config.ancora.saldoApos)}`],
  ]

  return (
    <BottomSheet onClose={onClose} sheetClassName="max-h-[90vh] overflow-y-auto md:max-w-lg md:mx-auto">
      {close => (
        <div className="p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
          <div className="flex items-start justify-between gap-3 mb-4">
            <div>
              <p className="text-xs text-gray-500 dark:text-gray-400">{config.descricao}</p>
              <h3 className="text-lg font-bold text-gray-900 dark:text-white">Dados do financiamento</h3>
            </div>
            <button onClick={close} aria-label="Fechar" className="tap-scale p-2 -m-2 text-gray-400">
              <X className="w-5 h-5" />
            </button>
          </div>

          <dl className="rounded-2xl bg-gray-50 dark:bg-gray-800/60 p-3 space-y-1.5 mb-4">
            {fixos.map(([k, v]) => (
              <div key={k} className="flex justify-between gap-3 text-xs">
                <dt className="text-gray-500 dark:text-gray-400 shrink-0">{k}</dt>
                <dd className="text-gray-800 dark:text-gray-100 font-medium text-right">{v}</dd>
              </div>
            ))}
          </dl>

          <p className="text-xs font-semibold text-gray-600 dark:text-gray-300 mb-2">Parâmetros da projeção</p>
          <div className="grid grid-cols-3 gap-2">
            <label className="block">
              <span className="text-[11px] text-gray-500 dark:text-gray-400">TR padrão (% a.m.)</span>
              <input inputMode="decimal" value={tr} onChange={e => setTr(e.target.value)} className={`${INPUT_CLASS} mt-1`} placeholder="0,12" />
            </label>
            <label className="block">
              <span className="text-[11px] text-gray-500 dark:text-gray-400">Seguro (R$)</span>
              <input inputMode="numeric" value={seguro} onChange={e => setSeguro(mascaraMoeda(e.target.value))} className={`${INPUT_CLASS} mt-1`} />
            </label>
            <label className="block">
              <span className="text-[11px] text-gray-500 dark:text-gray-400">Taxa adm. (R$)</span>
              <input inputMode="numeric" value={taxa} onChange={e => setTaxa(mascaraMoeda(e.target.value))} className={`${INPUT_CLASS} mt-1`} />
            </label>
          </div>
          <p className="text-[11px] text-gray-400 dark:text-gray-500 mt-2">
            A TR padrão vale para os meses sem TR informada (a TR real de cada mês é informada na própria prestação, em “Valores do extrato”).
            O seguro é o da próxima prestação; na projeção ele acompanha o saldo devedor.
          </p>

          {erro && <p className="mt-3 text-xs text-red-600">{erro}</p>}

          <button
            onClick={() => salvar(close)}
            disabled={salvando}
            className="tap-scale w-full mt-5 py-3 rounded-2xl text-sm font-semibold text-white bg-primary-600 disabled:opacity-50"
          >
            {salvando ? 'Salvando…' : 'Salvar parâmetros'}
          </button>
        </div>
      )}
    </BottomSheet>
  )
}
