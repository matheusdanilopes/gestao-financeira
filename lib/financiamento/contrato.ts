/**
 * Financiamento do Residencial Monticello (apto 605, bloco 01, Maringá) —
 * Caixa Econômica Federal, SFH, sistema PRICE com saldo corrigido pela TR.
 *
 * Estes são os valores de fábrica. Os parâmetros editáveis (TR padrão, seguro,
 * taxa, meta e fontes) ficam na tabela `financiamento` e sobrescrevem estes.
 */

export type FonteAporte = 'fgts' | 'fgts_esposa' | 'reserva' | 'outro'

export const FONTE_LABEL: Record<FonteAporte, string> = {
  fgts: 'FGTS (Matheus)',
  fgts_esposa: 'FGTS (esposa)',
  reserva: 'Reserva',
  outro: 'Outro',
}

export interface FontesMeta {
  /** Saldo de FGTS disponível para amortizar (sem o saque-aniversário). */
  fgtsSaldo: number
  /** 'YYYY-MM' do último uso do FGTS em amortização (null = nunca usou). */
  fgtsUltimoUso: string | null
  fgtsEsposaSaldo: number
  fgtsEsposaUltimoUso: string | null
  /** Saldo atual da reserva destinada à quitação. */
  reservaSaldo: number
  /** Quanto entra na reserva por mês. */
  reservaAporteMensal: number
  /** Rendimento da reserva em % do CDI (1.2 = 120%). */
  reservaPctCdi: number
  /** CDI ao ano (decimal). */
  cdiAA: number
  /** Rendimento do FGTS ao ano, sem a TR (decimal, 3% a.a.). */
  fgtsJurosAA: number
}

export interface ConfigFinanciamento {
  id: string
  nome: string
  descricao: string
  credor: string
  contrato: string
  valorFinanciado: number
  prazoMeses: number
  /** Juros nominais ao ano (decimal). Juros do mês = taxa ÷ 12. */
  jurosAA: number
  diaVencimento: number
  /** TR padrão ao mês (decimal: 0.0012 = 0,12%) para os meses sem TR publicada. */
  trPadraoMensal: number
  /** true: a TR padrão é a média dos últimos 12 meses do Banco Central. */
  trAutomatica: boolean
  /** TR publicada por mês da prestação ('YYYY-MM' → decimal). */
  trPorMes: Record<string, number>
  /** Seguro da próxima prestação; na projeção acompanha o saldo. */
  seguro: number
  taxaAdministracao: number
  /** Ponto de partida do modelo: prestação já paga e o saldo depois dela. */
  ancora: {
    numero: number
    /** 'YYYY-MM-DD' */
    vencimento: string
    amortizacaoJuros: number
    saldoApos: number
  }
  /** 'YYYY-MM' — data-alvo de quitação. */
  metaQuitacao: string | null
  fontes: FontesMeta
}

/** Uso do FGTS em amortização exige 24 meses desde o último uso. */
export const CARENCIA_FGTS_MESES = 24

export const MONTICELLO: ConfigFinanciamento = {
  id: 'monticello-605',
  nome: 'Monticello 605',
  descricao: 'Residencial Monticello · apto 605, bloco 01 · Maringá',
  credor: 'Caixa Econômica Federal (Habitação)',
  contrato: '878771350590-0',
  valorFinanciado: 154160,
  prazoMeses: 360,
  jurosAA: 0.0716,
  diaVencimento: 1,
  trPadraoMensal: 0.0012,
  trAutomatica: true,
  trPorMes: {},
  seguro: 30.25,
  taxaAdministracao: 25,
  ancora: { numero: 27, vencimento: '2026-12-01', amortizacaoJuros: 1086.45, saldoApos: 137390.24 },
  metaQuitacao: '2028-12',
  fontes: {
    fgtsSaldo: 0,
    fgtsUltimoUso: '2026-12',
    fgtsEsposaSaldo: 0,
    fgtsEsposaUltimoUso: null,
    reservaSaldo: 0,
    reservaAporteMensal: 0,
    reservaPctCdi: 1.2,
    cdiAA: 0.14,
    fgtsJurosAA: 0.03,
  },
}

/** Prestações 15 a 27 (Demonstrativo de Evolução da Caixa, 30/11/2026, e app Habitação). */
export interface PrestacaoCarga {
  numero: number
  vencimento: string
  amortizacaoJuros: number
  seguro: number
  taxa: number
  valorDevido: number
  valorPago: number
  juros?: number
  amortizacao?: number
  correcaoMonetaria?: number
  saldoApos?: number
}

export const CARGA_MONTICELLO: PrestacaoCarga[] = [
  { numero: 15, vencimento: '2025-12-01', amortizacaoJuros: 1065.59, seguro: 29.95, taxa: 25, valorDevido: 1120.54, valorPago: 1120.56 },
  { numero: 16, vencimento: '2026-01-01', amortizacaoJuros: 1067.45, seguro: 29.98, taxa: 25, valorDevido: 1122.43, valorPago: 1122.37 },
  { numero: 17, vencimento: '2026-02-01', amortizacaoJuros: 1069.28, seguro: 30.0, taxa: 25, valorDevido: 1124.28, valorPago: 1124.31 },
  { numero: 18, vencimento: '2026-03-01', amortizacaoJuros: 1070.57, seguro: 30.02, taxa: 25, valorDevido: 1125.59, valorPago: 1125.61 },
  { numero: 19, vencimento: '2026-04-01', amortizacaoJuros: 1072.43, seguro: 30.05, taxa: 25, valorDevido: 1127.48, valorPago: 1127.43 },
  { numero: 20, vencimento: '2026-05-01', amortizacaoJuros: 1074.23, seguro: 30.08, taxa: 25, valorDevido: 1129.31, valorPago: 1129.33 },
  { numero: 21, vencimento: '2026-06-01', amortizacaoJuros: 1076.04, seguro: 30.1, taxa: 25, valorDevido: 1131.14, valorPago: 1131.16 },
  { numero: 22, vencimento: '2026-07-01', amortizacaoJuros: 1077.88, seguro: 30.12, taxa: 25, valorDevido: 1133.0, valorPago: 1133.03 },
  { numero: 23, vencimento: '2026-08-01', amortizacaoJuros: 1079.74, seguro: 30.16, taxa: 25, valorDevido: 1134.9, valorPago: 1134.83 },
  { numero: 24, vencimento: '2026-09-01', amortizacaoJuros: 1081.57, seguro: 30.18, taxa: 25, valorDevido: 1136.75, valorPago: 1136.77 },
  { numero: 25, vencimento: '2026-10-01', amortizacaoJuros: 1083.4, seguro: 30.21, taxa: 25, valorDevido: 1138.61, valorPago: 1138.63 },
  { numero: 26, vencimento: '2026-11-01', amortizacaoJuros: 1085.15, seguro: 30.23, taxa: 25, valorDevido: 1140.38, valorPago: 1140.4 },
  {
    numero: 27, vencimento: '2026-12-01', amortizacaoJuros: 1086.45, seguro: 30.25, taxa: 25, valorDevido: 1141.7, valorPago: 1141.7,
    juros: 821.34, amortizacao: 265.11, correcaoMonetaria: 164.41, saldoApos: 137390.24,
  },
]

/**
 * Valor total devido de prestações futuras já informado pela Caixa (app
 * Habitação). Só o total: juros, amortização e saldo continuam projetados.
 */
export const VALOR_DEVIDO_CAIXA: Record<number, { vencimento: string; valorDevido: number }> = {
  28: { vencimento: '2027-01-01', valorDevido: 1143.56 },
}
