/**
 * Motor de métricas da Análise de Comportamento.
 *
 * O analista (IA) não recebe lançamentos crus: recebe estas métricas, já
 * calculadas aqui com as convenções do app. Dois motivos:
 *  - um modelo somando milhares de compras erra contas em silêncio — aqui a
 *    matemática é determinística e a IA só interpreta;
 *  - o pacote fica pequeno o bastante para caber, junto com o raciocínio,
 *    no orçamento de tempo de uma requisição.
 *
 * Convenções — o Dashboard é a regra (lib/faturaEfetiva.ts):
 *  - o mês M do planejamento paga a fatura que vence em M+1: as compras com
 *    projeto_fatura = M+1 pertencem ao mês M (hábitos, categorias, lugares e
 *    a "fatura paga em M" do modo último mês);
 *  - saldo do mês = receita prevista − contas (pagas pelo real, abertas pelo
 *    previsto) − faturas (o pago na linha do cartão; sem pagamento, as compras
 *    da fatura M+1 com estorno sem par abatendo; sem compras, o previsto).
 *    A receita destinada a investimentos não é renda do mês: `receita` já vem
 *    sem ela em toda a análise, e ela aparece à parte em receitaInvestida.
 *    Assim receita − gasto = saldo sempre fecha;
 *  - gasto extraordinário (conta única que sozinha pesa meio mês de gasto, como
 *    a entrada de um imóvel) fica na linha do mês, mas fora das médias, da nota
 *    e do "normal": um evento único não descreve o mês típico;
 *  - as médias usam todos os meses fechados (receita, gasto e saldo sobre a
 *    mesma base);
 *  - "compra nova" = compra à vista ou 1ª parcela. É ela que mostra o momento
 *    da decisão de gastar; as parcelas seguintes só repetem a decisão. Isso
 *    importa: a importação lança as parcelas em andamento com a data de
 *    abertura da fatura, e contá-las como compras criaria um falso "pico de
 *    compras" no primeiro dia de toda fatura. A parcela é lida das colunas ou,
 *    na falta delas, do "N/M" da descrição — nem toda importação preenche as
 *    colunas.
 *  - o mês corrente entra na série como parcial e fica fora das médias.
 */

import { format, startOfMonth, subMonths } from 'date-fns'
import { ehDespesaReal, ehLinhaDeReceita, ehReceitaParaInvestimento, removerPrefixoCartao } from '@/lib/tipoCartao'
import { calcularEfetivoPorCartao, type PlanejamentoSaldoRow, type TransacaoSaldoRow } from '@/lib/faturaEfetiva'
import { extrairParcela, type ParcelaInfo } from '@/lib/parcelaDescricao'
import type { EnrichedData, Planejamento, Transacao } from '@/lib/ai/types'
import type { FontesBanco } from './fontesBanco'
import type {
  CategoriaComportamento,
  Comparativo,
  CompraAtipica,
  EscopoAnalise,
  Estabelecimento,
  FatiaTempo,
  FixoVariavel,
  IndicadorSaude,
  ItemQueEstoura,
  MesComportamento,
  MetricasComportamento,
  LancamentoFatura,
  MesFoco,
  ParametrosAnalise,
  ProximoMes,
  SinaisBanco,
} from './tipos'
import { JANELA_ULTIMO_MES, MESES_BASE_ULTIMO_MES, PESOS_SAUDE, contasTipicas, gastoTipico, saldoTipico } from './tipos'

const LIMITE_MICROGASTO = 50
/** Fração do gasto mensal mediano a partir da qual uma conta única é extraordinária. */
const PESO_EXTRAORDINARIO = 0.5
const DIAS_SEMANA = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado']
const FASES_MES: Array<{ rotulo: string; de: number; ate: number }> = [
  { rotulo: 'Dias 1–5', de: 1, ate: 5 },
  { rotulo: 'Dias 6–10', de: 6, ate: 10 },
  { rotulo: 'Dias 11–15', de: 11, ate: 15 },
  { rotulo: 'Dias 16–20', de: 16, ate: 20 },
  { rotulo: 'Dias 21–25', de: 21, ate: 25 },
  { rotulo: 'Dias 26–31', de: 26, ate: 31 },
]
const FAIXAS_TICKET: Array<{ faixa: string; ate: number }> = [
  { faixa: 'Até R$ 30', ate: 30 },
  { faixa: 'R$ 30 a 100', ate: 100 },
  { faixa: 'R$ 100 a 300', ate: 300 },
  { faixa: 'R$ 300 a 1.000', ate: 1000 },
  { faixa: 'Acima de R$ 1.000', ate: Infinity },
]

// ─── Utilitários ─────────────────────────────────────────────────────────────

const r2 = (n: number) => Math.round((Number.isFinite(n) ? n : 0) * 100) / 100
const r1 = (n: number) => Math.round((Number.isFinite(n) ? n : 0) * 10) / 10
const soma = (xs: number[]) => xs.reduce((a, x) => a + x, 0)
const media = (xs: number[]) => (xs.length ? soma(xs) / xs.length : 0)
const pct = (parte: number, todo: number) => (todo > 0 ? r1((parte / todo) * 100) : 0)
const limitar = (n: number, min = 0, max = 100) => Math.min(max, Math.max(min, n))

function mediana(xs: number[]): number {
  if (xs.length === 0) return 0
  const o = [...xs].sort((a, b) => a - b)
  const m = Math.floor(o.length / 2)
  return o.length % 2 ? o[m] : (o[m - 1] + o[m]) / 2
}

/** Coeficiente de variação em % (desvio-padrão / média). */
function oscilacao(xs: number[]): number {
  const m = media(xs)
  if (xs.length < 2 || m <= 0) return 0
  const variancia = media(xs.map(x => (x - m) ** 2))
  return r1((Math.sqrt(variancia) / m) * 100)
}

/**
 * Variação % — null quando a base é zero ou ínfima perto do valor atual
 * (menos de 5%): "+781.983%" não diz nada, "não existia antes" diz.
 */
function variacao(atual: number, anterior: number): number | null {
  if (anterior <= 0 || anterior < Math.abs(atual) * 0.05) return null
  return r1(((atual - anterior) / anterior) * 100)
}

/** 'YYYY-MM' + n meses. */
function somarMes(mes: string, n: number): string {
  const [a, m] = mes.split('-').map(Number)
  const total = a * 12 + (m - 1) + n
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`
}

/** 'YYYY-MM-DD' → Date local, ou null se inválida. */
function lerData(iso: string | null | undefined): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? '')
  if (!m) return null
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  return Number.isNaN(d.getTime()) ? null : d
}

const normalizarPessoa = (s: string | null | undefined) =>
  (s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase()

function filtroEscopo(escopo: EscopoAnalise): (resp: string | null | undefined) => boolean {
  if (escopo === 'casal') return () => true
  const alvo = normalizarPessoa(escopo)
  return resp => normalizarPessoa(resp) === alvo
}

/** Nome do estabelecimento sem número de parcela, códigos e sufixos de cidade. */
function chaveEstabelecimento(t: Transacao): { chave: string; rotulo: string } {
  const bruto = (t.descricao_personalizada || t.descricao || '').trim()
  const limpo = bruto
    .replace(/\s*-?\s*parcela\s*\d+\s*\/\s*\d+/gi, '')
    .replace(/\b\d+\s*\/\s*\d+\b/g, '')
    .replace(/\*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  const chave = limpo
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\b\d+\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 22)
  return { chave: chave || bruto.toLowerCase(), rotulo: limpo.slice(0, 40) || bruto }
}

const ehReceita = (p: Planejamento) => ehLinhaDeReceita(p.item)

/**
 * Mês do planejamento em que a compra pesa: o mês M paga a fatura que vence
 * em M+1 (projeto_fatura), como no Dashboard.
 */
export const mesDoOrcamento = (projetoFatura: string | null | undefined) =>
  somarMes((projetoFatura ?? '').substring(0, 7), -1)
const mesDe = (t: { projeto_fatura?: string | null }) => mesDoOrcamento(t.projeto_fatura)

/** Valor da conta no mês: o pago quando pago; o previsto enquanto em aberto. */
const valorConta = (p: Planejamento) =>
  p.pago ? Number(p.valor_real ?? p.valor_previsto ?? 0) : Number(p.valor_previsto ?? 0)

const PARCELA_NO_NOME = /(parcela\s*)?\d+\s*\/\s*\d+/gi

/**
 * Chave de uma conta do planejamento — a mesma em todos os meses. Espelha
 * `analise_chave_conta` do banco (usada quando a view não está disponível):
 * sem prefixo de cartão, sem a parcela ("Imposto de Renda 4/8") e sem um
 * "Prestação"/"Parcela" no começo ("Prestação Giardini" = "Giardini").
 */
export function chaveContaLocal(item: string | null | undefined): string {
  return removerPrefixoCartao(item)
    .replace(PARCELA_NO_NOME, ' ')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/^(prestacao|parcela)\s+/, '')
}

/** Nome da conta para exibir: sem prefixo de cartão nem parcela. */
const rotuloConta = (item: string | null | undefined) =>
  removerPrefixoCartao(item).replace(PARCELA_NO_NOME, ' ').replace(/[\s–-]+$/, '').replace(/\s+/g, ' ').trim()

/** Parcela da conta (das colunas ou do "N/M" no nome), ou null se não é parcelada. */
function parcelaConta(p: Planejamento): { atual: number; total: number } | null {
  const m = /(\d+)\s*\/\s*(\d+)/.exec(p.item ?? '')
  const atual = Number(p.parcela_atual ?? m?.[1] ?? 0)
  const total = Number(p.total_parcelas ?? m?.[2] ?? 0)
  return total > 1 && atual > 0 ? { atual, total } : null
}

const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
const brl = (v: number) => BRL.format(r2(v)).replace(/\s/g, ' ')
const NOMES_MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']
const nomeMes = (m: string) => `${NOMES_MES[Number(m.substring(5, 7)) - 1]}/${m.substring(2, 4)}`
const ROTULO_CARTAO: Record<string, string> = { nubank: 'cartão principal', cartao1: 'cartão 1', cartao2: 'cartão 2' }

const cacheParcela = new WeakMap<Transacao, ParcelaInfo | null>()
function parcelaDe(t: Transacao): ParcelaInfo | null {
  if (!cacheParcela.has(t)) cacheParcela.set(t, extrairParcela(t.descricao, t.parcela_atual, t.total_parcelas))
  return cacheParcela.get(t) ?? null
}
/** À vista ou 1ª parcela. Parcela 2+ é compra antiga, com a data de abertura da fatura. */
const ehCompraNova = (t: Transacao) => (parcelaDe(t)?.atual ?? 1) <= 1
const ehParcelada = (t: Transacao) => (parcelaDe(t)?.total ?? 1) > 1
/** Valor da decisão de compra: numa compra parcelada, o valor cheio. */
const valorDaCompra = (t: Transacao) => (ehParcelada(t) ? t.valor * (parcelaDe(t)?.total ?? 1) : t.valor)

// ─── Cálculo ─────────────────────────────────────────────────────────────────

export function calcularMetricas(
  dados: EnrichedData,
  parametros: Pick<ParametrosAnalise, 'janela' | 'escopo'>,
  hoje: Date,
  primeiroMesComDados: string | null,
  /** Views do banco (fontesBanco.ts). Sem elas, o cálculo é o de antes. */
  fontes: FontesBanco | null = null,
): MetricasComportamento {
  const { janela, escopo } = parametros
  const doEscopo = filtroEscopo(escopo)
  const avisos = [...(dados.avisos ?? [])]
  const chaveConta = (p: Planejamento) =>
    (p.id ? fontes?.planejamento.get(p.id)?.chave : undefined) || chaveContaLocal(p.item)

  // No modo "último mês", a série mensal traz o mês em foco e os 6 anteriores
  // (o "normal" de referência); o comportamento (quando, quanto, onde) é
  // medido só nas faturas pagas no mês em foco.
  const modoMes = janela === JANELA_ULTIMO_MES
  const mesesSerie = modoMes ? MESES_BASE_ULTIMO_MES + 1 : janela
  const hojeIso = format(hoje, 'yyyy-MM-dd')

  const mesParcial = format(hoje, 'yyyy-MM')
  const janelaPedida = Array.from({ length: mesesSerie }, (_, i) =>
    format(startOfMonth(subMonths(hoje, mesesSerie - i)), 'yyyy-MM'))
  // Início do uso = primeiro mês com receita registrada (do casal, qualquer
  // escopo). Antes disso o app só tem compras soltas da primeira fatura
  // importada: um mês "sem receita e com gasto" derrubaria médias e notas.
  const inicioUso = dados.planejamento
    .filter(p => ehReceita(p) && Number(p.valor_previsto ?? 0) > 0)
    .map(p => (p.mes_referencia ?? '').substring(0, 7))
    .sort()[0] ?? null
  const cortados = inicioUso ? janelaPedida.filter(m => m < inicioUso) : []
  const fechados = cortados.length === janelaPedida.length
    ? janelaPedida.slice(-1)
    : janelaPedida.filter(m => !cortados.includes(m))
  if (cortados.length > 0 && inicioUso) {
    const [ano, mes] = inicioUso.split('-')
    const nomeMes = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'][Number(mes) - 1]
    avisos.push(`O uso do app começou em ${nomeMes}/${ano} (primeiro mês com receita): ${cortados.length === 1 ? 'o mês anterior ficou' : `os ${cortados.length} meses anteriores ficaram`} de fora da análise.`)
  }
  const todos = [...fechados, mesParcial]
  const setFechados = new Set(fechados)
  const setTodos = new Set(todos)

  // ── Fontes filtradas pelo escopo e pela janela ──
  // Compra devolvida por um estorno total, mas não marcada como ESTORNADO no
  // app: continuava contando como gasto em categorias, lugares e hábitos.
  const devolvidas = new Set((fontes?.estornos ?? [])
    .filter(e => e.situacao === 'original_ativo' && e.originalId)
    .map(e => e.originalId as string))
  // Para o total da fatura vale a conta do Dashboard (a compra devolvida conta
  // e o estorno sem par abate); para o comportamento, ela sai.
  const transacoesDoEscopo = dados.transacoes.filter(t => Number(t.valor) > 0 && doEscopo(t.responsavel))
  const transacoesEscopo = transacoesDoEscopo.filter(t => !(t.id && devolvidas.has(t.id)))
  const transacoes = transacoesEscopo.filter(t => setTodos.has(mesDe(t)))
  const planejamento = dados.planejamento.filter(p =>
    setTodos.has((p.mes_referencia ?? '').substring(0, 7)) && doEscopo(p.responsavel))
  const contas = planejamento.filter(p => ehDespesaReal(p.item))
  const receitas = planejamento.filter(ehReceita)

  const recebimentosPorId = new Map<string, { total: number; datas: string[] }>()
  for (const r of dados.recebimentos ?? []) {
    const atual = recebimentosPorId.get(r.planejamento_id) ?? { total: 0, datas: [] }
    atual.total += Number(r.valor ?? 0)
    if (r.data_recebimento) atual.datas.push(r.data_recebimento)
    recebimentosPorId.set(r.planejamento_id, atual)
  }
  // Receita = a prevista, como no Dashboard (calcularReceitaTotal). O que
  // entrou de fato vai à parte: o real da receita marcada como recebida, ou
  // os recebimentos registrados das demais.
  const valorReceita = (p: Planejamento) => Number(p.valor_previsto ?? 0)
  const recebidoDe = (p: Planejamento) =>
    p.pago ? Number(p.valor_real ?? p.valor_previsto ?? 0) : (p.id ? recebimentosPorId.get(p.id)?.total ?? 0 : 0)

  // Aportes e estornos não têm responsável: só fazem sentido na visão do casal.
  const visaoCasal = escopo === 'casal'
  if (!visaoCasal) {
    avisos.push(`Aportes de investimento e estornos não têm responsável no app; na visão de ${escopo} eles ficam de fora.`)
  }
  const aportes = visaoCasal
    ? (dados.aportes ?? []).filter(a => setTodos.has((a.data_aporte ?? '').substring(0, 7)))
    : []

  // ── Série mensal ──
  const mensal: MesComportamento[] = todos.map(mes => {
    const doMes = transacoes.filter(t => mesDe(t) === mes)
    const planMes = planejamento.filter(p => p.mes_referencia.startsWith(mes))
    // Fatura efetiva, pela mesma função e com as mesmas linhas do Dashboard:
    // valor pago na linha do cartão → compras da fatura M+1 (estorno sem par
    // abate) → previsto.
    const linhasFatura: TransacaoSaldoRow[] = [
      ...transacoesDoEscopo.filter(t => mesDe(t) === mes),
      ...(dados.estornos ?? [])
        .filter(e => e.status === 'ESTORNO' && mesDe(e) === mes && doEscopo(e.responsavel))
        .map(e => ({ valor: Number(e.valor), status: e.status, conciliacao_ref: e.conciliacao_ref ?? null, responsavel: e.responsavel ?? null, cartao: e.cartao })),
    ] as TransacaoSaldoRow[]
    const porCartao = calcularEfetivoPorCartao(
      planMes.map((p): PlanejamentoSaldoRow => ({
        item: p.item, responsavel: p.responsavel, valor_previsto: p.valor_previsto,
        valor_real: p.valor_real ?? null, pago: !!p.pago,
      })),
      linhasFatura,
    )
    const gastoCartao = soma(Object.values(porCartao).map(c => c.efetivo))
    const contasMes = soma(contas.filter(p => p.mes_referencia.startsWith(mes)).map(valorConta))
    const receitasMes = receitas.filter(p => p.mes_referencia.startsWith(mes))
    const receitasLivres = receitasMes.filter(p => !ehReceitaParaInvestimento(p))
    const receita = soma(receitasLivres.map(valorReceita))
    const receitaInvestida = soma(receitasMes.filter(ehReceitaParaInvestimento).map(valorReceita))
    const gastoTotal = gastoCartao + contasMes
    const saldo = receita - gastoTotal
    const novas = doMes.filter(ehCompraNova)
    return {
      mes,
      parcial: mes === mesParcial,
      receita: r2(receita),
      receitaRecebida: r2(soma(receitasLivres.map(recebidoDe))),
      gastoCartao: r2(gastoCartao),
      contas: r2(contasMes),
      gastoTotal: r2(gastoTotal),
      ...(receitaInvestida > 0 ? { receitaInvestida: r2(receitaInvestida) } : {}),
      saldo: r2(saldo),
      taxaPoupanca: receita > 0 ? r1((saldo / receita) * 100) : null,
      aportes: r2(soma(aportes.filter(a => a.data_aporte.startsWith(mes)).map(a => Number(a.valor ?? 0)))),
      comprasNovas: novas.length,
      novosParcelamentos: novas.filter(ehParcelada).length,
    }
  })
  const mesesFechados = mensal.filter(m => !m.parcial)

  // ── Gastos extraordinários ──
  // A entrada de um imóvel num mês só levava a média a "faltam R$ 5 mil por
  // mês" em quem fecha no azul. Precisa ser conta avulsa (um mês só, sem
  // parcela) e pesar ao menos meio mês de gasto.
  const limiteExtraordinario = mediana(mesesFechados.map(m => m.gastoTotal)) * PESO_EXTRAORDINARIO
  const mesesDaChave = new Map<string, Set<string>>()
  for (const p of contas) {
    const chave = chaveConta(p)
    mesesDaChave.set(chave, (mesesDaChave.get(chave) ?? new Set<string>()).add(p.mes_referencia.substring(0, 7)))
  }
  const extraordinarias = new Set(contas.filter(p =>
    limiteExtraordinario > 0 &&
    setFechados.has(p.mes_referencia.substring(0, 7)) &&
    valorConta(p) >= limiteExtraordinario &&
    parcelaConta(p) === null &&
    mesesDaChave.get(chaveConta(p))?.size === 1))
  const gastosExtraordinarios = [...extraordinarias]
    .map(p => ({ mes: p.mes_referencia.substring(0, 7), item: rotuloConta(p.item), valor: r2(valorConta(p)) }))
    .sort((a, b) => a.mes.localeCompare(b.mes))
  for (const m of mesesFechados) {
    const total = soma(gastosExtraordinarios.filter(g => g.mes === m.mes).map(g => g.valor))
    if (total > 0) m.gastoExtraordinario = r2(total)
  }

  const comReceita = mesesFechados.filter(m => m.receita > 0)
  const temReceita = comReceita.length > 0

  // Receita, gasto e saldo sobre os mesmos meses: médias de bases diferentes
  // mostravam gasto médio acima da receita média com taxa de poupança positiva.
  const receitaMedia = temReceita ? media(mesesFechados.map(m => m.receita)) : 0
  const gastos = mesesFechados.map(gastoTipico)
  const gastoMedio = media(gastos)
  const receitaInvestidaMedia = media(mesesFechados.map(m => m.receitaInvestida ?? 0))
  const recentes3 = mesesFechados.slice(-3).map(gastoTipico)
  const anteriores3 = mesesFechados.slice(-6, -3).map(gastoTipico)
  const ordenadosPorGasto = mesesFechados
    .map(m => ({ mes: m.mes, valor: r2(gastoTipico(m)) }))
    .filter(m => m.valor > 0)
    .sort((a, b) => b.valor - a.valor)
  const receitaTotal = soma(mesesFechados.map(m => m.receita))
  const taxaPoupancaMedia = receitaTotal > 0
    ? r1((soma(mesesFechados.map(saldoTipico)) / receitaTotal) * 100)
    : null
  const semReceita = temReceita ? mesesFechados.filter(m => m.receita <= 0).map(m => m.mes) : []
  if (semReceita.length > 0) {
    const nomes = semReceita.map(m => {
      const [ano, mes] = m.split('-')
      return `${['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'][Number(mes) - 1]}/${ano.slice(2)}`
    })
    avisos.push(`Sem receita lançada em ${nomes.join(', ')}${escopo === 'casal' ? '' : ` para ${escopo}`}: ${semReceita.length === 1 ? 'esse mês entra' : 'esses meses entram'} com receita zero nas médias e no saldo.`)
  }

  const resumo: MetricasComportamento['resumo'] = {
    receitaMedia: r2(receitaMedia),
    gastoMedio: r2(gastoMedio),
    saldoMedio: temReceita ? r2(media(mesesFechados.map(saldoTipico))) : 0,
    taxaPoupancaMedia,
    mesesNoVermelho: temReceita ? mesesFechados.filter(m => saldoTipico(m) < 0).length : 0,
    tendenciaGastoPct: anteriores3.length > 0 ? variacao(media(recentes3), media(anteriores3)) : null,
    oscilacaoGastoPct: oscilacao(gastos),
    mesMaisCaro: ordenadosPorGasto[0] ?? null,
    mesMaisBarato: ordenadosPorGasto[ordenadosPorGasto.length - 1] ?? null,
    ...(receitaInvestidaMedia > 0 ? { receitaInvestidaMedia: r2(receitaInvestidaMedia) } : {}),
    ...(gastosExtraordinarios.length > 0 ? { gastosExtraordinarios } : {}),
  }

  // ── Receita recorrente × extraordinária (classificação do banco) ──
  // Férias, 13º e cashback engordam a média e a "sobra" de meses isolados.
  const recorrenteDe = (p: Planejamento) => (p.id ? fontes?.planejamento.get(p.id)?.receitaRecorrente : undefined)
  const receitasLivres = receitas.filter(p => !ehReceitaParaInvestimento(p))
  if (temReceita && receitasLivres.some(p => recorrenteDe(p) === false)) {
    const extras = receitasLivres
      .filter(p => recorrenteDe(p) === false && setFechados.has(p.mes_referencia.substring(0, 7)))
      .map(p => ({ mes: p.mes_referencia.substring(0, 7), item: removerPrefixoCartao(p.item).replace(/^\[RECEITA\]\s*/, '').trim(), valor: r2(valorReceita(p)) }))
      .filter(e => e.valor > 0)
      .sort((a, b) => a.mes.localeCompare(b.mes))
    const totalExtras = soma(extras.map(e => e.valor))
    const recorrenteTotal = receitaTotal - totalExtras
    const gastoTotalFechados = soma(gastos)
    resumo.receitaRecorrenteMedia = r2(recorrenteTotal / Math.max(1, mesesFechados.length))
    resumo.receitasExtras = extras
    resumo.taxaPoupancaSemExtras = recorrenteTotal > 0 ? r1(((recorrenteTotal - gastoTotalFechados) / recorrenteTotal) * 100) : null
  }

  // ── Quando gasta (compras novas, pela data da compra) ──
  const novasBase = transacoes.filter(ehCompraNova)
  const mesFoco = fechados[fechados.length - 1]
  const novas = modoMes ? novasBase.filter(t => mesDe(t) === mesFoco) : novasBase
  const novasComData = novas
    .map(t => ({ t, d: lerData(t.data), valor: valorDaCompra(t) }))
    .filter((x): x is { t: Transacao; d: Date; valor: number } => x.d !== null)
  const totalNovas = soma(novasComData.map(x => x.valor))

  const fatia = (rotulo: string, itens: typeof novasComData): FatiaTempo => {
    const total = soma(itens.map(x => x.valor))
    return {
      rotulo,
      total: r2(total),
      quantidade: itens.length,
      pctValor: pct(total, totalNovas),
      pctQuantidade: pct(itens.length, novasComData.length),
      ticketMedio: r2(itens.length ? total / itens.length : 0),
    }
  }
  // Semana começando na segunda: é como as pessoas pensam a semana.
  const diasSemana = [1, 2, 3, 4, 5, 6, 0].map(dia =>
    fatia(DIAS_SEMANA[dia], novasComData.filter(x => x.d.getDay() === dia)))
  const fimDeSemana = novasComData.filter(x => x.d.getDay() === 0 || x.d.getDay() === 6)
  const fasesDoMes = FASES_MES.map(f =>
    fatia(f.rotulo, novasComData.filter(x => x.d.getDate() >= f.de && x.d.getDate() <= f.ate)))
  // Dia da semana × fase do mês: onde o hábito se concentra de verdade.
  const ordemDias = [1, 2, 3, 4, 5, 6, 0]
  const mapaQtd = ordemDias.map(() => FASES_MES.map(() => 0))
  const mapaValor = ordemDias.map(() => FASES_MES.map(() => 0))
  for (const x of novasComData) {
    const i = ordemDias.indexOf(x.d.getDay())
    const j = FASES_MES.findIndex(f => x.d.getDate() >= f.de && x.d.getDate() <= f.ate)
    if (i < 0 || j < 0) continue
    mapaQtd[i][j] += 1
    mapaValor[i][j] += x.valor
  }

  const porDia = new Map<string, { quantidade: number; total: number }>()
  for (const x of novasComData) {
    const chave = format(x.d, 'yyyy-MM-dd')
    const atual = porDia.get(chave) ?? { quantidade: 0, total: 0 }
    atual.quantidade += 1
    atual.total += x.valor
    porDia.set(chave, atual)
  }
  const diasIntensos = [...porDia.entries()]
    .filter(([, v]) => v.quantidade >= 5)
    .sort((a, b) => b[1].quantidade - a[1].quantidade || b[1].total - a[1].total)
    .slice(0, 6)
    .map(([data, v]) => ({ data, quantidade: v.quantidade, total: r2(v.total) }))

  // Semana do recebimento: datas em que entrou receita na janela.
  const datasRecebimento: Date[] = []
  for (const p of receitasLivres) {
    if (p.pago && p.data_pagamento) {
      const d = lerData(p.data_pagamento)
      if (d) datasRecebimento.push(d)
    }
    for (const iso of (p.id ? recebimentosPorId.get(p.id)?.datas : undefined) ?? []) {
      const d = lerData(iso)
      if (d) datasRecebimento.push(d)
    }
  }
  datasRecebimento.sort((a, b) => a.getTime() - b.getTime())
  let semanaDoRecebimento: MetricasComportamento['quando']['semanaDoRecebimento'] = null
  if (datasRecebimento.length >= 2 && totalNovas > 0) {
    const DIA_MS = 86_400_000
    let naSemana = 0
    for (const x of novasComData) {
      // Último recebimento até a data da compra.
      let ultimo: Date | null = null
      for (const d of datasRecebimento) {
        if (d.getTime() <= x.d.getTime()) ultimo = d
        else break
      }
      if (ultimo && (x.d.getTime() - ultimo.getTime()) / DIA_MS <= 6) naSemana += x.valor
    }
    // O esperado é a fatia dos dias do período coberta pelas janelas de 7 dias:
    // com um salário por mês ~23%, com dois (dia 5 e dia 20) ~45%. Um valor
    // fixo faria um gasto distribuído por igual parecer "queimar ao entrar".
    const tempos = novasComData.map(x => x.d.getTime())
    const inicioPeriodo = Math.min(...tempos)
    const fimPeriodo = Math.max(...tempos)
    let diasPeriodo = 0
    let diasCobertos = 0
    for (let t = inicioPeriodo; t <= fimPeriodo; t += DIA_MS) {
      diasPeriodo += 1
      // Arredonda: virada de horário de verão deixa o passo com 23/25 h.
      if (datasRecebimento.some(d => {
        const dias = Math.round((t - d.getTime()) / DIA_MS)
        return dias >= 0 && dias <= 6
      })) diasCobertos += 1
    }
    const contagemDias = new Map<number, number>()
    for (const d of datasRecebimento) contagemDias.set(d.getDate(), (contagemDias.get(d.getDate()) ?? 0) + 1)
    semanaDoRecebimento = {
      pctValor: pct(naSemana, totalNovas),
      esperadoPct: diasPeriodo > 0 ? Math.round((diasCobertos / diasPeriodo) * 100) : 23,
      diasDeRecebimento: [...contagemDias.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([dia]) => dia).sort((a, b) => a - b),
    }
  }

  // ── Tamanho das compras ──
  const valoresNovas = novas.map(valorDaCompra)
  const totalValorNovas = soma(valoresNovas)
  let piso = 0
  const faixas = FAIXAS_TICKET.map(f => {
    const de = piso
    piso = f.ate
    const itens = valoresNovas.filter(v => v > de && v <= f.ate)
    return {
      faixa: f.faixa,
      quantidade: itens.length,
      total: r2(soma(itens)),
      pctQuantidade: pct(itens.length, valoresNovas.length),
      pctValor: pct(soma(itens), totalValorNovas),
    }
  })
  const micro = valoresNovas.filter(v => v <= LIMITE_MICROGASTO)
  const mesesComCompra = modoMes ? 1 : Math.max(1, new Set(novas.map(mesDe)).size)

  // ── Onde gasta: frequência por estabelecimento ──
  const estabMap = new Map<string, { rotulos: Map<string, number>; categoria: Map<string, number>; quantidade: number; total: number; meses: Set<string> }>()
  for (const t of novas) {
    const { chave, rotulo } = chaveEstabelecimento(t)
    const atual = estabMap.get(chave) ?? { rotulos: new Map(), categoria: new Map(), quantidade: 0, total: 0, meses: new Set<string>() }
    atual.rotulos.set(rotulo, (atual.rotulos.get(rotulo) ?? 0) + 1)
    const cat = t.categoria || 'Sem categoria'
    atual.categoria.set(cat, (atual.categoria.get(cat) ?? 0) + 1)
    atual.quantidade += 1
    atual.total += valorDaCompra(t)
    atual.meses.add(mesDe(t))
    estabMap.set(chave, atual)
  }
  const maisFrequente = (m: Map<string, number>) => [...m.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? ''
  const estabelecimentos: Estabelecimento[] = [...estabMap.values()]
    .filter(e => e.quantidade >= 2)
    .sort((a, b) => b.quantidade - a.quantidade || b.total - a.total)
    .slice(0, 15)
    .map(e => ({
      nome: maisFrequente(e.rotulos),
      categoria: maisFrequente(e.categoria),
      quantidade: e.quantidade,
      total: r2(e.total),
      ticketMedio: r2(e.total / e.quantidade),
      mesesPresente: e.meses.size,
    }))

  // ── Categorias (cartão + contas reais, meses fechados) ──
  const catMes = new Map<string, Map<string, number>>()
  const somarCat = (cat: string | null, mes: string, valor: number) => {
    if (!setFechados.has(mes)) return
    const c = cat || 'Sem categoria'
    const m = catMes.get(c) ?? new Map<string, number>()
    m.set(mes, (m.get(mes) ?? 0) + valor)
    catMes.set(c, m)
  }
  for (const t of transacoes) somarCat(t.categoria, mesDe(t), t.valor)
  for (const p of contas) if (!extraordinarias.has(p)) somarCat(p.categoria, p.mes_referencia.substring(0, 7), valorConta(p))
  const totalCategorias = soma([...catMes.values()].flatMap(m => [...m.values()]))
  const recentesMeses = fechados.slice(-3)
  const anterioresMeses = fechados.slice(0, -3)
  const categorias: CategoriaComportamento[] = [...catMes.entries()]
    .map(([categoria, m]) => {
      const serie = fechados.map(mes => m.get(mes) ?? 0)
      const total = soma(serie)
      const mediaRecente = media(recentesMeses.map(mes => m.get(mes) ?? 0))
      const mediaAnterior = media(anterioresMeses.map(mes => m.get(mes) ?? 0))
      return {
        categoria,
        total: r2(total),
        pct: pct(total, totalCategorias),
        mediaMensal: r2(total / fechados.length),
        mediaRecente: r2(mediaRecente),
        mediaAnterior: r2(mediaAnterior),
        variacaoPct: anterioresMeses.length ? variacao(mediaRecente, mediaAnterior) : null,
        oscilacaoPct: oscilacao(serie),
        mesesComGasto: serie.filter(v => v > 0).length,
      }
    })
    .filter(c => c.total > 0)
    .sort((a, b) => b.total - a.total)
    .slice(0, 15)

  // ── Quem gasta (cartão) ──
  const respMap = new Map<string, { total: number; quantidade: number; valorNovas: number }>()
  for (const t of transacoes.filter(t => setFechados.has(mesDe(t)))) {
    const nome = t.responsavel || 'Sem responsável'
    const atual = respMap.get(nome) ?? { total: 0, quantidade: 0, valorNovas: 0 }
    atual.total += t.valor
    if (ehCompraNova(t)) {
      atual.quantidade += 1
      atual.valorNovas += valorDaCompra(t)
    }
    respMap.set(nome, atual)
  }
  const totalResp = soma([...respMap.values()].map(v => v.total))
  const responsaveis = [...respMap.entries()]
    .map(([nome, v]) => ({
      nome,
      total: r2(v.total),
      pct: pct(v.total, totalResp),
      quantidade: v.quantidade,
      ticketMedio: r2(v.quantidade ? v.valorNovas / v.quantidade : 0),
    }))
    .sort((a, b) => b.total - a.total)

  // ── Parcelamentos ──
  const parceladas = novas.filter(ehParcelada)
  const ultimaFaturaPorCartao = new Map<string, string>()
  const tetoFatura = somarMes(mesParcial, 1)
  // Em meses do planejamento: a fatura aberta é a do mês corrente; a do mês
  // seguinte só existe se já começou a receber compras.
  for (const t of transacoesEscopo) {
    const mes = mesDe(t)
    const cartao = t.cartao ?? 'nubank'
    if (mes > tetoFatura) continue
    if (mes > (ultimaFaturaPorCartao.get(cartao) ?? '')) ultimaFaturaPorCartao.set(cartao, mes)
  }
  const compromisso = new Map<string, number>()
  for (const t of transacoesEscopo) {
    const cartao = t.cartao ?? 'nubank'
    const base = ultimaFaturaPorCartao.get(cartao)
    if (!base || mesDe(t) !== base || !ehParcelada(t)) continue
    const parcela = parcelaDe(t)
    const restantes = (parcela?.total ?? 1) - (parcela?.atual ?? 1)
    // Fatura de um mês à frente já importada (a fatura aberta): as parcelas
    // de compras antigas (2/N em diante) lançadas nela também são compromisso
    // daquele mês. A 1ª parcela é compra nova do mês e já entra no gasto
    // típico do próximo mês; contá-la aqui também a descontaria duas vezes.
    const incluiAtual = base > mesParcial && !ehCompraNova(t)
    for (let k = incluiAtual ? 0 : 1; k <= restantes; k++) {
      const mes = somarMes(base, k)
      if (mes > somarMes(mesParcial, 7)) break
      compromisso.set(mes, (compromisso.get(mes) ?? 0) + t.valor)
    }
  }
  const compromissoFuturo = [...compromisso.entries()]
    .filter(([mes]) => mes > mesParcial)
    .sort((a, b) => a[0].localeCompare(b[0]))
    .slice(0, 6)
    .map(([mes, valor]) => ({ mes, valor: r2(valor) }))

  // ── Planejamento: aderência e pontualidade ──
  const contasFechadas = contas.filter(p => !extraordinarias.has(p) && setFechados.has(p.mes_referencia.substring(0, 7)))
  const pagas = contasFechadas.filter(p => p.pago)
  const previstoPagas = soma(pagas.map(p => Number(p.valor_previsto ?? 0)))
  const realizadoPagas = soma(pagas.map(p => Number(p.valor_real ?? p.valor_previsto ?? 0)))
  const atrasos: number[] = []
  let comDatas = 0
  for (const p of pagas) {
    const venc = lerData(p.data_vencimento)
    const pag = lerData(p.data_pagamento)
    if (!venc || !pag) continue
    comDatas += 1
    const dias = Math.round((pag.getTime() - venc.getTime()) / 86_400_000)
    if (dias > 0) atrasos.push(dias)
  }
  const porItem = new Map<string, { rotulo: string; categoria: string; avaliados: number; estouros: number[] }>()
  for (const p of pagas) {
    const previsto = Number(p.valor_previsto ?? 0)
    if (previsto <= 0) continue
    const rotulo = rotuloConta(p.item)
    const chave = chaveConta(p)
    const atual = porItem.get(chave) ?? { rotulo, categoria: p.categoria || 'Sem categoria', avaliados: 0, estouros: [] }
    atual.avaliados += 1
    const real = Number(p.valor_real ?? previsto)
    if (real > previsto * 1.05 && real - previsto >= 5) atual.estouros.push(real - previsto)
    porItem.set(chave, atual)
  }
  const itensQueEstouram: ItemQueEstoura[] = [...porItem.values()]
    .filter(i => i.estouros.length >= 2 && i.estouros.length / i.avaliados >= 0.5)
    .sort((a, b) => soma(b.estouros) - soma(a.estouros))
    .slice(0, 6)
    .map(i => ({
      item: i.rotulo,
      categoria: i.categoria,
      mesesEstourados: i.estouros.length,
      mesesAvaliados: i.avaliados,
      excessoMedio: r2(media(i.estouros)),
    }))
  const vencidasEmAberto = contas.filter(p => !p.pago && p.data_vencimento && p.data_vencimento < hojeIso).length

  // ── Assinaturas ──
  const assinaturasAtivas = (dados.assinaturas ?? []).filter(a =>
    a.ativa && doEscopo(a.responsavel) && !(a.pausada_ate && a.pausada_ate > hojeIso))
  const custoAssinaturas = soma(assinaturasAtivas.map(a => Number(a.valor ?? 0)))

  // ── Fixo × variável (média dos meses fechados) ──
  // Conta recorrente = aparece na maioria dos meses fechados (60%); as demais
  // são gastos fora da rotina. Assinaturas são cobradas no cartão, então saem
  // das compras novas para não contarem duas vezes.
  const nFechados = Math.max(1, fechados.length)
  const mesesPorConta = new Map<string, Set<string>>()
  for (const p of contasFechadas) {
    if (valorConta(p) <= 0) continue
    const chave = chaveConta(p)
    const meses = mesesPorConta.get(chave) ?? new Set<string>()
    meses.add(p.mes_referencia.substring(0, 7))
    mesesPorConta.set(chave, meses)
  }
  const minimoRecorrente = Math.max(1, Math.ceil(fechados.length * 0.6))
  const ehRecorrente = (p: Planejamento) =>
    (mesesPorConta.get(chaveConta(p))?.size ?? 0) >= minimoRecorrente
  const contasFixas = soma(contasFechadas.filter(ehRecorrente).map(valorConta)) / nFechados
  const contasVariaveis = soma(contasFechadas.filter(p => !ehRecorrente(p)).map(valorConta)) / nFechados
  const transacoesFechadas = transacoes.filter(t => setFechados.has(mesDe(t)))
  const parcelasAntigas = soma(transacoesFechadas.filter(t => !ehCompraNova(t)).map(t => t.valor)) / nFechados
  const comprasDoMes = soma(transacoesFechadas.filter(ehCompraNova).map(t => t.valor)) / nFechados
  const assinaturasNoCartao = Math.min(custoAssinaturas, comprasDoMes)
  // A fatura efetiva é o valor pago, que pode diferir da soma das compras
  // (estornos, encargos, pagamento de outro valor): a diferença entra à parte
  // para fixo + variável fechar com o gasto médio.
  const ajusteFatura = media(mesesFechados.map(m => m.gastoCartao)) - (parcelasAntigas + comprasDoMes)
  const totalFixo = contasFixas + parcelasAntigas + assinaturasNoCartao
  const totalVariavel = comprasDoMes - assinaturasNoCartao + ajusteFatura + contasVariaveis
  const fixoVariavel: FixoVariavel = {
    fixo: {
      contas: r2(contasFixas),
      parcelas: r2(parcelasAntigas),
      assinaturas: r2(assinaturasNoCartao),
      total: r2(totalFixo),
    },
    variavel: {
      cartao: r2(comprasDoMes - assinaturasNoCartao),
      ajusteFatura: r2(ajusteFatura),
      contas: r2(contasVariaveis),
      total: r2(totalVariavel),
    },
    pctFixo: pct(totalFixo, totalFixo + totalVariavel),
  }

  // ── Próximo mês: o que já está comprometido e o que sobra para decidir ──
  // O planejamento é carregado sem limite à frente: se o mês seguinte já foi
  // planejado, valem os valores lançados; senão, as médias.
  const mesProximo = somarMes(mesParcial, 1)
  const planejadoProximo = dados.planejamento.filter(p =>
    (p.mes_referencia ?? '').startsWith(mesProximo) && doEscopo(p.responsavel))
  const receitaPlanejada = soma(planejadoProximo
    .filter(p => ehReceita(p) && !ehReceitaParaInvestimento(p)).map(valorReceita))
  const investidaProxima = soma(planejadoProximo.filter(ehReceitaParaInvestimento).map(valorReceita))
  const contasPlanejadas = planejadoProximo.filter(p => ehDespesaReal(p.item))
  // As receitas destinadas a investimentos não ficam livres para gastar.
  const receitaProxima = receitaPlanejada > 0 ? receitaPlanejada : receitaMedia
  // Um mês planejado só em parte não pode esconder contas que sempre vêm:
  // as recorrentes ainda não lançadas entram pela média.
  const chavesPlanejadas = new Set(contasPlanejadas.map(chaveConta))
  // Conta parcelada cuja última parcela já passou ("Formatura 5/5") não volta.
  const ultimaPorChave = new Map<string, Planejamento>()
  for (const p of contas) {
    const atual = ultimaPorChave.get(chaveConta(p))
    if (!atual || p.mes_referencia > atual.mes_referencia) ultimaPorChave.set(chaveConta(p), p)
  }
  const encerrada = (p: Planejamento) => {
    const ultima = ultimaPorChave.get(chaveConta(p))
    const parcela = ultima ? parcelaConta(ultima) : null
    return !!parcela && parcela.atual >= parcela.total && ultima!.mes_referencia.substring(0, 7) < mesProximo
  }
  const recorrentesFaltando = soma(contasFechadas
    .filter(p => ehRecorrente(p) && !encerrada(p) && !chavesPlanejadas.has(chaveConta(p)))
    .map(valorConta)) / nFechados
  const contasProximas = contasPlanejadas.length > 0
    ? soma(contasPlanejadas.map(p => Number(p.valor_previsto ?? 0))) + recorrentesFaltando
    : contasFixas
  const parcelasProximas = compromissoFuturo.find(c => c.mes === mesProximo)?.valor ?? 0
  const margemLivre = receitaProxima - contasProximas - parcelasProximas - custoAssinaturas
  // Com o mês planejado, as contas fora da rotina já estão nas contas lançadas.
  const variavelHabitual = (comprasDoMes - assinaturasNoCartao) + ajusteFatura + (contasPlanejadas.length > 0 ? 0 : contasVariaveis)
  const [anoProx, mesProx] = mesProximo.split('-').map(Number)
  const semanasProximo = new Date(anoProx, mesProx, 0).getDate() / 7
  const proximoMes: ProximoMes | null = receitaProxima > 0
    ? {
        mes: mesProximo,
        receita: r2(receitaProxima),
        receitaFonte: receitaPlanejada > 0 ? 'planejada' : 'media',
        ...(investidaProxima > 0 ? { receitaInvestida: r2(investidaProxima) } : {}),
        contas: r2(contasProximas),
        contasFonte: contasPlanejadas.length === 0 ? 'media' : recorrentesFaltando > 0 ? 'planejadas_e_media' : 'planejadas',
        parcelas: r2(parcelasProximas),
        assinaturas: r2(custoAssinaturas),
        margemLivre: r2(margemLivre),
        variavelHabitual: r2(variavelHabitual),
        folga: r2(margemLivre - variavelHabitual),
        tetoSemanal: r2(Math.max(0, margemLivre) / semanasProximo),
      }
    : null

  // ── Investimentos (só na visão do casal) ──
  const totalAportado = soma(aportes.filter(a => setFechados.has(a.data_aporte.substring(0, 7))).map(a => Number(a.valor ?? 0)))
  const ultimoSaldo = new Map<string, { data: string; saldo: number }>()
  for (const a of visaoCasal ? dados.aportes ?? [] : []) {
    if (a.saldo_atual === null || a.saldo_atual === undefined) continue
    const atual = ultimoSaldo.get(a.investimento_id)
    if (!atual || a.data_aporte > atual.data) ultimoSaldo.set(a.investimento_id, { data: a.data_aporte, saldo: Number(a.saldo_atual) })
  }

  const saldoInvestido = ultimoSaldo.size ? r2(soma([...ultimoSaldo.values()].map(v => v.saldo))) : null

  // ── Compras fora do padrão ──
  // A mediana de cada categoria vem da janela inteira: no modo "último mês",
  // uma compra é "fora do padrão" em relação ao normal, não ao próprio mês.
  const valoresPorCategoria = new Map<string, number[]>()
  for (const t of novasBase) {
    const c = t.categoria || 'Sem categoria'
    const lista = valoresPorCategoria.get(c) ?? []
    lista.push(valorDaCompra(t))
    valoresPorCategoria.set(c, lista)
  }
  const medianas = new Map([...valoresPorCategoria.entries()].filter(([, v]) => v.length >= 4).map(([c, v]) => [c, mediana(v)]))
  const comprasAtipicas: CompraAtipica[] = novas
    .map(t => {
      const valor = valorDaCompra(t)
      const med = medianas.get(t.categoria || 'Sem categoria')
      return { t, valor, vezes: med && med > 0 ? valor / med : 0 }
    })
    .filter(x => x.vezes >= 4 && x.valor >= 150)
    .sort((a, b) => b.valor - a.valor)
    .slice(0, 8)
    .map(x => ({
      data: x.t.data,
      descricao: (x.t.descricao_personalizada || x.t.descricao).slice(0, 50),
      categoria: x.t.categoria || 'Sem categoria',
      responsavel: x.t.responsavel,
      valor: r2(x.valor),
      vezesMediana: r1(x.vezes),
      parcelada: ehParcelada(x.t),
    }))

  // ── Estornos e desejos ──
  const estornos = visaoCasal
    ? (dados.estornos ?? []).filter(e => setTodos.has(mesDe(e)))
    : []
  const desejos = dados.desejos ?? []
  const realizadosNoPeriodo = desejos.filter(d => d.realizado && d.realizado_em && setTodos.has(d.realizado_em.substring(0, 7)))

  // ── Sinais do banco ──
  const sinais = fontes ? calcularSinais(fontes, { doEscopo, visaoCasal, setTodos, setFechados, avisos }) : undefined
  if (!visaoCasal) {
    const conjunto = dados.transacoes.filter(t =>
      Number(t.valor) > 0 && normalizarPessoa(t.responsavel) === 'conjunto' && setFechados.has(mesDe(t)))
    const total = soma(conjunto.map(t => Number(t.valor)))
    if (total > 0) {
      avisos.push(`As compras do Conjunto (${brl(total / Math.max(1, fechados.length))} por mês em média, ${conjunto.length} lançamentos no período) ficam fora desta visão individual.`)
    }
  }

  const metricas: MetricasComportamento = {
    geradoEm: new Date().toISOString(),
    escopo,
    modo: modoMes ? 'ultimo_mes' : 'meses',
    mesFoco: modoMes ? calcularMesFoco(fechados, transacoes, mensal) : null,
    periodo: {
      inicio: fechados[0],
      fim: fechados[fechados.length - 1],
      mesesFechados: fechados.length,
      mesParcial,
      primeiroMesComDados: inicioUso ?? (primeiroMesComDados ? primeiroMesComDados.substring(0, 7) : null),
    },
    mensal,
    fixoVariavel,
    proximoMes,
    resumo,
    saude: { nota: 0, indicadores: [] },
    quando: {
      diasSemana,
      fimDeSemanaPctValor: pct(soma(fimDeSemana.map(x => x.valor)), totalNovas),
      fimDeSemanaPctQuantidade: pct(fimDeSemana.length, novasComData.length),
      fasesDoMes,
      comprasPorDiaAtivo: r1(porDia.size ? novasComData.length / porDia.size : 0),
      diasComCompra: porDia.size,
      diasIntensos,
      semanaDoRecebimento,
      mapaCalor: {
        dias: ordemDias.map(d => DIAS_SEMANA[d].slice(0, 3)),
        fases: FASES_MES.map(f => f.rotulo.replace('Dias ', '')),
        quantidade: mapaQtd,
        valor: mapaValor.map(l => l.map(r2)),
      },
    },
    ticket: {
      faixas,
      ticketMedio: r2(valoresNovas.length ? totalValorNovas / valoresNovas.length : 0),
      ticketMediano: r2(mediana(valoresNovas)),
      microgastos: {
        limite: LIMITE_MICROGASTO,
        quantidade: micro.length,
        total: r2(soma(micro)),
        mediaMensal: r2(soma(micro) / mesesComCompra),
        pctDoValor: pct(soma(micro), totalValorNovas),
      },
    },
    estabelecimentos,
    categorias,
    responsaveis,
    parcelamentos: {
      comprasParceladas: parceladas.length,
      pctComprasParceladas: pct(parceladas.length, novas.length),
      valorFinanciado: r2(soma(parceladas.map(valorDaCompra))),
      mediaParcelas: r1(media(parceladas.map(t => parcelaDe(t)?.total ?? 1))),
      compromissoFuturo,
      pctReceitaProximoMes: receitaMedia > 0 && compromissoFuturo.length > 0 ? pct(parcelasProximas, receitaMedia) : null,
    },
    planejamento: {
      previstoMedio: r2(soma(contasFechadas.map(p => Number(p.valor_previsto ?? 0))) / fechados.length),
      realizadoMedio: r2(soma(contasFechadas.map(valorConta)) / fechados.length),
      aderenciaPct: previstoPagas > 0 ? pct(realizadoPagas, previstoPagas) : null,
      itensQueEstouram,
      contasPagas: pagas.length,
      contasComDatas: comDatas,
      pagasComAtraso: atrasos.length,
      atrasoMedioDias: r1(media(atrasos)),
      vencidasEmAberto,
    },
    assinaturas: {
      ativas: assinaturasAtivas.length,
      custoMensal: r2(custoAssinaturas),
      pctDaReceita: receitaMedia > 0 ? pct(custoAssinaturas, receitaMedia) : null,
      maiores: [...assinaturasAtivas]
        .sort((a, b) => Number(b.valor) - Number(a.valor))
        .slice(0, 6)
        .map(a => ({ nome: a.nome, valor: r2(Number(a.valor)), categoria: a.categoria || 'Outros' })),
    },
    investimentos: {
      totalAportado: r2(totalAportado),
      mediaMensal: r2(totalAportado / fechados.length),
      mesesComAporte: mesesFechados.filter(m => m.aportes > 0).length,
      // Sobre tudo o que entrou: o aporte sai também da receita destinada a ele.
      pctDaReceita: receitaMedia > 0 && visaoCasal ? pct(totalAportado / fechados.length, receitaMedia + receitaInvestidaMedia) : null,
      saldoInformado: saldoInvestido,
      mesesDeReserva: saldoInvestido !== null && gastoMedio > 0 ? r1(saldoInvestido / gastoMedio) : null,
    },
    comprasAtipicas,
    estornos: { quantidade: estornos.length, total: r2(soma(estornos.map(e => Math.abs(Number(e.valor ?? 0))))) },
    desejos: {
      pendentes: desejos.filter(d => !d.realizado).length,
      valorPendente: r2(soma(desejos.filter(d => !d.realizado).map(d => Number(d.valor_estimado ?? 0)))),
      realizadosNoPeriodo: realizadosNoPeriodo.length,
      valorRealizado: r2(soma(realizadosNoPeriodo.map(d => Number(d.valor_estimado ?? 0)))),
    },
    qualidade: {
      comprasSemCategoriaPct: pct(novas.filter(t => !t.categoria).length, novas.length),
      comprasAnalisadas: novas.length,
      avisos,
    },
    ...(sinais ? { sinais } : {}),
  }

  if (comReceita.length === 0) {
    avisos.push('Nenhuma receita lançada no período: taxa de poupança e saldo não podem ser avaliados.')
  }
  if (comDatas === 0 && pagas.length > 0) {
    avisos.push('As contas pagas não têm data de pagamento registrada: a pontualidade não pôde ser medida.')
  }

  metricas.saude = avaliarSaude(metricas, comDatas)
  return metricas
}

// ─── Sinais do banco ─────────────────────────────────────────────────────────

/**
 * Achados das views do banco, recortados pelo escopo da análise. Os de
 * cobrança (recorrências, duplicadas) olham as últimas faturas, qualquer que
 * seja a janela: são para agir agora. Os de qualidade seguem a janela.
 */
export function calcularSinais(
  fontes: FontesBanco,
  ctx: {
    doEscopo: (resp: string | null | undefined) => boolean
    visaoCasal: boolean
    setTodos: Set<string>
    setFechados: Set<string>
    avisos: string[]
  },
): SinaisBanco {
  const { doEscopo, visaoCasal, setTodos, setFechados, avisos } = ctx
  const daPessoa = (resp: string | null) => visaoCasal || (resp !== null && doEscopo(resp))

  if (fontes.falhas.length > 0) {
    avisos.push('Parte das conferências feitas no banco (assinaturas, estornos, categorias) não pôde ser lida agora; a análise usa só os lançamentos.')
  }

  // Cobranças recorrentes. A mesma assinatura pode aparecer com dois
  // descritores na fatura ("Netflix.Com" e "Netflix Entretenimento").
  const recorrencias = fontes.recorrencias.filter(r => daPessoa(r.responsavel))
  const cadastradas = new Set(recorrencias
    .filter(r => r.assinaturaId && (r.situacao === 'cadastrada' || r.situacao === 'preco_diferente'))
    .map(r => r.assinaturaId))
  const porAssinatura = <T>(lista: typeof recorrencias, mapa: (r: (typeof recorrencias)[number]) => T): T[] => {
    const vistos = new Set<string>()
    return lista.filter(r => {
      const chave = r.assinaturaId ?? r.descricao
      if (vistos.has(chave)) return false
      vistos.add(chave)
      return true
    }).map(mapa)
  }
  const cobrancas = recorrencias.filter(r => r.tipo === 'cobranca')
  const cobrancasRecorrentes: SinaisBanco['cobrancasRecorrentes'] = {
    cadastradasCobradas: cadastradas.size,
    naoCadastradas: cobrancas
      .filter(r => r.situacao === 'nao_cadastrada')
      .sort((a, b) => b.valorUltimo - a.valorUltimo)
      .slice(0, 6)
      .map(r => ({ descricao: r.descricao.slice(0, 40), valor: r2(r.valorUltimo), faturas: r.faturas, categoria: r.categoria || 'Sem categoria', responsavel: r.responsavel })),
    pausadasCobradas: porAssinatura(cobrancas.filter(r => r.situacao === 'inativa_cobrada'), r => ({
      nome: r.assinaturaNome ?? r.descricao, valor: r2(r.valorUltimo), ultimaCobranca: r.ultimaData, categoria: r.categoria || 'Sem categoria',
    })),
    precoDiferente: porAssinatura(cobrancas.filter(r => r.situacao === 'preco_diferente'), r => ({
      nome: r.assinaturaNome ?? r.descricao, valorCadastrado: r2(r.assinaturaValor ?? 0), valorCobrado: r2(r.valorUltimo),
    })),
    iofMensal: r2(soma(recorrencias.filter(r => r.tipo === 'iof').map(r => r.valorUltimo))),
    categoriaInconsistente: cobrancas
      .filter(r => r.categoriasUsadas > 1)
      .slice(0, 5)
      .map(r => ({ descricao: r.descricao.slice(0, 40), categorias: r.listaCategorias ?? '' })),
  }

  const cobrancasDuplicadas = fontes.duplicadas
    .filter(d => daPessoa(d.responsavel) && d.valorAMais > 0)
    .slice(0, 5)
    .map(d => ({ descricao: d.descricao.slice(0, 40), valor: r2(d.valor), data: d.data, vezes: d.vezes, valorAMais: r2(d.valorAMais) }))

  // Estornos não têm responsável: só na visão do casal.
  const estornosJanela = visaoCasal ? fontes.estornos.filter(e => setTodos.has(mesDoOrcamento(e.projetoFatura))) : []
  const estornos: SinaisBanco['estornos'] = {
    pareados: estornosJanela.filter(e => e.situacao === 'pareado').length,
    comprasDevolvidas: estornosJanela
      .filter(e => e.situacao === 'original_ativo')
      .map(e => ({ descricao: (e.originalDescricao ?? e.descricao).slice(0, 40), valor: r2(e.valor), data: e.data })),
    semPar: estornosJanela.filter(e => e.situacao === 'sem_par').length,
    duplicados: estornosJanela
      .filter(e => e.situacao === 'duplicado')
      .map(e => ({ descricao: e.descricao.slice(0, 40), valor: r2(e.valor), data: e.data })),
  }

  // Categorização: compras da janela com categoria a revisar ou vazia.
  const cat = fontes.categorizacao.filter(c => setTodos.has(mesDoOrcamento(c.mes)) && (visaoCasal || doEscopo(c.responsavel)))
  const valorTotal = soma(cat.map(c => c.valor))
  const valorDuvidoso = soma(cat.map(c => c.revisaoPendenteValor + c.semCategoriaValor))
  const categorizacao = {
    comprasDuvidosas: soma(cat.map(c => c.revisaoPendente + c.semCategoria)),
    valorDuvidoso: r2(valorDuvidoso),
    pctDoValor: pct(valorDuvidoso, valorTotal),
  }
  if (categorizacao.pctDoValor >= 3) {
    avisos.push(`${categorizacao.comprasDuvidosas} compras (${brl(valorDuvidoso)}, ${categorizacao.pctDoValor}% do valor do período) estão com categoria a revisar ou sem categoria: os números por categoria podem mudar depois da revisão.`)
  }

  // Fatura paga sem as compras importadas: o gasto entra, o detalhe não.
  const faturasSemDetalhe = visaoCasal
    ? fontes.cobertura
        .filter(c => setFechados.has(c.mes) && c.paga && (c.pctSemDetalhe ?? 0) >= 50)
        .map(c => ({ mes: c.mes, cartao: ROTULO_CARTAO[c.cartao] ?? c.cartao, valorSemDetalhe: r2(c.valorPago - c.valorImportado) }))
    : []
  if (faturasSemDetalhe.length > 0) {
    const lista = faturasSemDetalhe.map(f => `${f.cartao} em ${nomeMes(f.mes)}`).join(', ')
    avisos.push(`Faturas pagas sem compras importadas (${lista}): ${brl(soma(faturasSemDetalhe.map(f => f.valorSemDetalhe)))} entram no gasto, mas não em categorias, lugares nem horários.`)
  }

  return { cobrancasRecorrentes, cobrancasDuplicadas, estornos, categorizacao, faturasSemDetalhe }
}

// ─── Último mês fechado vs. o normal ─────────────────────────────────────────

interface AgregadoMes {
  compras: number
  quantidade: number
  parcelas: number
  parcelasQtd: number
  micro: number
  microQtd: number
  parceladas: number
  financiado: number
  fimDeSemana: number
  categorias: Map<string, number>
  lugares: Map<string, { rotulo: string; quantidade: number; total: number }>
}

/**
 * O último mês fechado contra os 6 anteriores, pelo mês da fatura (a fatura
 * paga no mês). Vai junto a lista completa das linhas dessas faturas, cada
 * uma marcada como compra nova ou parcela em andamento.
 */
function calcularMesFoco(
  fechados: string[],
  transacoes: Transacao[],
  mensal: MesComportamento[],
): MesFoco {
  const mes = fechados[fechados.length - 1]
  const mesesBase = fechados.slice(0, -1)
  const agregados = new Map<string, AgregadoMes>(fechados.map(m => [m, {
    compras: 0, quantidade: 0, parcelas: 0, parcelasQtd: 0, micro: 0, microQtd: 0,
    parceladas: 0, financiado: 0, fimDeSemana: 0, categorias: new Map(), lugares: new Map(),
  }]))
  const lancamentos: LancamentoFatura[] = []

  for (const t of transacoes) {
    const a = agregados.get(mesDe(t))
    if (!a) continue
    const parcela = parcelaDe(t)
    const nova = ehCompraNova(t)
    if (mesDe(t) === mes) {
      lancamentos.push({
        data: (t.data ?? '').substring(0, 10),
        descricao: (t.descricao_personalizada || t.descricao || '').slice(0, 60),
        categoria: t.categoria || 'Sem categoria',
        responsavel: t.responsavel || '',
        cartao: t.cartao ?? 'nubank',
        valor: r2(t.valor),
        parcela: parcela && parcela.total > 1 ? `${parcela.atual}/${parcela.total}` : null,
        tipo: nova ? 'compra_nova' : 'parcela_em_andamento',
      })
    }
    if (!nova) {
      a.parcelas += t.valor
      a.parcelasQtd += 1
      continue
    }
    const valor = valorDaCompra(t)
    a.compras += valor
    a.quantidade += 1
    if (valor <= LIMITE_MICROGASTO) { a.micro += valor; a.microQtd += 1 }
    if (ehParcelada(t)) { a.parceladas += 1; a.financiado += valor }
    const dia = lerData(t.data)?.getDay()
    if (dia === 0 || dia === 6) a.fimDeSemana += valor
    const cat = t.categoria || 'Sem categoria'
    a.categorias.set(cat, (a.categorias.get(cat) ?? 0) + valor)
    const { chave, rotulo } = chaveEstabelecimento(t)
    const lugar = a.lugares.get(chave) ?? { rotulo, quantidade: 0, total: 0 }
    lugar.quantidade += 1
    lugar.total += valor
    a.lugares.set(chave, lugar)
  }
  lancamentos.sort((x, y) => x.data.localeCompare(y.data) || y.valor - x.valor)

  const atual = agregados.get(mes)!
  // Meses sem nenhuma compra (antes de o app ser usado) não são "normal".
  const base = mesesBase.map(m => agregados.get(m)!).filter(a => a.quantidade + a.parcelasQtd > 0)
  const comCompra = base.filter(a => a.quantidade > 0)
  const comparar = (f: (a: AgregadoMes) => number, blocos = base): Comparativo => {
    const valorBase = media(blocos.map(f))
    return { atual: r2(f(atual)), base: r2(valorBase), variacaoPct: blocos.length ? variacao(f(atual), valorBase) : null }
  }
  const serie = new Map(mensal.map(m => [m.mes, m]))
  const mensalBase = mesesBase.map(m => serie.get(m)).filter((m): m is MesComportamento => !!m)
  // O "normal" (base) usa o valor típico; o mês em foco, o valor cheio.
  const compararSerie = (f: (m: MesComportamento) => number, fBase = f, meses = mensalBase): Comparativo => {
    const valorAtual = serie.get(mes) ? f(serie.get(mes)!) : 0
    const valorBase = media(meses.map(fBase))
    return { atual: r2(valorAtual), base: r2(valorBase), variacaoPct: meses.length ? variacao(valorAtual, valorBase) : null }
  }
  const temReceita = mensalBase.some(m => m.receita > 0) || (serie.get(mes)?.receita ?? 0) > 0

  const nomesCategorias = new Set([...atual.categorias.keys(), ...base.flatMap(a => [...a.categorias.keys()])])
  const categorias = [...nomesCategorias]
    .map(categoria => ({ categoria, ...comparar(a => a.categorias.get(categoria) ?? 0) }))
    .filter(c => c.atual > 0 || c.base > 0)
    .sort((a, b) => Math.max(b.atual, b.base) - Math.max(a.atual, a.base))
    .slice(0, 10)

  const estabelecimentos = [...atual.lugares.entries()]
    .sort((a, b) => b[1].quantidade - a[1].quantidade || b[1].total - a[1].total)
    .slice(0, 8)
    .map(([chave, l]) => ({
      nome: l.rotulo,
      quantidade: l.quantidade,
      total: r2(l.total),
      quantidadeBase: r1(media(base.map(a => a.lugares.get(chave)?.quantidade ?? 0))),
    }))

  const novidades = base.length === 0 ? [] : [
    ...[...atual.categorias.entries()]
      .filter(([c, v]) => v >= 50 && base.every(a => !a.categorias.has(c)))
      .map(([c]) => `Categoria ${c}`),
    ...[...atual.lugares.entries()]
      .filter(([chave, l]) => (l.total >= 100 || l.quantidade >= 2) && base.every(a => !a.lugares.has(chave)))
      .sort((a, b) => b[1].total - a[1].total)
      .map(([, l]) => l.rotulo),
  ].slice(0, 6)

  return {
    mes,
    mesesBase: base.length,
    compras: {
      valor: comparar(a => a.compras),
      quantidade: comparar(a => a.quantidade),
      ticketMedio: comparar(a => (a.quantidade ? a.compras / a.quantidade : 0), comCompra),
    },
    parcelasEmAndamento: { valor: comparar(a => a.parcelas), quantidade: atual.parcelasQtd },
    faturas: compararSerie(m => m.gastoCartao),
    contas: compararSerie(m => m.contas, contasTipicas),
    receita: temReceita ? compararSerie(m => m.receita) : null,
    ...([...mensalBase, serie.get(mes)].some(m => (m?.receitaInvestida ?? 0) > 0)
      ? { receitaInvestida: compararSerie(m => m.receitaInvestida ?? 0) }
      : {}),
    saldo: temReceita ? compararSerie(m => m.saldo, saldoTipico) : null,
    microgastos: { valor: comparar(a => a.micro), quantidade: comparar(a => a.microQtd) },
    novosParcelamentos: { quantidade: comparar(a => a.parceladas), valorFinanciado: comparar(a => a.financiado) },
    fimDeSemanaPctValor: comparar(a => (a.compras > 0 ? (a.fimDeSemana / a.compras) * 100 : 0), comCompra),
    categorias,
    estabelecimentos,
    novidades,
    periodoCompras: periodoDasCompras(lancamentos),
    lancamentos,
  }
}

/**
 * De quando a quando são as compras da fatura. A fatura paga em outubro (a
 * que vence em novembro) tem compras de fim de setembro a fim de outubro: sem
 * dizer isso, "outubro" engana quem lê.
 */
function periodoDasCompras(lancamentos: LancamentoFatura[]): { inicio: string; fim: string } | null {
  const novas = lancamentos.filter(l => l.tipo === 'compra_nova' && /^\d{4}-\d{2}-\d{2}$/.test(l.data))
  const base = novas.length > 0 ? novas : lancamentos.filter(l => /^\d{4}-\d{2}-\d{2}$/.test(l.data))
  if (base.length === 0) return null
  const datas = base.map(l => l.data).sort()
  return { inicio: datas[0], fim: datas[datas.length - 1] }
}

// ─── Nota de saúde financeira ────────────────────────────────────────────────

/** Interpola linearmente: `bom` vale 100, `ruim` vale 0. */
function escala(valor: number, bom: number, ruim: number): number {
  if (bom === ruim) return 100
  return Math.round(limitar(((valor - ruim) / (bom - ruim)) * 100))
}

/**
 * Nota 0–100 calculada por regra fixa, não pela IA: o mesmo dado sempre dá a
 * mesma nota, e dá para comparar uma análise com a próxima.
 */
function avaliarSaude(m: MetricasComportamento, contasComDatas: number): MetricasComportamento['saude'] {
  const ind: Array<IndicadorSaude & { peso: number }> = []
  const fmtPct = (n: number) => `${n.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`

  if (m.resumo.taxaPoupancaMedia !== null) {
    ind.push({
      chave: 'poupanca', nome: 'Taxa de poupança', peso: PESOS_SAUDE.poupanca,
      nota: escala(m.resumo.taxaPoupancaMedia, 20, 0),
      medida: `${fmtPct(m.resumo.taxaPoupancaMedia)} da receita sobra`,
      referencia: '20% ou mais é saudável',
    })
    const fechados = m.mensal.filter(x => !x.parcial).length
    if (fechados > 0) {
      ind.push({
        chave: 'vermelho', nome: 'Meses no vermelho', peso: PESOS_SAUDE.vermelho,
        nota: escala(m.resumo.mesesNoVermelho / fechados, 0, 0.5),
        medida: `${m.resumo.mesesNoVermelho} de ${fechados} meses`,
        referencia: 'nenhum mês gastando mais do que entrou',
      })
    }
  }
  // Reserva e aportes só entram para quem usa o módulo de investimentos (e só
  // na visão do casal): sem registro, a nota não deve punir o que não se vê.
  const inv = m.investimentos
  if (inv.mesesDeReserva !== null && inv.mesesDeReserva !== undefined) {
    ind.push({
      chave: 'reserva', nome: 'Reserva de emergência', peso: PESOS_SAUDE.reserva,
      nota: escala(inv.mesesDeReserva, 6, 0),
      medida: `investimentos cobrem ${inv.mesesDeReserva.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} meses de gasto`,
      referencia: '6 meses de gasto ou mais',
    })
  }
  if (inv.pctDaReceita !== null && (inv.saldoInformado !== null || inv.totalAportado > 0)) {
    ind.push({
      chave: 'aportes', nome: 'Investimento regular', peso: PESOS_SAUDE.aportes,
      nota: escala(inv.pctDaReceita, 10, 0),
      medida: `${fmtPct(inv.pctDaReceita)} da receita investida por mês`,
      referencia: '10% da receita ou mais',
    })
  }
  if (m.parcelamentos.pctReceitaProximoMes !== null) {
    ind.push({
      chave: 'parcelas', nome: 'Renda comprometida com parcelas', peso: PESOS_SAUDE.parcelas,
      nota: escala(m.parcelamentos.pctReceitaProximoMes, 10, 40),
      medida: `${fmtPct(m.parcelamentos.pctReceitaProximoMes)} da receita no próximo mês`,
      referencia: 'até 10–15% da receita',
    })
  }
  if (m.periodo.mesesFechados >= 3 && m.resumo.gastoMedio > 0) {
    ind.push({
      chave: 'estabilidade', nome: 'Estabilidade dos gastos', peso: PESOS_SAUDE.estabilidade,
      nota: escala(m.resumo.oscilacaoGastoPct, 10, 50),
      medida: `oscilação de ${fmtPct(m.resumo.oscilacaoGastoPct)} entre meses`,
      referencia: 'até 10% de oscilação',
    })
  }
  if (m.resumo.tendenciaGastoPct !== null) {
    ind.push({
      chave: 'tendencia', nome: 'Tendência dos gastos', peso: PESOS_SAUDE.tendencia,
      nota: escala(m.resumo.tendenciaGastoPct, 0, 25),
      medida: `${m.resumo.tendenciaGastoPct > 0 ? '+' : ''}${fmtPct(m.resumo.tendenciaGastoPct)} nos últimos 3 meses`,
      referencia: 'estável ou em queda',
    })
  }
  if (contasComDatas > 0) {
    ind.push({
      chave: 'pontualidade', nome: 'Pontualidade nas contas', peso: PESOS_SAUDE.pontualidade,
      nota: escala(m.planejamento.pagasComAtraso / contasComDatas, 0, 0.3),
      medida: `${m.planejamento.pagasComAtraso} de ${contasComDatas} contas com data de pagamento foram pagas com atraso`,
      referencia: 'todas em dia',
    })
  }
  if (m.planejamento.aderenciaPct !== null) {
    ind.push({
      chave: 'orcamento', nome: 'Disciplina com o orçamento', peso: PESOS_SAUDE.orcamento,
      nota: escala(m.planejamento.aderenciaPct, 100, 130),
      medida: `realizado = ${fmtPct(m.planejamento.aderenciaPct)} do previsto`,
      referencia: 'até 100% do previsto',
    })
  }

  const pesoTotal = soma(ind.map(i => i.peso))
  const nota = pesoTotal > 0 ? Math.round(soma(ind.map(i => i.nota * i.peso)) / pesoTotal) : 0
  return {
    nota,
    indicadores: ind.map(i => ({ chave: i.chave, nome: i.nome, nota: i.nota, medida: i.medida, referencia: i.referencia })),
  }
}
