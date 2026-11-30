/**
 * Cálculo do financiamento habitacional (SFH, sistema PRICE, saldo corrigido pela TR).
 *
 * Regras (prestação 27 do Monticello conferida com a Caixa):
 * - Todo mês a TR é somada ao saldo: correção = saldo × TR.
 * - juros = saldo corrigido × juros nominais ÷ 12.
 * - A parcela de amortização + juros é reajustada pela mesma TR.
 * - amortização = (amortização + juros) − juros.
 * - prestação total = amortização + juros + seguro + taxa de administração.
 * - Amortização extra "reduzir prazo": abate o saldo depois da prestação do mês
 *   e mantém a prestação; os meses restantes saem da projeção.
 *
 * Prestações com dados do extrato usam os valores oficiais. A última com saldo
 * informado é a âncora da projeção: aportes anteriores a ela já estão no saldo.
 */

import { mesDe, somarMeses } from '@/lib/imovel/correcao'
import {
  CARENCIA_FGTS_MESES, TOLERANCIA_CONCILIACAO,
  type ConfigFinanciamento, type FonteAporte, type FontesMeta,
} from './contrato'

export { mesDe, somarMeses }

const round2 = (v: number) => Math.round(v * 100) / 100

export interface PrestacaoRegistrada {
  numero: number
  /** 'YYYY-MM-DD' */
  vencimento: string
  amortizacaoJuros: number | null
  juros: number | null
  amortizacao: number | null
  seguro: number | null
  taxa: number | null
  correcaoMonetaria: number | null
  /** TR do mês (decimal), quando informada. */
  trMes: number | null
  valorDevido: number | null
  /** Valor pago segundo o extrato da Caixa. */
  valorPago: number | null
  dataPagamento: string | null
  saldoApos: number | null
  origem: 'extrato' | 'manual'
}

export interface AporteExtra {
  /** 'YYYY-MM-DD' */
  data: string
  valor: number
  fonte: FonteAporte
}

export interface LinhaFinanciamento {
  numero: number
  /** 'YYYY-MM-DD' */
  vencimento: string
  /** 'YYYY-MM' */
  mes: string
  saldoInicial: number
  /** TR aplicada no mês (decimal). */
  tr: number
  correcao: number
  saldoCorrigido: number
  juros: number
  amortizacao: number
  amortizacaoJuros: number
  seguro: number
  taxa: number
  total: number
  /** Amortização extra abatida depois da prestação do mês. */
  extra: number
  saldoFinal: number
  /** Valores do extrato (true) ou calculados pelo modelo (false). */
  oficial: boolean
  /** Juros/amortização/saldo reconstruídos para trás a partir da âncora. */
  estimado: boolean
}

export interface Ancora {
  numero: number
  vencimento: string
  amortizacaoJuros: number
  saldoApos: number
}

export interface Projecao {
  ancora: Ancora
  /** Prestações futuras, da seguinte à âncora até a quitação. */
  linhas: LinhaFinanciamento[]
  /** 'YYYY-MM' da última prestação (null se não quitar no limite). */
  quitacao: string | null
  mesesRestantes: number
  jurosTotal: number
  extrasTotal: number
  /** Soma das prestações totais (amortização + juros + seguro + taxa). */
  prestacoesTotal: number
}

export function jurosMensal(config: Pick<ConfigFinanciamento, 'jurosAA'>): number {
  return config.jurosAA / 12
}

/** Meses de `de` até `ate` ('YYYY-MM'); negativo se `ate` vem antes. */
export function difMeses(de: string, ate: string): number {
  const [a1, m1] = de.split('-').map(Number)
  const [a2, m2] = ate.split('-').map(Number)
  return (a2 * 12 + m2) - (a1 * 12 + m1)
}

export function vencimentoDoNumero(config: ConfigFinanciamento, numero: number): string {
  const mes = somarMeses(mesDe(config.ancora.vencimento), numero - config.ancora.numero)
  return `${mes}-${String(config.diaVencimento).padStart(2, '0')}`
}

export function numeroDoMes(config: ConfigFinanciamento, mes: string): number {
  return config.ancora.numero + difMeses(mesDe(config.ancora.vencimento), mes)
}

/** Última prestação registrada com saldo e amortização + juros (ou a âncora do contrato). */
export function ancoraEfetiva(config: ConfigFinanciamento, registradas: PrestacaoRegistrada[]): Ancora {
  const candidatas = registradas
    .filter(r => r.saldoApos !== null && r.amortizacaoJuros !== null && r.numero >= config.ancora.numero)
    .sort((a, b) => b.numero - a.numero)
  const r = candidatas[0]
  if (!r) return { ...config.ancora }
  return { numero: r.numero, vencimento: r.vencimento, amortizacaoJuros: r.amortizacaoJuros!, saldoApos: r.saldoApos! }
}

interface OpcoesProjecao {
  config: ConfigFinanciamento
  registradas?: PrestacaoRegistrada[]
  extras?: AporteExtra[]
  /** Teto de segurança (prestação menor que os juros nunca quitaria). */
  limiteMeses?: number
}

export function projetar({ config, registradas = [], extras = [], limiteMeses = 600 }: OpcoesProjecao): Projecao {
  const ancora = ancoraEfetiva(config, registradas)
  const i = jurosMensal(config)
  const porNumero = new Map(registradas.map(r => [r.numero, r]))
  const mesAncora = mesDe(ancora.vencimento)

  // Aportes posteriores à âncora; os do mês da âncora (ou antes do 1º mês projetado) abatem o saldo de partida.
  const validos = extras.filter(e => e.valor > 0 && e.data > ancora.vencimento)
  const extrasPorMes = new Map<string, number>()
  let saldo = ancora.saldoApos
  let extrasTotal = 0
  for (const e of validos) {
    const mes = mesDe(e.data)
    if (mes <= mesAncora) {
      const v = Math.min(e.valor, saldo)
      saldo = round2(saldo - v)
      extrasTotal += v
    } else {
      extrasPorMes.set(mes, (extrasPorMes.get(mes) ?? 0) + e.valor)
    }
  }

  let pmt = ancora.amortizacaoJuros
  const seguroRef = config.seguro
  const saldoRefSeguro = ancora.saldoApos
  const linhas: LinhaFinanciamento[] = []

  for (let k = 1; k <= limiteMeses && saldo > 0.005; k++) {
    const numero = ancora.numero + k
    const mes = somarMeses(mesAncora, k)
    const reg = porNumero.get(numero)
    const saldoInicial = saldo

    let tr = config.trPadraoMensal
    if (reg?.trMes !== null && reg?.trMes !== undefined) tr = reg.trMes
    else if (reg?.correcaoMonetaria !== null && reg?.correcaoMonetaria !== undefined && saldoInicial > 0) tr = reg.correcaoMonetaria / saldoInicial
    const correcao = reg?.correcaoMonetaria ?? round2(saldoInicial * tr)
    const saldoCorrigido = round2(saldoInicial + correcao)

    pmt = reg?.amortizacaoJuros ?? round2(pmt * (1 + tr))
    const juros = reg?.juros ?? round2(saldoCorrigido * i)
    let amortizacao = reg?.amortizacao ?? round2(pmt - juros)
    let amortizacaoJuros = pmt
    if (amortizacao >= saldoCorrigido - 0.005) {
      amortizacao = saldoCorrigido
      amortizacaoJuros = round2(amortizacao + juros)
    }
    const seguro = reg?.seguro ?? round2(saldoRefSeguro > 0 ? seguroRef * saldoInicial / saldoRefSeguro : seguroRef)
    const taxa = reg?.taxa ?? config.taxaAdministracao
    let saldoFinal = reg?.saldoApos ?? round2(Math.max(0, saldoCorrigido - amortizacao))

    const extraMes = extrasPorMes.get(mes) ?? 0
    const extra = round2(Math.min(extraMes, saldoFinal))
    saldoFinal = round2(saldoFinal - extra)
    extrasTotal += extra

    linhas.push({
      numero,
      vencimento: vencimentoDoNumero(config, numero),
      mes,
      saldoInicial,
      tr,
      correcao,
      saldoCorrigido,
      juros,
      amortizacao,
      amortizacaoJuros,
      seguro,
      taxa,
      total: round2(amortizacaoJuros + seguro + taxa),
      extra,
      saldoFinal,
      oficial: Boolean(reg && reg.saldoApos !== null),
      estimado: false,
    })
    saldo = saldoFinal
  }

  const quitou = saldo <= 0.005
  return {
    ancora,
    linhas,
    quitacao: quitou ? (linhas.at(-1)?.mes ?? mesAncora) : null,
    mesesRestantes: linhas.length,
    jurosTotal: round2(linhas.reduce((s, l) => s + l.juros, 0)),
    extrasTotal: round2(extrasTotal),
    prestacoesTotal: round2(linhas.reduce((s, l) => s + l.total, 0)),
  }
}

/**
 * Prestações já pagas até a âncora, com o que o extrato informou. Juros,
 * amortização e saldo que faltam são reconstruídos de trás para frente a partir
 * da âncora (marcados como estimados). A TR estimada vem do reajuste da
 * amortização + juros de um mês para o outro.
 */
export function historico(config: ConfigFinanciamento, registradas: PrestacaoRegistrada[]): LinhaFinanciamento[] {
  const ancora = ancoraEfetiva(config, registradas)
  const i = jurosMensal(config)
  const porNumero = new Map(registradas.map(r => [r.numero, r]))
  const linhas: LinhaFinanciamento[] = []

  let saldoApos: number | null = ancora.saldoApos
  for (let n = ancora.numero; porNumero.has(n); n--) {
    const r = porNumero.get(n)!
    const aj = r.amortizacaoJuros
    const anterior = porNumero.get(n - 1)
    if (aj === null) break

    const saldoFinal = r.saldoApos ?? saldoApos
    if (saldoFinal === null) break

    const estimado = r.juros === null || r.amortizacao === null || r.saldoApos === null
    const juros = r.juros ?? round2((saldoFinal + aj) / (1 + i) * i)
    const amortizacao = r.amortizacao ?? round2(aj - juros)
    const saldoCorrigido = round2(saldoFinal + amortizacao)
    let tr: number
    if (r.trMes !== null) tr = r.trMes
    else if (r.correcaoMonetaria !== null) tr = r.correcaoMonetaria / (saldoCorrigido - r.correcaoMonetaria)
    else if (anterior?.amortizacaoJuros) tr = Math.max(0, aj / anterior.amortizacaoJuros - 1)
    else tr = config.trPadraoMensal
    const correcao = r.correcaoMonetaria ?? round2(saldoCorrigido - saldoCorrigido / (1 + tr))
    const saldoInicial = round2(saldoCorrigido - correcao)
    const seguro = r.seguro ?? config.seguro
    const taxa = r.taxa ?? config.taxaAdministracao

    linhas.push({
      numero: n,
      vencimento: r.vencimento,
      mes: mesDe(r.vencimento),
      saldoInicial,
      tr,
      correcao,
      saldoCorrigido,
      juros,
      amortizacao,
      amortizacaoJuros: aj,
      seguro,
      taxa,
      total: round2(aj + seguro + taxa),
      extra: 0,
      saldoFinal,
      oficial: true,
      estimado,
    })
    saldoApos = saldoInicial
  }
  return linhas.reverse()
}

// ─── Comparação de cenários (simulador) ──────────────────────────────────────

export interface Comparacao {
  quitacaoBase: string | null
  quitacaoCom: string | null
  mesesEconomizados: number
  jurosEconomizados: number
  totalAportes: number
  /** Economia total de prestações (inclui seguro e taxa) menos os aportes. */
  economiaLiquida: number
}

export function comparar(base: Projecao, com: Projecao): Comparacao {
  return {
    quitacaoBase: base.quitacao,
    quitacaoCom: com.quitacao,
    mesesEconomizados: base.mesesRestantes - com.mesesRestantes,
    jurosEconomizados: round2(base.jurosTotal - com.jurosTotal),
    totalAportes: com.extrasTotal - base.extrasTotal,
    economiaLiquida: round2(base.prestacoesTotal - com.prestacoesTotal - (com.extrasTotal - base.extrasTotal)),
  }
}

// ─── FGTS (RF08) ─────────────────────────────────────────────────────────────

/** Primeiro mês em que o FGTS pode ser usado de novo ('YYYY-MM'); null = já liberado. */
export function liberacaoFgts(ultimoUso: string | null): string | null {
  return ultimoUso ? somarMeses(ultimoUso, CARENCIA_FGTS_MESES) : null
}

export interface AlertaFgts {
  indice: number
  mensagem: string
}

/** Aportes com FGTS antes de 24 meses do uso anterior (cadastrado ou no próprio plano). */
export function alertasFgts(aportes: AporteExtra[], fontes: Pick<FontesMeta, 'fgtsUltimoUso' | 'fgtsEsposaUltimoUso'>): AlertaFgts[] {
  const alertas: AlertaFgts[] = []
  const ultimo: Record<'fgts' | 'fgts_esposa', string | null> = { fgts: fontes.fgtsUltimoUso, fgts_esposa: fontes.fgtsEsposaUltimoUso }
  const ordem = aportes.map((a, indice) => ({ a, indice })).sort((x, y) => x.a.data.localeCompare(y.a.data))
  for (const { a, indice } of ordem) {
    if (a.fonte !== 'fgts' && a.fonte !== 'fgts_esposa') continue
    const mes = mesDe(a.data)
    const libera = liberacaoFgts(ultimo[a.fonte])
    if (libera && mes < libera) {
      const [ano, m] = libera.split('-')
      alertas.push({ indice, mensagem: `O FGTS só pode ser usado de novo a partir de ${m}/${ano} (24 meses desde o último uso).` })
    } else {
      ultimo[a.fonte] = mes
    }
  }
  return alertas
}

// ─── Meta de quitação (RF07) ─────────────────────────────────────────────────

export interface PlanoMeta {
  alvo: string
  mesesAteAlvo: number
  usoFgts: { mes: string; valor: number } | null
  usoFgtsEsposa: { mes: string; valor: number } | null
  liberacaoFgts: string | null
  liberacaoFgtsEsposa: string | null
  /** Saldo devedor depois da prestação do mês-alvo, já com o FGTS abatido. */
  saldoNoAlvo: number
  /** Reserva acumulada até o mês-alvo (rendimento bruto). */
  reservaNoAlvo: number
  falta: number
  /** Quanto guardar a mais por mês, rendendo como a reserva, para cobrir a falta. */
  guardarPorMes: number
  /** Projeção com o FGTS usado assim que liberado. */
  projecao: Projecao
}

export function taxaMensalDeAnual(anual: number): number {
  return Math.pow(1 + anual, 1 / 12) - 1
}

function valorFuturo(saldo: number, aporteMensal: number, taxa: number, meses: number): number {
  if (meses <= 0) return saldo
  const f = Math.pow(1 + taxa, meses)
  return saldo * f + (taxa > 0 ? aporteMensal * (f - 1) / taxa : aporteMensal * meses)
}

/**
 * Usa o FGTS de cada um assim que estiver liberado (reduzir prazo), mantém a
 * reserva rendendo até o mês-alvo e mostra quanto ainda falta para quitar.
 */
export function planejarMeta(op: {
  config: ConfigFinanciamento
  registradas: PrestacaoRegistrada[]
  extras: AporteExtra[]
  /** 'YYYY-MM' */
  mesAtual: string
  alvo: string
}): PlanoMeta {
  const { config, registradas, extras, mesAtual, alvo } = op
  const f = config.fontes
  const taxaFgts = taxaMensalDeAnual(f.fgtsJurosAA) + config.trPadraoMensal
  const primeiroMes = somarMeses(mesAtual, 1)

  const usar = (saldo: number, ultimoUso: string | null) => {
    if (!(saldo > 0)) return null
    const libera = liberacaoFgts(ultimoUso)
    const mes = libera && libera > primeiroMes ? libera : primeiroMes
    if (mes > alvo) return null
    return { mes, valor: round2(valorFuturo(saldo, 0, taxaFgts, difMeses(mesAtual, mes))) }
  }
  const usoFgts = usar(f.fgtsSaldo, f.fgtsUltimoUso)
  const usoFgtsEsposa = usar(f.fgtsEsposaSaldo, f.fgtsEsposaUltimoUso)

  const aportesFgts: AporteExtra[] = [
    ...(usoFgts ? [{ data: `${usoFgts.mes}-15`, valor: usoFgts.valor, fonte: 'fgts' as const }] : []),
    ...(usoFgtsEsposa ? [{ data: `${usoFgtsEsposa.mes}-15`, valor: usoFgtsEsposa.valor, fonte: 'fgts_esposa' as const }] : []),
  ]
  const projecao = projetar({ config, registradas, extras: [...extras, ...aportesFgts] })

  const linhaAlvo = projecao.linhas.find(l => l.mes === alvo)
  const ultima = projecao.linhas.at(-1)
  let saldoNoAlvo: number
  if (linhaAlvo) saldoNoAlvo = linhaAlvo.saldoFinal
  else if (!ultima || alvo > ultima.mes) saldoNoAlvo = 0
  else saldoNoAlvo = projecao.ancora.saldoApos

  const mesesAteAlvo = Math.max(0, difMeses(mesAtual, alvo))
  const taxaReserva = taxaMensalDeAnual(f.cdiAA * f.reservaPctCdi)
  const reservaNoAlvo = round2(valorFuturo(f.reservaSaldo, f.reservaAporteMensal, taxaReserva, mesesAteAlvo))
  const falta = round2(Math.max(0, saldoNoAlvo - reservaNoAlvo))
  const guardarPorMes = mesesAteAlvo > 0
    ? round2(taxaReserva > 0 ? falta * taxaReserva / (Math.pow(1 + taxaReserva, mesesAteAlvo) - 1) : falta / mesesAteAlvo)
    : falta

  return {
    alvo,
    mesesAteAlvo,
    usoFgts,
    usoFgtsEsposa,
    liberacaoFgts: liberacaoFgts(f.fgtsUltimoUso),
    liberacaoFgtsEsposa: liberacaoFgts(f.fgtsEsposaUltimoUso),
    saldoNoAlvo,
    reservaNoAlvo,
    falta,
    guardarPorMes,
    projecao,
  }
}

// ─── Conciliação com o extrato (RF09) ────────────────────────────────────────

export interface Conferencia {
  id: 'soma' | 'pago' | 'juros' | 'saldo'
  rotulo: string
  /** Valor calculado pelo sistema. */
  calculado: number
  /** Valor oficial (extrato) ou pago. */
  oficial: number
  diferenca: number
  ok: boolean
}

export interface PagamentoPrestacao {
  valor: number
  /** 'YYYY-MM-DD' */
  data: string
  /** De onde veio: despesa do app ou extrato da Caixa. */
  fonte: 'despesa' | 'extrato'
}

export function conciliar(
  config: ConfigFinanciamento,
  registradas: PrestacaoRegistrada[],
  pagamentos: Map<number, PagamentoPrestacao>,
  tolerancia = TOLERANCIA_CONCILIACAO,
): Map<number, Conferencia[]> {
  const i = jurosMensal(config)
  const porNumero = new Map(registradas.map(r => [r.numero, r]))
  const out = new Map<number, Conferencia[]>()
  const item = (id: Conferencia['id'], rotulo: string, calculado: number, oficial: number): Conferencia => {
    const diferenca = round2(oficial - calculado)
    return { id, rotulo, calculado: round2(calculado), oficial: round2(oficial), diferenca, ok: Math.abs(diferenca) <= tolerancia + 1e-9 }
  }

  for (const r of [...registradas].sort((a, b) => a.numero - b.numero)) {
    const lista: Conferencia[] = []
    const devido = r.valorDevido
    if (devido !== null && r.amortizacaoJuros !== null && r.seguro !== null && r.taxa !== null) {
      lista.push(item('soma', 'Amort. + juros + seguro + taxa = devido', r.amortizacaoJuros + r.seguro + r.taxa, devido))
    }
    const pag = pagamentos.get(r.numero)
    if (devido !== null && pag) {
      lista.push(item('pago', pag.fonte === 'despesa' ? 'Pago (despesa) × devido' : 'Pago (extrato) × devido', devido, pag.valor))
    }
    if (r.juros !== null && r.amortizacao !== null && r.saldoApos !== null) {
      lista.push(item('juros', 'Juros = saldo × taxa ÷ 12', (r.saldoApos + r.amortizacao) * i, r.juros))
    }
    const ant = porNumero.get(r.numero - 1)
    if (ant?.saldoApos != null && r.correcaoMonetaria !== null && r.amortizacao !== null && r.saldoApos !== null) {
      lista.push(item('saldo', 'Saldo anterior + TR − amortização', ant.saldoApos + r.correcaoMonetaria - r.amortizacao, r.saldoApos))
    }
    out.set(r.numero, lista)
  }
  return out
}
