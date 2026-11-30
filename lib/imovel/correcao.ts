/**
 * Correção monetária do contrato do apartamento, mês a mês.
 *
 * Regras (Compromisso de Venda e Compra, cláusulas 2.2, 2.7 e Item D do QR):
 * - O saldo devedor é reajustado no dia 1º de cada mês, a partir do mês
 *   seguinte ao da assinatura, pela variação integral de um índice.
 * - Usa-se o índice do 2º mês anterior (reajuste de 01/out usa o índice de ago).
 * - Até o Habite-se: INCC-M/FGV. A partir do mês seguinte ao Habite-se:
 *   IGP-M/FGV + juros de 1% a.m.
 * - Variação negativa (deflação) não é aplicada (2.7.4).
 * - A entrada não é corrigida.
 *
 * O valor de cada boleto pago é a referência real: o fator implícito
 * (valor do boleto ÷ valor nominal) do último boleto pago ajusta o fator
 * calculado pelos índices daquele mês em diante — assim diferenças de base ou
 * arredondamento da construtora não se acumulam na projeção.
 *
 * Meses cujo índice ainda não saiu usam a taxa do cenário (otimista/base/
 * pessimista), e tudo que depende deles fica marcado como projetado.
 */

import type { ContratoImovel, ParcelaContrato } from './contrato'

export type NomeIndice = 'INCC-M' | 'IGP-M'
/** 'YYYY-MM' → variação mensal em % (ex.: 0.25 = 0,25%). */
export type SerieIndice = Record<string, number>
export type Indices = Record<NomeIndice, SerieIndice>

export interface PagamentoImovel {
  parcelaId: string
  /** 'YYYY-MM-DD' */
  dataPagamento: string
  /** Total pago no boleto (inclui encargos, se houver). */
  valorPago: number
  /** Multa/juros por atraso incluídos em valorPago — não entram no fator. */
  valorEncargos: number
  observacao?: string | null
}

export type CenarioId = 'otimista' | 'base' | 'pessimista'

export interface Cenario {
  id: CenarioId
  nome: string
  /** decimal ao ano (0.06 = 6% a.a.) */
  taxaAnual: number
  /** decimal ao mês */
  taxaMensal: number
}

export interface MesCorrecao {
  /** 'YYYY-MM' */
  mes: string
  /** Índice usado no reajuste do dia 1º (null no mês da assinatura). */
  indice: NomeIndice | null
  /** Mês de referência do índice (mes − defasagem). */
  mesIndice: string | null
  /** Variação publicada (%), null se ainda não saiu. */
  variacaoPublicada: number | null
  /** Taxa efetivamente aplicada no mês (decimal, já com piso 0 e juros). */
  taxa: number
  /** A taxa do mês veio do cenário (índice ainda não publicado). */
  taxaProjetada: boolean
  /** Fator acumulado só pelos índices. */
  fatorIndices: number
  /** Fator acumulado ajustado pelo último boleto pago. */
  fator: number
  /** O fator depende de algum mês projetado. */
  projetado: boolean
}

export type StatusParcela = 'paga' | 'atrasada' | 'aberta'

export interface ParcelaCalculada extends ParcelaContrato {
  /** Vencimento considerado (antecipado ao prazo pós-Habite-se, se for o caso). */
  vencimentoEfetivo: string
  mes: string
  fator: number
  /** Valor corrigido esperado para o vencimento. */
  valorCorrigido: number
  /** Valor corrigido só pelos índices (sem o ajuste do boleto). */
  valorPelosIndices: number
  projetado: boolean
  status: StatusParcela
  pagamento: PagamentoImovel | null
  /** Valor pago sem encargos ÷ valor nominal. */
  fatorBoleto: number | null
  /** Boleto (sem encargos) − valor calculado pelos índices. */
  diferencaBoleto: number | null
  /** Pago (sem encargos) se paga; senão o valor corrigido esperado. */
  valorConsiderado: number
}

export interface LinhaEvolucao {
  mes: string
  fator: number
  projetado: boolean
  /** Soma das parcelas que vencem no mês (pagas: valor real; demais: esperado). */
  parcelasDoMes: number
  /** Desembolso acumulado até o mês (pago + previsto). */
  desembolsoAcumulado: number
  /** Saldo das parcelas que vencem depois do mês, corrigido pelo fator do mês. */
  saldoCorrigido: number
  /** Valor total do contrato nesse mês: desembolso acumulado + saldo corrigido. */
  valorTotal: number
}

export interface ResumoImovel {
  precoContratado: number
  /** Valor pago em boletos, incluindo encargos. */
  totalPago: number
  encargosPagos: number
  /** Quanto a correção já acrescentou nos boletos pagos. */
  correcaoPaga: number
  parcelasPagas: number
  parcelasTotal: number
  /** Saldo devedor hoje: parcelas não pagas corrigidas pelo fator do mês atual. */
  saldoHoje: number
  saldoHojeNominal: number
  /** Custo total estimado ao final (pagos + futuros projetados). */
  totalFinal: number
  correcaoTotal: number
  proximaParcela: ParcelaCalculada | null
  atrasadas: ParcelaCalculada[]
  /** Fator do boleto ÷ fator dos índices no mês de referência (1 = bate). */
  ajusteBoleto: number
  mesAjusteBoleto: string | null
  fatorAtual: number
}

export interface ResultadoImovel {
  cenario: Cenario
  meses: MesCorrecao[]
  parcelas: ParcelaCalculada[]
  evolucao: LinhaEvolucao[]
  resumo: ResumoImovel
}

export interface OpcoesCalculo {
  contrato: ContratoImovel
  indices: Indices
  pagamentos: PagamentoImovel[]
  cenario: Cenario
  /** 'YYYY-MM-DD' */
  hoje: string
  /** 'YYYY-MM-DD' — data do Habite-se, se já emitido/previsto. */
  habiteSe?: string | null
}

// ─── Datas como texto (sem fuso) ──────────────────────────────────────────────

export function mesDe(data: string): string {
  return data.slice(0, 7)
}

export function somarMeses(mes: string, n: number): string {
  const [a, m] = mes.split('-').map(Number)
  const total = a * 12 + (m - 1) + n
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`
}

export function somarDias(data: string, dias: number): string {
  const d = new Date(`${data}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + dias)
  return d.toISOString().slice(0, 10)
}

export function listarMeses(de: string, ate: string): string[] {
  const out: string[] = []
  for (let m = de; m <= ate; m = somarMeses(m, 1)) out.push(m)
  return out
}

const round2 = (v: number) => Math.round(v * 100) / 100

// ─── Cenários ────────────────────────────────────────────────────────────────

export const DESVIO_CENARIOS_AA = 0.03
/** Usado só se não houver nenhum INCC-M carregado. */
export const INCC_PADRAO_AA = 0.06

export function taxaMensalDeAnual(anual: number): number {
  return Math.pow(1 + anual, 1 / 12) - 1
}

/**
 * INCC-M acumulado nos últimos 12 meses publicados (até `ateMes`), anualizado
 * quando houver menos de 12 meses disponíveis.
 */
export function incc12Meses(incc: SerieIndice, ateMes: string): { anual: number; meses: number; ultimoMes: string | null } {
  const disponiveis = Object.keys(incc).filter(m => m <= ateMes).sort()
  const ultimos = disponiveis.slice(-12)
  if (ultimos.length === 0) return { anual: INCC_PADRAO_AA, meses: 0, ultimoMes: null }
  const fator = ultimos.reduce((f, m) => f * (1 + incc[m] / 100), 1)
  const anual = Math.pow(fator, 12 / ultimos.length) - 1
  return { anual, meses: ultimos.length, ultimoMes: ultimos[ultimos.length - 1] }
}

export function montarCenarios(incc: SerieIndice, ateMes: string, desvio = DESVIO_CENARIOS_AA): Cenario[] {
  const base = Math.max(0, incc12Meses(incc, ateMes).anual)
  const mk = (id: CenarioId, nome: string, anual: number): Cenario => ({
    id, nome, taxaAnual: anual, taxaMensal: taxaMensalDeAnual(anual),
  })
  return [
    mk('otimista', 'Otimista', Math.max(0, base - desvio)),
    mk('base', 'Base', base),
    mk('pessimista', 'Pessimista', base + desvio),
  ]
}

// ─── Cálculo ────────────────────────────────────────────────────────────────

/** Limite para quitar tudo após o Habite-se (ou null se não houver Habite-se). */
export function limiteQuitacao(contrato: ContratoImovel, habiteSe?: string | null): string | null {
  return habiteSe ? somarDias(habiteSe, contrato.diasQuitacaoPosHabiteSe) : null
}

export function calcularImovel(op: OpcoesCalculo): ResultadoImovel {
  const { contrato, indices, pagamentos, cenario, hoje, habiteSe } = op
  const mesAssinatura = mesDe(contrato.assinatura)
  const mesHabite = habiteSe ? mesDe(habiteSe) : null
  const limite = limiteQuitacao(contrato, habiteSe)
  const mesHoje = mesDe(hoje)

  const pagPorParcela = new Map(pagamentos.map(p => [p.parcelaId, p]))

  const parcelasBase = contrato.parcelas.map(p => {
    const vencimentoEfetivo = limite && p.vencimento > limite ? limite : p.vencimento
    return { ...p, vencimentoEfetivo, mes: mesDe(vencimentoEfetivo) }
  })

  const ultimoMesParcela = parcelasBase.reduce((m, p) => (p.mes > m ? p.mes : m), mesAssinatura)
  const mesFinal = ultimoMesParcela > mesHoje ? ultimoMesParcela : mesHoje

  // 1) Fator pelos índices, mês a mês
  const meses: MesCorrecao[] = []
  let fatorIndices = 1
  let projetado = false
  for (const mes of listarMeses(mesAssinatura, mesFinal)) {
    if (mes === mesAssinatura) {
      meses.push({ mes, indice: null, mesIndice: null, variacaoPublicada: null, taxa: 0, taxaProjetada: false, fatorIndices: 1, fator: 1, projetado: false })
      continue
    }
    const posHabite = mesHabite !== null && mes > mesHabite
    const indice: NomeIndice = posHabite ? 'IGP-M' : 'INCC-M'
    const mesIndice = somarMeses(mes, -contrato.defasagemMeses)
    const publicada = indices[indice]?.[mesIndice]
    const temIndice = typeof publicada === 'number' && Number.isFinite(publicada)
    const variacao = temIndice ? Math.max(0, publicada / 100) : cenario.taxaMensal
    const taxa = posHabite ? (1 + variacao) * (1 + contrato.jurosPosHabiteSe) - 1 : variacao
    fatorIndices *= 1 + taxa
    projetado = projetado || !temIndice
    meses.push({
      mes, indice, mesIndice,
      variacaoPublicada: temIndice ? publicada : null,
      taxa, taxaProjetada: !temIndice,
      fatorIndices, fator: fatorIndices, projetado,
    })
  }
  const porMes = new Map(meses.map(m => [m.mes, m]))
  const fatorIndicesDe = (mes: string) => porMes.get(mes)?.fatorIndices ?? 1

  // 2) Ajuste pelo boleto: último boleto pago de parcela corrigida
  let ajusteBoleto = 1
  let mesAjusteBoleto: string | null = null
  for (const p of parcelasBase) {
    const pag = pagPorParcela.get(p.id)
    if (!pag || !p.corrigida || p.valor <= 0) continue
    const fatorBoleto = (pag.valorPago - (pag.valorEncargos || 0)) / p.valor
    if (!(fatorBoleto > 0)) continue
    if (mesAjusteBoleto === null || p.mes >= mesAjusteBoleto) {
      mesAjusteBoleto = p.mes
      ajusteBoleto = fatorBoleto / fatorIndicesDe(p.mes)
    }
  }
  if (mesAjusteBoleto) {
    for (const m of meses) if (m.mes >= mesAjusteBoleto) m.fator = m.fatorIndices * ajusteBoleto
  }
  const fatorDe = (mes: string) => porMes.get(mes)?.fator ?? 1
  const projetadoDe = (mes: string) => porMes.get(mes)?.projetado ?? false

  // 3) Parcelas
  const parcelas: ParcelaCalculada[] = parcelasBase.map(p => {
    const fator = p.corrigida ? fatorDe(p.mes) : 1
    const valorCorrigido = round2(p.valor * fator)
    const valorPelosIndices = p.corrigida ? round2(p.valor * fatorIndicesDe(p.mes)) : p.valor
    const pagamento = pagPorParcela.get(p.id) ?? null
    const liquido = pagamento ? round2(pagamento.valorPago - (pagamento.valorEncargos || 0)) : null
    const status: StatusParcela = pagamento ? 'paga' : p.vencimentoEfetivo < hoje ? 'atrasada' : 'aberta'
    return {
      ...p,
      fator,
      valorCorrigido,
      valorPelosIndices,
      projetado: p.corrigida && !pagamento && projetadoDe(p.mes),
      status,
      pagamento,
      fatorBoleto: liquido !== null && p.valor > 0 ? liquido / p.valor : null,
      diferencaBoleto: liquido !== null ? round2(liquido - valorPelosIndices) : null,
      valorConsiderado: liquido ?? valorCorrigido,
    }
  })

  // 4) Evolução do valor total, mês a mês
  const evolucao: LinhaEvolucao[] = []
  let desembolsoAcumulado = 0
  for (const m of meses) {
    const doMes = parcelas.filter(p => p.mes === m.mes)
    const parcelasDoMes = round2(doMes.reduce((s, p) => s + p.valorConsiderado, 0))
    desembolsoAcumulado = round2(desembolsoAcumulado + parcelasDoMes)
    const saldoCorrigido = round2(
      parcelas
        .filter(p => p.mes > m.mes)
        .reduce((s, p) => s + (p.corrigida ? p.valor * m.fator : p.valor), 0),
    )
    evolucao.push({
      mes: m.mes,
      fator: m.fator,
      projetado: m.projetado,
      parcelasDoMes,
      desembolsoAcumulado,
      saldoCorrigido,
      valorTotal: round2(desembolsoAcumulado + saldoCorrigido),
    })
  }

  // 5) Resumo
  const pagas = parcelas.filter(p => p.pagamento)
  const naoPagas = parcelas.filter(p => !p.pagamento)
  const fatorAtual = fatorDe(mesHoje)
  const totalPago = round2(pagas.reduce((s, p) => s + p.pagamento!.valorPago, 0))
  const encargosPagos = round2(pagas.reduce((s, p) => s + (p.pagamento!.valorEncargos || 0), 0))
  const correcaoPaga = round2(pagas.reduce((s, p) => s + (p.valorConsiderado - p.valor), 0))
  const saldoHoje = round2(naoPagas.reduce((s, p) => s + (p.corrigida ? p.valor * fatorAtual : p.valor), 0))
  const saldoHojeNominal = round2(naoPagas.reduce((s, p) => s + p.valor, 0))
  const totalFinal = round2(parcelas.reduce((s, p) => s + p.valorConsiderado, 0))
  const precoContratado = round2(contrato.parcelas.reduce((s, p) => s + p.valor, 0))

  return {
    cenario,
    meses,
    parcelas,
    evolucao,
    resumo: {
      precoContratado,
      totalPago,
      encargosPagos,
      correcaoPaga,
      parcelasPagas: pagas.length,
      parcelasTotal: parcelas.length,
      saldoHoje,
      saldoHojeNominal,
      totalFinal,
      correcaoTotal: round2(totalFinal - precoContratado),
      proximaParcela: naoPagas[0] ?? null,
      atrasadas: naoPagas.filter(p => p.status === 'atrasada'),
      ajusteBoleto,
      mesAjusteBoleto,
      fatorAtual,
    },
  }
}
