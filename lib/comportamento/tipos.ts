/**
 * Tipos da Análise de Comportamento, compartilhados entre a rota
 * (/api/analise-comportamento) e a tela (/analise-comportamento).
 *
 * Fica separado do motor de métricas e do analista para a tela não arrastar
 * código de servidor (cliente do Gemini, leitura do banco) para o bundle.
 */

/**
 * Janela da análise em meses. `1` é especial: o último mês fechado, com todas
 * as compras das faturas pagas nele, comparado com os 6 meses anteriores (o
 * "normal" da pessoa).
 */
export const JANELAS_ANALISE = [1, 6, 12, 24] as const
export type JanelaAnalise = typeof JANELAS_ANALISE[number]
export const JANELA_ULTIMO_MES: JanelaAnalise = 1
/** Meses anteriores usados como base de comparação do último mês. */
export const MESES_BASE_ULTIMO_MES = 6

export function rotuloJanela(janela: number): string {
  return janela === JANELA_ULTIMO_MES ? 'Último mês' : `${janela} meses`
}

/**
 * Número-chave de um padrão, curto o bastante para o cartão. A IA às vezes
 * escreve uma frase ("+118,1% ticket médio") que chega cortada ("+118,1%
 * ticket…"): fica só o número do começo. Vale também para análises salvas.
 */
export function destaqueCurto(destaque: string | undefined): string {
  const t = (destaque ?? '').trim()
  if (t.length <= 16 && !t.endsWith('…')) return t
  const numero = /^[+\-−]?\s?(?:R\$\s?)?[\d.,]+\s?(?:%|mil|mi)?(?:\/m[eê]s)?/i.exec(t)?.[0].trim()
  return numero || t
}

const MESES_CURTOS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']

/** 'YYYY-MM' → 'out/2026'. */
export function mesCurtoAno(mes: string): string {
  const [a, m] = mes.split('-').map(Number)
  return `${MESES_CURTOS[(m || 1) - 1]}/${a}`
}

/** 'YYYY-MM-DD' → '25/08'. */
const diaMes = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`

/**
 * Como chamar o mês em foco sem enganar: "Fatura de out/2026 · compras de
 * 25/09 a 24/10". É a fatura paga com o dinheiro de outubro (a que vence em
 * novembro), como no Dashboard; as compras contam por ela, não pela data.
 */
export function rotuloFaturaFoco(f: Pick<MesFoco, 'mes' | 'periodoCompras'>): { titulo: string; compras: string } {
  return {
    titulo: `Fatura de ${mesCurtoAno(f.mes)}`,
    compras: f.periodoCompras ? `compras de ${diaMes(f.periodoCompras.inicio)} a ${diaMes(f.periodoCompras.fim)}` : 'compras da fatura paga no mês',
  }
}

/** Etapas que a rota anuncia (evento "status") e a tela mostra, na ordem. */
export const ETAPAS_ANALISE = [
  'Lendo suas faturas e contas',
  'Fazendo as contas do período',
  'O Fin está escrevendo a análise',
] as const

/** 'casal' = todos os responsáveis; um nome = só os lançamentos daquela pessoa. */
export type EscopoAnalise = 'casal' | 'Matheus' | 'Jeniffer'

export const OBJETIVOS_ANALISE = [
  { chave: 'entender', label: 'Entender meus padrões' },
  { chave: 'gastar_menos', label: 'Gastar menos' },
  { chave: 'poupar_mais', label: 'Poupar e investir mais' },
  { chave: 'sair_do_aperto', label: 'Sair do aperto / parcelas' },
  { chave: 'meta', label: 'Juntar para uma meta' },
] as const
export type ObjetivoAnalise = typeof OBJETIVOS_ANALISE[number]['chave']

export interface ParametrosAnalise {
  janela: JanelaAnalise
  escopo: EscopoAnalise
  objetivo: ObjetivoAnalise
  /** Contexto livre do usuário ("quero trocar de carro em 2027"). */
  contexto?: string
}

// ─── Métricas determinísticas ────────────────────────────────────────────────

export interface MesComportamento {
  /** 'YYYY-MM' */
  mes: string
  /** true para o mês corrente, ainda em andamento (fora das médias). */
  parcial: boolean
  /** Receita prevista no planejamento, sem a destinada a investimentos: o que há para gastar no mês. */
  receita: number
  /** O que entrou de fato (também sem a destinada a investimentos): o valor real das receitas marcadas como recebidas + recebimentos registrados das demais. */
  receitaRecebida?: number
  /**
   * Fatura efetiva, como no Dashboard: a linha do cartão no mês M paga a fatura
   * que vence em M+1 — o valor pago; sem pagamento marcado, a soma das compras
   * dessa fatura (estorno sem par abate); sem compras, o previsto.
   */
  gastoCartao: number
  contas: number
  gastoTotal: number
  /** Receita destinada a investimentos: à parte, não está em `receita`. Ausente quando não há. */
  receitaInvestida?: number
  /** Parte de gastoTotal que é conta única e muito grande (ex.: entrada de imóvel): fora das médias. */
  gastoExtraordinario?: number
  /** receita − gastoTotal. */
  saldo: number
  /** saldo / receita, em %. null sem receita registrada. */
  taxaPoupanca: number | null
  aportes: number
  comprasNovas: number
  novosParcelamentos: number
}

/** Gasto, contas e saldo do mês sem o gasto extraordinário — a base das médias e do "normal". */
export const gastoTipico = (m: MesComportamento) => m.gastoTotal - (m.gastoExtraordinario ?? 0)
export const contasTipicas = (m: MesComportamento) => m.contas - (m.gastoExtraordinario ?? 0)
export const saldoTipico = (m: MesComportamento) => m.saldo + (m.gastoExtraordinario ?? 0)

export interface FatiaTempo {
  rotulo: string
  total: number
  quantidade: number
  /** % do valor das compras novas — uma compra grande sozinha pode dominar. */
  pctValor: number
  /** % da quantidade de compras novas — o hábito, imune a uma compra grande. */
  pctQuantidade: number
  ticketMedio: number
}

export interface FaixaTicket {
  faixa: string
  quantidade: number
  total: number
  pctQuantidade: number
  pctValor: number
}

export interface Estabelecimento {
  nome: string
  categoria: string
  quantidade: number
  total: number
  ticketMedio: number
  /** Em quantos meses do período apareceu. */
  mesesPresente: number
}

export interface CategoriaComportamento {
  categoria: string
  total: number
  pct: number
  mediaMensal: number
  /** Média dos 3 meses fechados mais recentes. */
  mediaRecente: number
  /** Média dos meses fechados anteriores a esses 3. */
  mediaAnterior: number
  /** Variação % recente vs. anterior. null sem base. */
  variacaoPct: number | null
  /** Coeficiente de variação mensal (%): quanto o gasto oscila. */
  oscilacaoPct: number
  mesesComGasto: number
}

export interface CompraAtipica {
  data: string
  descricao: string
  categoria: string
  responsavel: string
  valor: number
  /** Quantas vezes a mediana das compras da mesma categoria. */
  vezesMediana: number
  parcelada: boolean
}

export interface ItemQueEstoura {
  item: string
  categoria: string
  mesesEstourados: number
  mesesAvaliados: number
  excessoMedio: number
}

/**
 * Peso de cada indicador na nota de saúde (média ponderada). Fica aqui, e não
 * no motor, para a tela mostrar a conta da nota — inclusive em análises salvas
 * antes de o peso ir junto do indicador.
 */
export const PESOS_SAUDE: Record<string, number> = {
  poupanca: 30,
  parcelas: 20,
  vermelho: 15,
  reserva: 15,
  aportes: 10,
  estabilidade: 10,
  pontualidade: 10,
  orcamento: 10,
  tendencia: 5,
}

export interface IndicadorSaude {
  chave: string
  nome: string
  /** 0–100 */
  nota: number
  /** Valor medido, já formatado para leitura. */
  medida: string
  referencia: string
}

/** Um valor do mês em foco e a média dos meses anteriores. */
export interface Comparativo {
  atual: number
  base: number
  /** Variação % atual vs. base. null sem base. */
  variacaoPct: number | null
}

/** Uma linha de fatura enviada ao analista no modo "último mês". */
export interface LancamentoFatura {
  /** Data registrada na linha. Numa parcela em andamento é a data de abertura da fatura, não a da compra. */
  data: string
  descricao: string
  categoria: string
  responsavel: string
  cartao: string
  valor: number
  /** "3/10" quando é parcela. */
  parcela: string | null
  tipo: 'compra_nova' | 'parcela_em_andamento'
}

export interface MesFoco {
  /** 'YYYY-MM' — mês fechado analisado (faturas pagas nele). */
  mes: string
  mesesBase: number
  /** Compras novas (à vista ou 1ª parcela, pelo valor cheio). */
  compras: { valor: Comparativo; quantidade: Comparativo; ticketMedio: Comparativo }
  /** Parcelas de compras antigas que caíram nesta fatura. */
  parcelasEmAndamento: { valor: Comparativo; quantidade: number }
  /** Total das faturas pagas no mês (compras novas pela parcela + parcelas em andamento). */
  faturas: Comparativo
  contas: Comparativo
  receita: Comparativo | null
  /** Receita destinada a investimentos: à parte, não está em `receita`. Ausente quando não há. */
  receitaInvestida?: Comparativo
  saldo: Comparativo | null
  microgastos: { valor: Comparativo; quantidade: Comparativo }
  novosParcelamentos: { quantidade: Comparativo; valorFinanciado: Comparativo }
  fimDeSemanaPctValor: Comparativo
  categorias: Array<{ categoria: string } & Comparativo>
  estabelecimentos: Array<{ nome: string; quantidade: number; total: number; quantidadeBase: number }>
  /** Categorias/lugares que apareceram agora e não existiam nos meses de base. */
  novidades: string[]
  /**
   * Primeira e última data das compras da fatura ('YYYY-MM-DD'). A fatura
   * paga em outubro (vence em novembro) tem compras de setembro/outubro. Opcional: análises
   * salvas antes deste campo não o têm.
   */
  periodoCompras?: { inicio: string; fim: string } | null
  /** Todas as linhas das faturas pagas no mês. */
  lancamentos: LancamentoFatura[]
}

/**
 * Gasto médio mensal dividido entre o que já está contratado (não se decide no
 * mês) e o que se decide no dia a dia — onde dá para agir rápido.
 */
export interface FixoVariavel {
  fixo: {
    /** Contas do planejamento que se repetem na maioria dos meses. */
    contas: number
    /** Parcelas de compras antigas (2/N em diante). */
    parcelas: number
    /** Assinaturas ativas cobradas no cartão. */
    assinaturas: number
    total: number
  }
  variavel: {
    /** Compras novas no cartão (à vista ou 1ª parcela), sem as assinaturas. */
    cartao: number
    /**
     * Fatura paga − soma das compras (estornos, encargos, pagamento de outro
     * valor). Opcional: análises salvas antes deste campo não o têm.
     */
    ajusteFatura?: number
    /** Contas do planejamento fora da rotina. */
    contas: number
    total: number
  }
  /** % do gasto que já vem comprometido. */
  pctFixo: number
}

/** O próximo mês: quanto da receita já está comprometido e quanto sobra para decidir. */
export interface ProximoMes {
  /** 'YYYY-MM' */
  mes: string
  /** Já sem as receitas destinadas a investimentos. */
  receita: number
  /** 'planejada' = receitas já lançadas no planejamento do mês; 'media' = média dos meses fechados. */
  receitaFonte: 'planejada' | 'media'
  /** Receitas do mês destinadas a investimentos, fora de `receita`. Ausente quando não há. */
  receitaInvestida?: number
  contas: number
  /**
   * 'planejadas' = contas já lançadas no mês; 'media' = média das contas
   * recorrentes; 'planejadas_e_media' = as lançadas + recorrentes ainda não lançadas.
   */
  contasFonte: 'planejadas' | 'media' | 'planejadas_e_media'
  /** Parcelas de compras já feitas que caem na fatura do mês. */
  parcelas: number
  assinaturas: number
  /** receita − contas − parcelas − assinaturas: o que sobra para compras novas e imprevistos. */
  margemLivre: number
  /** Gasto variável de um mês típico (compras novas no cartão + contas fora da rotina quando o mês não está planejado). */
  variavelHabitual: number
  /** margemLivre − variavelHabitual. Negativo: no ritmo de hoje, o mês fecha no vermelho. */
  folga: number
  /** Margem livre por semana do mês: o teto de compras novas para fechar no azul. */
  tetoSemanal: number
}

export interface MetricasComportamento {
  geradoEm: string
  escopo: EscopoAnalise
  /** 'meses' = vários meses fechados; 'ultimo_mes' = foco no último mês fechado (os anteriores viram contexto). */
  modo: 'meses' | 'ultimo_mes'
  /** Só no modo 'ultimo_mes'. */
  mesFoco: MesFoco | null
  periodo: {
    inicio: string
    fim: string
    mesesFechados: number
    mesParcial: string
    /** Mês mais antigo com dados no banco ('YYYY-MM'), para a IA saber se o histórico é curto. */
    primeiroMesComDados: string | null
  }
  mensal: MesComportamento[]
  /** Opcional: análises salvas antes deste campo não o têm. */
  fixoVariavel?: FixoVariavel
  /** null sem receita para comparar. Opcional: análises salvas antes deste campo não o têm. */
  proximoMes?: ProximoMes | null
  resumo: {
    /** Sem a receita destinada a investimentos. */
    receitaMedia: number
    /** Sem os gastos extraordinários (gastosExtraordinarios). */
    gastoMedio: number
    /** Média mensal da receita destinada a investimentos. Ausente quando não há. */
    receitaInvestidaMedia?: number
    /** Contas únicas e muito grandes, fora das médias, da nota e do "normal". */
    gastosExtraordinarios?: Array<{ mes: string; item: string; valor: number }>
    saldoMedio: number
    taxaPoupancaMedia: number | null
    mesesNoVermelho: number
    /** Gasto médio dos 3 meses fechados mais recentes vs. os 3 anteriores (%). */
    tendenciaGastoPct: number | null
    /** Coeficiente de variação do gasto mensal (%). */
    oscilacaoGastoPct: number
    mesMaisCaro: { mes: string; valor: number } | null
    mesMaisBarato: { mes: string; valor: number } | null
    /**
     * Receita sem as entradas extraordinárias (férias, 13º, cashback…), média
     * dos meses fechados. Vem do banco (vw_analise_planejamento); ausente em
     * análises antigas ou sem a view.
     */
    receitaRecorrenteMedia?: number
    /** Soma das receitas extraordinárias dos meses fechados, com o que entrou. */
    receitasExtras?: Array<{ mes: string; item: string; valor: number }>
    /** Quanto sobra da renda recorrente: (receita recorrente − gasto) / receita recorrente. */
    taxaPoupancaSemExtras?: number | null
  }
  saude: { nota: number; indicadores: IndicadorSaude[] }
  quando: {
    diasSemana: FatiaTempo[]
    fimDeSemanaPctValor: number
    fimDeSemanaPctQuantidade: number
    fasesDoMes: FatiaTempo[]
    /** Em média, quantas compras por dia com compra. */
    comprasPorDiaAtivo: number
    diasComCompra: number
    /** Dias com 5 ou mais compras novas — sinal de "dia de farra". */
    diasIntensos: Array<{ data: string; quantidade: number; total: number }>
    /**
     * Compras feitas até 6 dias depois de um recebimento de receita.
     * `esperadoPct` é a fatia dos dias do período que cai nessas janelas (com
     * dois recebimentos por mês, perto de 45%): bem acima dela, o dinheiro
     * "queima" ao entrar.
     */
    semanaDoRecebimento: { pctValor: number; esperadoPct: number; diasDeRecebimento: number[] } | null
    /** Compras novas por dia da semana (linhas, seg→dom) × fase do mês (colunas). */
    mapaCalor?: { dias: string[]; fases: string[]; quantidade: number[][]; valor: number[][] }
  }
  ticket: {
    faixas: FaixaTicket[]
    ticketMedio: number
    ticketMediano: number
    microgastos: { limite: number; quantidade: number; total: number; mediaMensal: number; pctDoValor: number }
  }
  estabelecimentos: Estabelecimento[]
  categorias: CategoriaComportamento[]
  responsaveis: Array<{ nome: string; total: number; pct: number; quantidade: number; ticketMedio: number }>
  parcelamentos: {
    comprasParceladas: number
    pctComprasParceladas: number
    valorFinanciado: number
    mediaParcelas: number
    /** Parcelas já contratadas para os próximos meses. */
    compromissoFuturo: Array<{ mes: string; valor: number }>
    /** Parcela do próximo mês como % da receita média. */
    pctReceitaProximoMes: number | null
  }
  planejamento: {
    previstoMedio: number
    realizadoMedio: number
    /** Realizado / previsto das contas pagas, em %. */
    aderenciaPct: number | null
    itensQueEstouram: ItemQueEstoura[]
    contasPagas: number
    /** Contas pagas com data de vencimento e de pagamento — a base da pontualidade. */
    contasComDatas: number
    pagasComAtraso: number
    atrasoMedioDias: number
    vencidasEmAberto: number
  }
  assinaturas: {
    ativas: number
    custoMensal: number
    pctDaReceita: number | null
    maiores: Array<{ nome: string; valor: number; categoria: string }>
  }
  investimentos: {
    totalAportado: number
    mediaMensal: number
    mesesComAporte: number
    pctDaReceita: number | null
    saldoInformado: number | null
    /** Saldo informado dos investimentos ÷ gasto médio mensal: quantos meses a reserva cobre. */
    mesesDeReserva?: number | null
  }
  comprasAtipicas: CompraAtipica[]
  estornos: { quantidade: number; total: number }
  desejos: { pendentes: number; valorPendente: number; realizadosNoPeriodo: number; valorRealizado: number }
  qualidade: { comprasSemCategoriaPct: number; comprasAnalisadas: number; avisos: string[] }
  /** Achados conferidos direto no banco (views vw_analise_*). Ausente em análises antigas. */
  sinais?: SinaisBanco
}

/**
 * O que o banco mostra e as médias escondem: cobranças que se repetem sem
 * cadastro, assinatura pausada ainda cobrada, cobrança lançada em dobro,
 * estorno cuja compra ainda conta como gasto e dados que pedem revisão.
 */
export interface SinaisBanco {
  cobrancasRecorrentes: {
    /** Assinaturas cadastradas que o banco viu cobradas nas últimas faturas. */
    cadastradasCobradas: number
    /** Cobram todo mês no cartão e não estão nas assinaturas do app. */
    naoCadastradas: Array<{ descricao: string; valor: number; faturas: number; categoria: string; responsavel: string | null }>
    /** Assinatura pausada/inativa no app, mas cobrada mesmo assim. */
    pausadasCobradas: Array<{ nome: string; valor: number; ultimaCobranca: string; categoria: string }>
    /** Cobrada com valor diferente do cadastrado. */
    precoDiferente: Array<{ nome: string; valorCadastrado: number; valorCobrado: number }>
    /** IOF de compras internacionais recorrentes, por mês. */
    iofMensal: number
    /** Mesma cobrança lançada em categorias diferentes de uma fatura para outra. */
    categoriaInconsistente: Array<{ descricao: string; categorias: string }>
  }
  /** Mesma compra (descrição, valor, data) lançada mais de uma vez, sem assinatura que explique. */
  cobrancasDuplicadas: Array<{ descricao: string; valor: number; data: string; vezes: number; valorAMais: number }>
  estornos: {
    pareados: number
    /** Estornos totais cuja compra continuava contando como gasto — tirada das métricas de comportamento. */
    comprasDevolvidas: Array<{ descricao: string; valor: number; data: string }>
    /** Parciais ou sem a compra no app. */
    semPar: number
    /** O mesmo estorno lançado de novo. */
    duplicados: Array<{ descricao: string; valor: number; data: string }>
  }
  categorizacao: {
    /** Compras do período aguardando revisão ou sem categoria. */
    comprasDuvidosas: number
    valorDuvidoso: number
    pctDoValor: number
  }
  /** Faturas pagas (meses fechados) sem compras importadas: entram no gasto, não nas categorias. */
  faturasSemDetalhe: Array<{ mes: string; cartao: string; valorSemDetalhe: number }>
}

// ─── Leitura do analista (IA) ────────────────────────────────────────────────

export type Nivel = 'alta' | 'media' | 'baixa'

export interface AnaliseIA {
  manchete: string
  resumo: string
  perfil: { nome: string; descricao: string; tracos: string[] }
  padroes: Array<{
    titulo: string
    /** Número-chave do padrão, curto ("+139%", "R$ 1.701", "79 compras"). */
    destaque: string
    descricao: string
    /** Análises antigas traziam a evidência à parte; hoje ela vai na descrição. */
    evidencia?: string
    impacto: 'positivo' | 'negativo' | 'neutro'
    relevancia: Nivel
  }>
  gatilhos: Array<{ titulo: string; descricao: string; evidencia?: string }>
  pontosFortes: Array<{ titulo: string; descricao: string }>
  riscos: Array<{ titulo: string; descricao: string; probabilidade: Nivel }>
  planoDeAcao: Array<{
    acao: string
    porque: string
    /** Categoria de onde sai a economia (como nos dados); vazio quando a ação não corta um gasto específico. */
    categoria?: string
    /** Id da oportunidade de economia calculada pelo app ("categoria:Delivery"); vazio sem economia. */
    oportunidade?: string
    /** Economia mensal. Desde a Análise do Fin, calculada pelo app (não pela IA). */
    economiaMensal: number
    /** A conta da economia, em português (para o "Como calculei"). */
    regra?: string
    dificuldade: 'facil' | 'media' | 'dificil'
    prazo: string
  }>
  metas: Array<{ meta: string; indicador: string; alvo: string; prazo: string }>
  perguntas: string[]
  limitacoes: string[]
  /**
   * true quando o app reduziu as economias estimadas pela IA: somavam mais do
   * que o gasto da categoria (ou do que o gasto variável) permite cortar.
   */
  economiaAjustada?: boolean
  /**
   * Conferência dos valores em R$ citados pelo Fin contra os números do app.
   * `removidos` = valores sem origem que fizeram o item sair da análise.
   */
  conferencia?: { citados: number; removidos: string[] }
  /** Modelo que escreveu a análise. */
  modelo?: string
}

export interface ResultadoAnalise {
  parametros: ParametrosAnalise
  metricas: MetricasComportamento
  analise: AnaliseIA
  geradaEm: string
}
