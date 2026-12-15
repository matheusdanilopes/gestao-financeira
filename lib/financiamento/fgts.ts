/**
 * FGTS usado para pagar prestações (tabela `financiamento_fgts_parcelas`).
 *
 * Não é amortização extra: saldo, juros e amortização seguem a tabela. O FGTS
 * só reduz o que sai do bolso: A pagar = parcela − FGTS.
 */

const round2 = (v: number) => Math.round(v * 100) / 100

export interface FgtsParcela {
  parcela: number
  /** 'YYYY-MM' do vencimento. */
  mes: string
  valor: number
  observacao: string | null
}

export function fgtsDaLinha(row: Record<string, unknown>): FgtsParcela {
  return {
    parcela: Number(row.parcela_num),
    mes: String(row.mes ?? '').slice(0, 7),
    valor: Number(row.valor_fgts) || 0,
    observacao: (row.observacao as string | null) ?? null,
  }
}

/** Parcela → FGTS (só valores positivos). */
export function fgtsPorParcela(lista: FgtsParcela[]): Map<number, number> {
  const out = new Map<number, number>()
  for (const f of lista) if (f.valor > 0) out.set(f.parcela, f.valor)
  return out
}

/** Valor que sai do bolso: parcela − FGTS, nunca negativo. */
export function valorAPagar(parcela: number, fgts: number): number {
  return round2(Math.max(0, parcela - fgts))
}
