'use client'

import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { supabase } from '@/lib/supabaseClient'
import { format, startOfMonth, addMonths, subMonths, startOfDay, differenceInCalendarDays } from 'date-fns'
import { calcularDataFechamentoDaFatura } from '@/lib/fatura'
import { classificarTipoGasto, comporValorFatura, somarValorFatura, type TipoGasto } from '@/lib/composicaoFatura'
import { type ReservaFatura, type BaixaReserva } from '@/lib/reservasFatura'
import { calcularPendentesFatura, type AssinaturaPendenteRow } from '@/lib/pendentesFatura'
import {
  resumirAtividadeRecente, inicioHistoricoRecente,
  type AtividadeRecente, type TransacaoRecenteRow,
} from '@/lib/atividadeRecente'
import { BarChart2, BarChart3, CalendarRange, CreditCard, PiggyBank, Layers, Scale, TrendingUp, TrendingDown, LineChart, Activity, Eye, EyeOff, ShoppingCart, ShoppingBasket, Users, CalendarClock, Gauge, Receipt, Hourglass, Home, Clock } from 'lucide-react'
import { criarIconeFin } from '@/components/chat/IconeFin'
import { ptBR } from 'date-fns/locale'
import { useMes } from '@/components/MesProvider'
import MonthSelector from '@/components/MonthSelector'
import NotificacoesBell from '@/components/NotificacoesBell'
import UltimaImportacaoInfo from '@/components/UltimaImportacaoInfo'
import { ValoresOcultosProvider, GraficoOcultavel, MASCARA_VALOR } from '@/components/ValoresOcultos'
import DataStatusIndicator from '@/components/DataStatusIndicator'
import { useRefreshContext } from '@/components/RefreshProvider'
import { useCountUp } from '@/lib/useCountUp'
import { useOnline } from '@/lib/useOnline'
import type { ComposicaoFaturaDados } from '@/components/ComposicaoFaturaModal'
import dynamic from 'next/dynamic'

const GraficoProjecao = dynamic(() => import('@/components/GraficoProjecao'), {
  ssr: false,
  loading: () => <div className="h-56 md:h-64 lg:h-72 skeleton rounded-2xl" />,
})

// Some sozinho se o Banco Central não responder — sem placeholder.
const GraficoCdiIncc = dynamic(() => import('@/components/dashboard/GraficoCdiIncc'), { ssr: false })

const GraficoEvolucaoMensal = dynamic(() => import('@/components/GraficoEvolucaoMensal'), {
  ssr: false,
  loading: () => <div className="h-56 md:h-64 lg:h-72 skeleton rounded-2xl" />,
})

const GraficoEvolucaoInvestimentos = dynamic(
  () => import('@/components/GraficoEvolucaoInvestimentos'),
  {
    ssr: false,
    loading: () => <div className="h-56 skeleton rounded-2xl" />,
  }
)

const GraficoGastosDiarios = dynamic(() => import('@/components/GraficoGastosDiarios'), {
  ssr: false,
  loading: () => <div className="h-48 skeleton rounded-2xl" />,
})

const GraficoVariacaoCategorias = dynamic(
  () => import('@/components/GraficoVariacaoCategorias'),
  {
    ssr: false,
    loading: () => <div className="h-64 skeleton rounded-2xl" />,
  }
)

const PainelCategorias = dynamic(() => import('@/components/PainelCategorias'), {
  ssr: false,
  loading: () => <div className="h-80 skeleton rounded-3xl lg:col-span-2" />,
})

const GraficoComposicaoFatura = dynamic(
  () => import('@/components/GraficoComposicaoFatura'),
  {
    ssr: false,
    loading: () => <div className="h-64 skeleton rounded-2xl" />,
  }
)

const GraficoComparativoAnual = dynamic(
  () => import('@/components/GraficoComparativoAnual'),
  {
    ssr: false,
    loading: () => <div className="h-64 skeleton rounded-2xl" />,
  }
)

const GraficoAlocacaoInvestimentos = dynamic(
  () => import('@/components/GraficoAlocacaoInvestimentos'),
  {
    ssr: false,
    loading: () => <div className="h-56 skeleton rounded-2xl" />,
  }
)
import { InfoPopover } from '@/components/InfoPopover'
import LazyRender from '@/components/LazyRender'

const DrawerDetalhes = dynamic(() => import('@/components/DrawerDetalhes'), { ssr: false })
const ComposicaoFaturaModal = dynamic(() => import('@/components/ComposicaoFaturaModal'), { ssr: false })
const PeriodSelectorSheet = dynamic(() => import('@/components/PeriodSelectorSheet'), { ssr: false })
const GraficoAnual = dynamic(() => import('@/components/GraficoAnual'), {
  ssr: false,
  loading: () => <div className="h-64 skeleton rounded-2xl" />,
})
import { useGlobalSync } from '@/lib/useGlobalSync'
import { usePrefetchPages } from '@/lib/usePrefetchPages'
import { formatBRL as fmt, formatDecimal } from '@/lib/format'
import { nomeDoUsuario } from '@/lib/notificacoes'
import { tipoCartaoPorItem, removerPrefixoCartao, ehLinhaDeReceita } from '@/lib/tipoCartao'
import {
  calcularResumoSaldo, calcularReceitaTotal,
  type PlanejamentoSaldoRow, type TransacaoSaldoRow,
} from '@/lib/faturaEfetiva'
import { cartaoLabelsDePlanejamento } from '@/lib/cartaoLabels'
import { estiloResponsavel, ordenarResponsaveis, RESPONSAVEIS } from '@/lib/responsavelStyle'
import CarrosselRotativo, { type ItemCarrossel } from '@/components/dashboard/CarrosselRotativo'
import CotacoesTicker from '@/components/dashboard/CotacoesTicker'
import NoticiasFinancas from '@/components/dashboard/NoticiasFinancas'
import BlocoFaturaPrincipal, {
  type BlocoPrincipal, type ProjecaoItem, type ComposicaoGastos, type AssinDivergente,
} from '@/components/BlocoFaturaPrincipal'

/** Um cartão extra (Cartão 1/2): agregado por cartão, não por responsável. */
interface BlocoCartaoExtra {
  tipo: 'cartao1' | 'cartao2'
  label: string
  responsavelDono: string | null
  previsto: number
  atual: number
}

interface TotalResponsavel {
  responsavel: string
  previsto: number
  atual: number
}


interface FaturaState {
  totalRealizado: number
  principalBlocks: BlocoPrincipal[]
  cartoesExtras: BlocoCartaoExtra[]
  totaisPorResponsavel: TotalResponsavel[]
  cartao1Nome: string
  cartao2Nome: string
  cartao1Previsto: number
  cartao2Previsto: number
  principalPrevistoPorResponsavel: Record<string, number>
}

interface ResumoCaixaState {
  receitaTotal: number
  contasFixas: number
  fatura: number
  faturaEhPrevisto: boolean
  /** Assinaturas e compras previstas que ainda vão cair — já somadas em totalGastos. */
  pendentesNaFatura: number
  extras: number
  totalGastos: number
  /** Valor do card "Gastos": previsto da tela de Despesas, ou o lançado quando maior. */
  totalGastosDespesas: number
  sobraLiquida: number
  saldoPrevisto: number
  percentualComprometimento: number
  todasDespesasPagas: boolean
}

interface DashboardData {
  fatura: FaturaState
  resumoCaixa: ResumoCaixaState
  investimentos: { id: string; descricao: string; percentual: number; aportado: number }[]
  dataFechamentoNubank: string | null
  /** Só no mês corrente: gastos dos últimos dias pela data da compra. */
  atividadeRecente: AtividadeRecente | null
}

/**
 * Compras dos últimos 30 dias pela data da compra (todos os cartões). No schema
 * legado a coluna é 'data' — mesmo fallback de lib/conciliacao.ts. Falha vira
 * null: os destaques só deixam de mostrar esses insights.
 */
async function carregarAtividadeRecente(): Promise<AtividadeRecente | null> {
  const desde = inicioHistoricoRecente()
  const colunas = 'valor, responsavel, descricao, status, parcela_atual, total_parcelas'
  const atual = await supabase.from('transacoes_nubank').select(`data_compra, ${colunas}`).gte('data_compra', desde)
  let rows = atual.data as TransacaoRecenteRow[] | null
  if (atual.error?.message?.includes('data_compra')) {
    const legado = await supabase.from('transacoes_nubank').select(`data, ${colunas}`).gte('data', desde)
    rows = (legado.data as (Omit<TransacaoRecenteRow, 'data_compra'> & { data: string })[] | null)
      ?.map(({ data, ...r }) => ({ ...r, data_compra: data })) ?? null
  }
  return rows ? resumirAtividadeRecente(rows) : null
}


async function carregarDados(mes: Date): Promise<DashboardData> {
  const primeiroDia = startOfMonth(mes)
  const mesRef = format(primeiroDia, 'yyyy-MM-dd')
  const mesRefFatura = format(startOfMonth(addMonths(mes, 1)), 'yyyy-MM-dd')

  // Em paralelo com as demais consultas; só no mês corrente (usa a data de hoje).
  const atividadeRecentePromise = format(mes, 'yyyy-MM') === format(new Date(), 'yyyy-MM')
    ? carregarAtividadeRecente().catch(() => null)
    : Promise.resolve(null)

  const [
    { data: todasTransacoesFatura, error: erroTransacoesFatura },
    { data: planejamento },
    { data: invData },
    { data: nubankConfigs },
    { data: faturaRegistradaData },
    { data: assinaturasData },
    { data: assinaturasHistoricoData },
    { data: maxFaturaRowData },
    { data: reservasData },
    { data: baixasReservasData },
    { data: assinaturasStatusData },
  ] = await Promise.all([
    // Busca todas as transações do período em uma única query e separa por cartão no cliente
    // Não filtra ESTORNO/ESTORNADO aqui: precisamos do status e do conciliacao_ref
    // para tratar estornos sem par (crédito não conciliado com a compra original)
    // corretamente em somarValorFatura — ver comentário na função.
    // NÃO nomear 'data_compra' aqui: no schema legado a coluna é 'data', e um nome
    // inexistente derruba o SELECT inteiro — a fatura viria vazia e o mês apareceria
    // sem compras. Ver o fallback de lib/conciliacao.ts (inserirRegistro).
    supabase.from('transacoes_nubank').select('valor, responsavel, descricao, cartao, parcela_atual, total_parcelas, status, conciliacao_ref').eq('projeto_fatura', mesRefFatura),
    supabase.from('planejamento').select('item, responsavel, valor_previsto, pago, valor_real').eq('mes_referencia', mesRef),
    // Busca aportes embutidos para eliminar a query sequencial posterior
    supabase.from('investimentos').select('id, descricao, percentual, investimentos_aportes(valor)').eq('mes_referencia', mesRef).order('created_at', { ascending: true }),
    supabase.from('configuracoes').select('chave, valor').in('chave', ['dia_vencimento', 'ajuste_fechamento']),
    supabase.from('faturas').select('data_fechamento').eq('cartao', 'nubank').eq('mes_referencia', mesRefFatura).limit(1),
    supabase.from('assinaturas').select('id, nome, valor, responsavel, ativa, moeda, dia_cobranca').eq('cartao', 'nubank'),
    supabase.from('assinaturas_historico').select('assinatura_id, valor, vigente_desde, criado_em'),
    supabase.from('transacoes_nubank').select('projeto_fatura').eq('cartao', 'nubank')
      .lte('projeto_fatura', mesRefFatura).order('projeto_fatura', { ascending: false }).limit(1),
    // Sem a migration_reservas_fatura.sql estas duas falham e viram lista vazia:
    // o Dashboard continua igual, só sem o desconto das reservas.
    supabase.from('reservas_fatura').select('id, descricao, valor, responsavel, recorrente, mes_inicio, mes_fim, palavras_chave, parcelas, created_at')
      .lte('mes_inicio', mesRef).or(`mes_fim.is.null,mes_fim.gte.${mesRef}`),
    // Até o mês exibido: a baixa de uma compra parcelada vale para as parcelas seguintes.
    supabase.from('reservas_fatura_baixas').select('reserva_id, mes_referencia').lte('mes_referencia', mesRef),
    // Ativa/inativa por mês: uma assinatura pausada volta a contar no mês da reativação.
    supabase.from('assinaturas_status_historico').select('assinatura_id, ativa, vigente_desde, criado_em'),
  ])

  // Sem isto, uma falha na query (coluna inexistente, RLS) renderiza o mês inteiro
  // como se não houvesse compras, sem nenhum rastro no console.
  if (erroTransacoesFatura) {
    console.error('[dashboard] Falha ao buscar as transações da fatura:', erroTransacoesFatura)
  }

  // Separa transações por cartão (filtro feito no cliente para evitar 3 queries paralelas)
  const transacoesFatura = todasTransacoesFatura?.filter(t => t.cartao === 'nubank') ?? []
  const transacoesC1 = todasTransacoesFatura?.filter(t => t.cartao === 'cartao1') ?? []
  const transacoesC2 = todasTransacoesFatura?.filter(t => t.cartao === 'cartao2') ?? []

  // Monta mapa de aportes a partir dos dados embutidos (sem query sequencial adicional)
  const aportadoMap: Record<string, number> = {}
  for (const inv of (invData || [])) {
    const aportes = (inv as { investimentos_aportes?: { valor: number }[] }).investimentos_aportes ?? []
    aportadoMap[inv.id] = aportes.reduce((s, a) => s + a.valor, 0)
  }

  const diaVencNubank = parseInt(nubankConfigs?.find((c: { chave: string; valor: string }) => c.chave === 'dia_vencimento')?.valor || '10')
  const ajusteNubank  = parseInt(nubankConfigs?.find((c: { chave: string; valor: string }) => c.chave === 'ajuste_fechamento')?.valor || '0')
  const mesRefFaturaDate = startOfMonth(addMonths(mes, 1))
  const dataFechamentoNubank = faturaRegistradaData?.[0]?.data_fechamento
    || format(calcularDataFechamentoDaFatura(mesRefFaturaDate, diaVencNubank, ajusteNubank), 'yyyy-MM-dd')

  const totalRealizado = somarValorFatura(transacoesFatura ?? [])

  const planRows = (planejamento || []) as PlanejamentoSaldoRow[]
  const labelsCartao = cartaoLabelsDePlanejamento(planRows)

  // Cada linha [PRINCIPAL] é um cartão adicional da fatura. O responsável da linha é
  // o que liga a despesa às transações importadas — antes isso era adivinhado a
  // partir do nome do item ("NuBank Conjunto") em quatro literais hardcoded.
  const linhasPrincipal = planRows.filter(p => tipoCartaoPorItem(p.item) === 'principal')

  const previstoPrincipalPorResponsavel: Record<string, number> = {}
  const nomesPrincipalPorResponsavel: Record<string, string[]> = {}
  for (const p of linhasPrincipal) {
    const resp = p.responsavel || 'Sem responsável'
    previstoPrincipalPorResponsavel[resp] = (previstoPrincipalPorResponsavel[resp] ?? 0) + (p.valor_previsto ?? 0)
    ;(nomesPrincipalPorResponsavel[resp] ??= []).push(removerPrefixoCartao(p.item))
  }

  // Um bloco por despesa cadastrada — e só. Semear esta lista também com os
  // responsáveis das transações criava um bloco em branco (previsto R$ 0, exibido
  // como "Excesso") para quem tem compra lançada mas nenhuma despesa do principal.
  // O gasto desse responsável continua no "Total atual" e no saldo; ele só não
  // ganha barra própria enquanto não existir uma despesa para ele.
  const responsaveisPrincipal = new Set<string>(Object.keys(previstoPrincipalPorResponsavel))

  const receitaTotal = calcularReceitaTotal(planRows)
  const faturaEhPrevisto = totalRealizado === 0

  // Projeção de parcelas por responsável. Antes eram três acumuladores fixos com um
  // if/else encadeado; num mapa, um quarto responsável simplesmente funciona.
  const projecaoPorResponsavel = new Map<string, { valor: number; itens: ProjecaoItem[] }>()
  const projecaoDe = (responsavel: string) => {
    let entrada = projecaoPorResponsavel.get(responsavel)
    if (!entrada) { entrada = { valor: 0, itens: [] }; projecaoPorResponsavel.set(responsavel, entrada) }
    return entrada
  }
  if (faturaEhPrevisto) {
    const mesProjecao = startOfMonth(addMonths(mes, 1))

    if (maxFaturaRowData?.[0]?.projeto_fatura) {
      const { data: transacoesBase } = await supabase
        .from('transacoes_nubank')
        .select('projeto_fatura, descricao, valor, responsavel, parcela_atual, total_parcelas')
        .eq('cartao', 'nubank').eq('projeto_fatura', maxFaturaRowData[0].projeto_fatura)
        .neq('status', 'ESTORNO').neq('status', 'ESTORNADO')

      const contratos = new Map<string, { fatura: Date; atual: number; total: number; valor: number; responsavel: string; descricao: string }>()

      for (const t of (transacoesBase || [])) {
        let atual: number, total: number
        if (t.parcela_atual && t.total_parcelas) {
          atual = Number(t.parcela_atual); total = Number(t.total_parcelas)
        } else {
          const descricao = String(t.descricao || '')
          const matchParcela = descricao.match(/parcela\s*(\d+)\s*\/\s*(\d+)/i)
          if (matchParcela) { atual = Number(matchParcela[1]); total = Number(matchParcela[2]) }
          else {
            const matchSlash = descricao.match(/\b(\d{1,2})\/(\d{1,2})\b/)
            if (!matchSlash) continue
            atual = Number(matchSlash[1]); total = Number(matchSlash[2])
            if (total < 2) continue
          }
        }
        if (atual < 1 || total < atual) continue
        const descricao = String(t.descricao || '')
        const faturaDate = startOfMonth(new Date(t.projeto_fatura + 'T12:00:00'))
        const origem = subMonths(faturaDate, atual - 1)
        const descBase = descricao.replace(/\s*[-–]\s*parcela\s+\d+\/\d+.*/i, '').replace(/\s+\d{1,2}\/\d{1,2}\s*$/i, '').trim().toLowerCase()
        // Inclui o valor na chave: duas compras distintas podem ter descrição, total de
        // parcelas, responsável e mês de origem idênticos, mas o valor cobrado as diferencia.
        const key = `${format(origem, 'yyyy-MM')}|${descBase}|${total}|${t.responsavel}|${t.valor.toFixed(2)}`
        const existing = contratos.get(key)
        if (!existing || faturaDate > existing.fatura) {
          contratos.set(key, { fatura: faturaDate, atual, total, valor: t.valor, responsavel: t.responsavel, descricao })
        }
      }

      for (const { fatura: faturaDate, atual, total, valor, responsavel, descricao } of contratos.values()) {
        const deltaM = (mesProjecao.getFullYear() - faturaDate.getFullYear()) * 12 + (mesProjecao.getMonth() - faturaDate.getMonth())
        const parcelaNoMes = atual + deltaM
        if (parcelaNoMes >= 1 && parcelaNoMes <= total) {
          const descAjustada = /parcela\s+\d+\/\d+/i.test(descricao)
            ? descricao.replace(/parcela\s+\d+\/\d+/i, `Parcela ${parcelaNoMes}/${total}`)
            : descricao.replace(/\b\d{1,2}\/\d{1,2}\b/, `${parcelaNoMes}/${total}`)
          const item: ProjecaoItem = { descricao: descAjustada, valor, responsavel, cartao: 'nubank', parcela_atual: parcelaNoMes, total_parcelas: total }
          const entrada = projecaoDe(responsavel)
          entrada.valor += valor
          entrada.itens.push(item)
          responsaveisPrincipal.add(responsavel)
        }
      }
    }
  }

  // Cartões extras: agregados por CARTÃO, não por cartão × responsável. Uma despesa
  // nova em Cartão 1 sobe o total daquela linha em vez de criar uma linha nova.
  const cartoesExtras: BlocoCartaoExtra[] = (['cartao1', 'cartao2'] as const).map(tipo => {
    const linhas = planRows.filter(p => tipoCartaoPorItem(p.item) === tipo)
    const tx = tipo === 'cartao1' ? transacoesC1 : transacoesC2
    const donos = new Set(linhas.map(p => p.responsavel || '').filter(Boolean))
    return {
      tipo,
      label: labelsCartao[tipo],
      responsavelDono: donos.size === 1 ? [...donos][0] : null,
      previsto: linhas.reduce((acc, p) => acc + (p.valor_previsto ?? 0), 0),
      atual: somarValorFatura(tx),
    }
  }).filter(c => c.previsto > 0 || c.atual > 0)

  // O que ainda vai cair na fatura do principal: assinaturas que não apareceram e
  // compras previstas que ainda não viraram compra (lib/pendentesFatura). Entra no
  // "Restante" de cada pessoa e no saldo do mês. As parcelas projetadas abatem as
  // reservas: numa fatura ainda sem lançamentos, a parcela de uma compra prevista já
  // feita está em "Parcelas previstas" — sem isso ela seria descontada duas vezes.
  const pendentes = calcularPendentesFatura({
    mes,
    assinaturas: (assinaturasData || []) as AssinaturaPendenteRow[],
    historico: assinaturasHistoricoData || [],
    historicoStatus: assinaturasStatusData || [],
    transacoes: transacoesFatura,
    reservas: (reservasData || []) as ReservaFatura[],
    baixas: (baixasReservasData || []) as BaixaReserva[],
    parcelasProjetadas: [...projecaoPorResponsavel.values()].flatMap(p => p.itens),
  })
  const { assinaturasAtivas: assinAtivas, identificacao: identificacaoAssinaturas, valorAssinatura: valorAssinaturaNoMes, reservasPendentes } = pendentes
  for (const [responsavel, valor] of Object.entries(reservasPendentes)) {
    if (valor > 0) responsaveisPrincipal.add(responsavel)
  }

  // Saldo, contas fixas e fatura efetiva vêm de lib/faturaEfetiva — a mesma conta que
  // Finanças e o pré-cache usam, em vez das três cópias que existiam antes.
  const {
    faturaEfetiva,
    pendentesNaFatura,
    contasFixas: contasFixasAtual,
    temLancamentosEfetivos,
    totalGastos,
    totalGastosDespesas,
    saldo: sobraLiquida,
    saldoPrevisto,
  } = calcularResumoSaldo(planRows, (todasTransacoesFatura || []) as TransacaoSaldoRow[], pendentes.total)

  const despesasItems = planRows.filter(p => !ehLinhaDeReceita(p.item))
  const todasDespesasPagas = despesasItems.length > 0 && despesasItems.every(p => p.pago)

  const percentualComprometimento = receitaTotal > 0 ? (totalGastos / receitaTotal) * 100 : 0

  const calcDivergente = (responsavel: string): AssinDivergente[] =>
    assinAtivas
      .filter(a => a.responsavel === responsavel)
      .flatMap(a => {
        const identificacao = identificacaoAssinaturas.get(a.id)
        if (!identificacao || identificacao.status !== 'valor_divergente') return []
        return [{
          nome: a.nome,
          valorEsperado: valorAssinaturaNoMes(a),
          valorCobrado: identificacao.valorCobrado ?? 0,
          diff: identificacao.diferenca ?? 0,
        }]
      })

  // Decompõe o valor gasto (atual) de cada responsável em: parcelas pré-existentes (2/X em diante),
  // novas parcelas/compras à vista (1/X) e assinaturas — para exibir sobreposto na barra da fatura.
  // Usa as mesmas transações e regra de estornos do "atual" (somarValorFatura): um
  // estorno sem par abate o total, então precisa abater também uma das partes.
  function montarComposicao(responsavel: string): ComposicaoGastos {
    return comporValorFatura(
      transacoesFatura.filter(t => (t.responsavel || '') === responsavel),
      t => classificarTipoGasto(t.descricao, t.parcela_atual, t.total_parcelas, t.responsavel, assinAtivas, t.valor)
    )
  }

  // Um bloco por cartão adicional do principal. Todas as funções acima já são
  // parametrizadas por responsável, então cada bloco é só uma chamada de cada.
  const principalBlocks: BlocoPrincipal[] = ordenarResponsaveis([...responsaveisPrincipal], 'Matheus')
    .map(responsavel => {
      const previsto = previstoPrincipalPorResponsavel[responsavel] ?? 0
      const atual = somarValorFatura(transacoesFatura.filter(t => (t.responsavel || '') === responsavel))
      const projecao = projecaoPorResponsavel.get(responsavel) ?? { valor: 0, itens: [] }
      const assinaturasNaoPagas = pendentes.assinaturasNaoPagas[responsavel] ?? 0
      const reservas = reservasPendentes[responsavel] ?? 0
      return {
        responsavel,
        nomes: nomesPrincipalPorResponsavel[responsavel] ?? [],
        previsto,
        atual,
        projecaoParcelas: projecao.valor,
        projecaoItens: projecao.itens,
        composicao: montarComposicao(responsavel),
        assinaturasNaoPagas,
        assinaturasDivergentes: calcDivergente(responsavel),
        reservasPendentes: reservas,
        sobra: previsto - atual - projecao.valor - assinaturasNaoPagas - reservas,
      }
    })
    .filter(b => b.previsto > 0 || b.atual > 0 || b.projecaoParcelas > 0 || b.reservasPendentes > 0)

  // Totais consolidando principal + cartões extras. São tiles POR PESSOA: "Conjunto"
  // não é uma pessoa e já aparece na barra da fatura logo acima, então um tile dele
  // aqui só duplicaria o número e apertaria a grade para três colunas.
  const totaisPorResponsavel: TotalResponsavel[] = ordenarResponsaveis(
    [...new Set([
      ...principalBlocks.map(b => b.responsavel),
      ...planRows.filter(p => { const t = tipoCartaoPorItem(p.item); return t === 'cartao1' || t === 'cartao2' })
        .map(p => p.responsavel || '').filter(Boolean),
    ])].filter(r => r !== 'Conjunto'),
    'Matheus'
  ).map(responsavel => {
    const bloco = principalBlocks.find(b => b.responsavel === responsavel)
    const linhasExtras = planRows.filter(p => {
      const t = tipoCartaoPorItem(p.item)
      return (t === 'cartao1' || t === 'cartao2') && (p.responsavel || '') === responsavel
    })
    const txExtras = [...transacoesC1, ...transacoesC2].filter(t => (t.responsavel || '') === responsavel)
    return {
      responsavel,
      previsto: (bloco?.previsto ?? 0) + linhasExtras.reduce((acc, p) => acc + (p.valor_previsto ?? 0), 0),
      atual: (bloco?.atual ?? 0) + somarValorFatura(txExtras),
    }
  }).filter(t => t.previsto > 0 || t.atual > 0)

  return {
    fatura: {
      totalRealizado,
      principalBlocks,
      cartoesExtras,
      totaisPorResponsavel,
      cartao1Nome: labelsCartao.cartao1,
      cartao2Nome: labelsCartao.cartao2,
      cartao1Previsto: cartoesExtras.find(c => c.tipo === 'cartao1')?.previsto ?? 0,
      cartao2Previsto: cartoesExtras.find(c => c.tipo === 'cartao2')?.previsto ?? 0,
      principalPrevistoPorResponsavel: previstoPrincipalPorResponsavel,
    },
    resumoCaixa: {
      receitaTotal, contasFixas: contasFixasAtual,
      fatura: faturaEfetiva, faturaEhPrevisto: !temLancamentosEfetivos, pendentesNaFatura, extras: 0,
      totalGastos, totalGastosDespesas, sobraLiquida, saldoPrevisto, percentualComprometimento,
      todasDespesasPagas,
    },
    investimentos: (invData || []).map(i => ({ ...i, aportado: aportadoMap[i.id] || 0 })),
    dataFechamentoNubank,
    atividadeRecente: await atividadeRecentePromise,
  }
}

const CHAVE_OCULTAR_SALDO = 'dashboard:ocultar-saldo'

/** O Fin no atalho: o mesmo robô do chat, um pouco maior que os ícones vizinhos para o rosto ser legível. */
const IconeFin = criarIconeFin(22)

// Atalhos do Resumo. `offline`: rota que
// funciona sem conexão (mesmo critério do ROTAS_OFFLINE do BottomNav) — é a
// única que aparece offline, e abre por navegação completa para o service
// worker servir a página do cache.
const ATALHOS: { label: string; Icon: React.ComponentType<{ className?: string; strokeWidth?: number }>; href: string; offline?: boolean }[] = [
  { label: 'Mercado', Icon: ShoppingBasket, href: '/lista-mercado', offline: true },
  { label: 'Fin', Icon: IconeFin, href: '/chat' },
  { label: 'Compras', Icon: ShoppingCart, href: '/compras' },
]

const FATURA_INICIAL: FaturaState = {
  totalRealizado: 0,
  principalBlocks: [],
  cartoesExtras: [],
  totaisPorResponsavel: [],
  cartao1Nome: 'Cartão 1',
  cartao2Nome: 'Cartão 2',
  cartao1Previsto: 0,
  cartao2Previsto: 0,
  principalPrevistoPorResponsavel: {},
}

const RESUMO_INICIAL: ResumoCaixaState = {
  receitaTotal: 0, contasFixas: 0, fatura: 0, faturaEhPrevisto: false, pendentesNaFatura: 0, extras: 0,
  totalGastos: 0, totalGastosDespesas: 0, sobraLiquida: 0, saldoPrevisto: 0, percentualComprometimento: 0,
  todasDespesasPagas: false,
}

export default function Dashboard() {
  const router = useRouter()
  const { mesAtual, setMesAtual } = useMes()

  const [dados, setDados] = useState<DashboardData>({
    fatura: FATURA_INICIAL,
    resumoCaixa: RESUMO_INICIAL,
    investimentos: [],
    dataFechamentoNubank: null,
    atividadeRecente: null,
  })

  const [seletorAberto, setSeletorAberto] = useState(false)
  const [drawerAberto, setDrawerAberto] = useState(false)
  const [detalhesPonto, setDetalhesPonto] = useState<{ serie: string; mes: string; valor: number; itens: Record<string, unknown>[] } | null>(null)
  const [composicaoAberta, setComposicaoAberta] = useState(false)
  const [composicaoDados, setComposicaoDados] = useState<ComposicaoFaturaDados | null>(null)

  const abrirDetalhesProjecao = useCallback((responsavel: string, valor: number, itens: ProjecaoItem[]) => {
    setDetalhesPonto({
      serie: `Parcelas previstas — ${responsavel}`,
      mes: format(mesAtual, 'MMMM yyyy', { locale: ptBR }).replace(/^\w/, c => c.toUpperCase()),
      valor,
      itens: itens as unknown as Record<string, unknown>[],
    })
    setDrawerAberto(true)
  }, [mesAtual])
  const abrirComposicaoFatura = useCallback((responsavel: string, total: number, composicao: ComposicaoGastos) => {
    setComposicaoDados({
      responsavel,
      mes: format(mesAtual, 'MMMM yyyy', { locale: ptBR }).replace(/^\w/, c => c.toUpperCase()),
      mesRefFatura: format(startOfMonth(addMonths(mesAtual, 1)), 'yyyy-MM'),
      total,
      ...composicao,
    })
    setComposicaoAberta(true)
  }, [mesAtual])
  // Leva o usuário à tela de Compras já filtrada pelos mesmos lançamentos que
  // compõem o card em que ele deu duplo clique/toque no modal de composição.
  const verComprasDoTipo = useCallback((tipo: TipoGasto) => {
    if (!composicaoDados) return
    const params = new URLSearchParams({
      mes: composicaoDados.mesRefFatura,
      cartao: 'nubank',
      responsavel: composicaoDados.responsavel,
      tipo,
    })
    setComposicaoAberta(false)
    router.push(`/compras?${params.toString()}`)
  }, [composicaoDados, router])
  const [aba, setAba] = useState<'resumo' | 'graficos'>('resumo')
  const [graficosAbertos, setGraficosAbertos] = useState(false)
  const [visaoGastosDiarios, setVisaoGastosDiarios] = useState<'valor' | 'burndown'>('valor')
  const [emailUsuario, setEmailUsuario] = useState<string | null>(null)

  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => {
      setEmailUsuario(user?.email ?? null)
    })
  }, [])

  const handleSetAba = useCallback((novaAba: 'resumo' | 'graficos') => {
    setAba(novaAba)
    if (novaAba === 'graficos') setGraficosAbertos(true)
  }, [])

  // Toque numa coluna de "Categorias de Despesas" → drawer com os lançamentos
  // do planejamento que compõem aquela categoria no mês.
  const abrirDetalhesCategoria = useCallback(
    (categoria: string, valor: number, itens: Record<string, unknown>[]) => {
      setDetalhesPonto({
        serie: categoria,
        mes: format(mesAtual, "MMMM 'de' yyyy", { locale: ptBR }),
        valor,
        itens,
      })
      setDrawerAberto(true)
    },
    [mesAtual],
  )

  const { fatura, resumoCaixa, investimentos, dataFechamentoNubank, atividadeRecente } = dados

  const applyData = useCallback((data: unknown) => {
    setDados(data as DashboardData)
  }, [])

  const fetcher = useCallback(
    () => carregarDados(mesAtual),
    [mesAtual]
  )

  const { status, isOnline } = useGlobalSync({
    cacheKey: `dashboard-v5:${format(mesAtual, 'yyyy-MM')}`,
    tables: ['transacoes_nubank', 'planejamento', 'investimentos', 'investimentos_aportes', 'reservas_fatura', 'reservas_fatura_baixas'],
    fetcher,
    onData: applyData,
    pollInterval: 45_000,
  })

  useEffect(() => {
    if (!isOnline) return

    const prefetch = async (mes: Date) => {
      const storageKey = `datasync:dashboard-v5:${format(mes, 'yyyy-MM')}`
      if (localStorage.getItem(storageKey)) return
      try {
        const data = await carregarDados(mes)
        localStorage.setItem(storageKey, JSON.stringify({ data, ts: Date.now() }))
      } catch { /* background-only; ignore errors */ }
    }

    const prev = subMonths(mesAtual, 1)
    const next = addMonths(mesAtual, 1)

    if ('requestIdleCallback' in window) {
      const id1 = requestIdleCallback(() => { prefetch(prev) }, { timeout: 6000 })
      const id2 = requestIdleCallback(() => { prefetch(next) }, { timeout: 6000 })
      return () => { cancelIdleCallback(id1); cancelIdleCallback(id2) }
    }
    const t1 = setTimeout(() => prefetch(prev), 2500)
    const t2 = setTimeout(() => prefetch(next), 3500)
    return () => { clearTimeout(t1); clearTimeout(t2) }
  }, [mesAtual, isOnline])

  usePrefetchPages(mesAtual, isOnline)

  const carregando = status === 'loading'

  const nomeLogado = emailUsuario ? nomeDoUsuario(emailUsuario) : null
  const isMatheus = !emailUsuario || emailUsuario.toLowerCase().includes('matheus')

  const saldoAtualWarning = useMemo(() =>
    resumoCaixa.sobraLiquida >= 0 && resumoCaixa.receitaTotal > 0 && (resumoCaixa.sobraLiquida / resumoCaixa.receitaTotal) * 100 <= 10,
    [resumoCaixa.sobraLiquida, resumoCaixa.receitaTotal]
  )

  // Barra e saldo ficam sobre o topo índigo: branco = saudável, âmbar/vermelho
  // claros mantêm o alerta legível sobre o fundo colorido.
  const comprometimentoBarColor = useMemo(() =>
    resumoCaixa.percentualComprometimento > 90 ? 'bg-red-300' :
    resumoCaixa.percentualComprometimento > 70 ? 'bg-amber-300' :
    'bg-white',
    [resumoCaixa.percentualComprometimento]
  )

  const heroSaldo = resumoCaixa.sobraLiquida
  const heroColor = heroSaldo < 0 ? 'text-red-200' : saldoAtualWarning ? 'text-amber-200' : 'text-white'
  const saldoAnimado = useCountUp(heroSaldo)
  const saldoTexto = fmt(saldoAnimado)
  const idxVirgula = saldoTexto.lastIndexOf(',')
  const saldoInt = idxVirgula >= 0 ? saldoTexto.slice(0, idxVirgula) : saldoTexto
  const saldoDec = idxVirgula >= 0 ? saldoTexto.slice(idxVirgula) : ''

  const { syncState } = useRefreshContext()
  // useOnline (e não o isOnline do sync): é igual no servidor e no 1º render
  // do cliente, então os atalhos não causam erro de hidratação.
  const online = useOnline()

  // Olho do topo: esconde todos os valores do dashboard — textos viram
  // MASCARA_VALOR e gráficos ficam borrados (via ValoresOcultosProvider).
  // Preferência por aparelho — fica no localStorage.
  const [ocultarSaldo, setOcultarSaldo] = useState(false)
  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setOcultarSaldo(localStorage.getItem(CHAVE_OCULTAR_SALDO) === '1')
    } catch { /* storage indisponível: mostra os valores */ }
  }, [])
  const alternarOcultarSaldo = useCallback(() => {
    const novo = !ocultarSaldo
    setOcultarSaldo(novo)
    try { localStorage.setItem(CHAVE_OCULTAR_SALDO, novo ? '1' : '0') } catch { /* ignora */ }
  }, [ocultarSaldo])
  const mascarar = useCallback((v: number) => (ocultarSaldo ? MASCARA_VALOR : fmt(v)), [ocultarSaldo])
  // Detalhes que saíram da linha sob a barra para não poluir o topo: ficam no (i) do saldo
  const detalheSaldo = [
    resumoCaixa.pendentesNaFatura > 0 && `Inclui ${mascarar(resumoCaixa.pendentesNaFatura)} que ainda vão cair na fatura.`,
  ].filter(Boolean).map(t => `${t} `).join('')

  const totalInvestido = useMemo(
    () => investimentos.reduce((a, i) => a + i.aportado, 0),
    [investimentos]
  )

  // Blocos do principal na ordem de exibição: usuário logado primeiro.
  const blocosPrincipal = useMemo(
    () => ordenarResponsaveis(fatura.principalBlocks.map(b => b.responsavel), isMatheus ? 'Matheus' : 'Jeniffer')
      .map(r => fatura.principalBlocks.find(b => b.responsavel === r)!)
      .filter(Boolean),
    [fatura.principalBlocks, isMatheus]
  )

  const totalProjecaoParcelas = useMemo(
    () => fatura.principalBlocks.reduce((acc, b) => acc + b.projecaoParcelas, 0),
    [fatura.principalBlocks]
  )

  // ── Fatura: o bloco de quem está logado fica fixo; o resto gira ──
  const blocoUsuario = blocosPrincipal[0] ?? null
  const itensFaturaRotativos = useMemo<ItemCarrossel[]>(() => {
    // Todos os slides seguem o mesmo padrão: título pequeno em caixa alta e
    // conteúdo em cartões brancos arredondados sobre o fundo do carrossel.
    const titulo = (texto: string) => (
      <p className="text-[11px] leading-4 font-semibold uppercase tracking-wide text-gray-500 mb-2 pr-16 truncate">{texto}</p>
    )
    const itens: ItemCarrossel[] = blocosPrincipal.slice(1).map(bloco => ({
      chave: `bloco-${bloco.responsavel}`,
      conteudo: (
        <div>
          {titulo('Cartão principal')}
          <div className="bg-white dark:bg-white/5 rounded-xl px-3 pt-2.5 pb-0.5">
            <BlocoFaturaPrincipal bloco={bloco} onComposicao={abrirComposicaoFatura} onProjecao={abrirDetalhesProjecao} />
          </div>
        </div>
      ),
    }))
    if (fatura.cartoesExtras.length > 0) {
      itens.push({
        chave: 'outros-cartoes',
        conteudo: (
          <div>
            {titulo('Outros cartões')}
            <div className="space-y-2">
              {fatura.cartoesExtras.map((card) => {
                // Nome em linha própria (antes dividia a linha com os valores e
                // era cortado: "PicPay M..."); valores e barra de uso logo abaixo.
                const cor = estiloResponsavel(card.responsavelDono)
                const temPrevisto = card.previsto > 0
                const pct = temPrevisto ? Math.round((card.atual / card.previsto) * 100) : null
                const excedeu = temPrevisto && card.atual > card.previsto
                return (
                  <div key={card.tipo} className="flex items-center gap-3 py-2.5 px-3 bg-white dark:bg-white/5 rounded-xl">
                    <span className={`w-9 h-9 shrink-0 rounded-xl flex items-center justify-center ${cor.badge}`}>
                      <CreditCard className="w-[18px] h-[18px]" aria-hidden="true" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-sm font-semibold text-gray-800 truncate">{card.label}</span>
                        {pct !== null && !ocultarSaldo && (
                          <span className={`text-[11px] font-semibold num shrink-0 ${excedeu ? 'text-red-500' : 'text-gray-500'}`}>
                            {pct}%
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-xs text-gray-500 num truncate">
                        <span className={`text-[13px] font-semibold ${excedeu ? 'text-red-500' : 'text-gray-800'}`}>{mascarar(card.atual)}</span>
                        {' '}{temPrevisto ? <>de {mascarar(card.previsto)}</> : 'sem previsto'}
                      </p>
                      {temPrevisto && (
                        <div className={`mt-1.5 h-1.5 rounded-full overflow-hidden ${cor.trilho}`}>
                          <div
                            className={`h-full rounded-full transition-[width] duration-500 ${excedeu ? 'bg-red-500' : cor.segNovo}`}
                            style={{ width: `${Math.min(pct ?? 0, 100)}%` }}
                          />
                        </div>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        ),
      })
    }
    if (fatura.totaisPorResponsavel.length > 0) {
      itens.push({
        chave: 'totais',
        conteudo: (
          <div>
            {titulo('Total por pessoa · todos os cartões')}
            <div className="grid grid-cols-2 gap-2">
              {fatura.totaisPorResponsavel.map((t) => {
                const cor = estiloResponsavel(t.responsavel)
                const temPrevisto = t.previsto > 0
                const pct = temPrevisto ? Math.round((t.atual / t.previsto) * 100) : null
                const excedeu = temPrevisto && t.atual > t.previsto
                return (
                  <div key={t.responsavel} className="bg-white dark:bg-white/5 rounded-xl p-3 min-w-0">
                    <div className="flex items-center justify-between gap-1.5 mb-1.5 min-w-0">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <div className={`w-2 h-2 rounded-full shrink-0 ${cor.ponto}`} />
                        <span className="text-xs font-semibold text-gray-700 truncate">{t.responsavel}</span>
                      </div>
                      {pct !== null && !ocultarSaldo && (
                        <span className={`text-[11px] font-semibold num shrink-0 ${excedeu ? 'text-red-500' : 'text-gray-500'}`}>{pct}%</span>
                      )}
                    </div>
                    <p className={`text-lg font-bold num leading-tight truncate ${excedeu ? 'text-red-500' : 'text-gray-900'}`}>{mascarar(t.atual)}</p>
                    <p className="text-[11px] text-gray-500 num mt-0.5 truncate">
                      {temPrevisto ? <>de {mascarar(t.previsto)}</> : 'sem previsto'}
                    </p>
                    {temPrevisto && (
                      <div className={`mt-2 h-1.5 rounded-full overflow-hidden ${cor.trilho}`}>
                        <div
                          className={`h-full rounded-full transition-[width] duration-500 ${excedeu ? 'bg-red-500' : cor.segNovo}`}
                          style={{ width: `${Math.min(pct ?? 0, 100)}%` }}
                        />
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        ),
      })
    }
    return itens
  }, [blocosPrincipal, fatura.cartoesExtras, fatura.totaisPorResponsavel, mascarar, ocultarSaldo, abrirComposicaoFatura, abrirDetalhesProjecao])

  // ── Destaques do topo: giram sob o saldo. Só entram os que têm dado no mês ──
  // Todos com a mesma altura (ícone + título, valor, detalhe) para o topo não
  // "pular" a cada troca; o detalhe ganha linha própria em vez de ser cortado.
  const destaquesTopo = useMemo<ItemCarrossel[]>(() => {
    const rotulo = 'text-[10.5px] uppercase tracking-wide font-semibold text-white/70 leading-none'
    type Icone = React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>
    const destaque = (
      chave: string, Icon: Icone, titulo: string, valor: React.ReactNode,
      sub?: React.ReactNode, opts: { progresso?: number; iconeSoEmTelaLarga?: boolean } = {},
    ): ItemCarrossel => {
      const corpo = (
        <div className="flex items-start gap-3 min-h-[66px]">
          <span className={`mt-0.5 w-9 h-9 shrink-0 rounded-xl bg-white/15 items-center justify-center ${opts.iconeSoEmTelaLarga ? 'hidden min-[400px]:flex' : 'flex'}`}>
            <Icon className="w-[18px] h-[18px]" aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <p className={`${rotulo} pr-14 leading-snug`}>{titulo}</p>
            <div className="mt-1 text-[17px] font-bold leading-tight break-words">{valor}</div>
            {sub && <div className="mt-0.5 text-xs text-white/75 leading-snug break-words">{sub}</div>}
            {opts.progresso !== undefined && (
              <div className="mt-1.5 h-1 bg-white/20 rounded-full overflow-hidden">
                <div className="h-full bg-white/80 rounded-full" style={{ width: `${Math.round(Math.min(Math.max(opts.progresso, 0), 1) * 100)}%` }} />
              </div>
            )}
          </div>
        </div>
      )
      return {
        chave,
        conteudo: corpo,
      }
    }
    const pct = (atual: number, base: number) => Math.round(((atual - base) / base) * 100)
    const variacao = (p: number) => (
      <span className={p > 0 ? 'text-red-200 font-semibold' : 'text-emerald-200 font-semibold'}>
        {p > 0 ? '▲' : '▼'} <span className="num">{Math.abs(p)}%</span>
      </span>
    )

    const itens: ItemCarrossel[] = [{
      chave: 'receita-gastos',
      conteudo: (
        <div className="grid grid-cols-2 gap-3 min-h-[66px] pt-3 items-center">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-8 h-8 shrink-0 rounded-lg bg-white/15 hidden min-[360px]:flex items-center justify-center">
              <TrendingUp className="w-4 h-4 text-emerald-200" aria-hidden="true" />
            </span>
            <span className="min-w-0">
              <span className={`block ${rotulo}`}>Receita</span>
              <span className="block mt-1 text-[15px] font-bold num whitespace-nowrap">{mascarar(resumoCaixa.receitaTotal)}</span>
            </span>
          </div>
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-8 h-8 shrink-0 rounded-lg bg-white/15 hidden min-[360px]:flex items-center justify-center">
              <TrendingDown className="w-4 h-4 text-red-200" aria-hidden="true" />
            </span>
            <span className="min-w-0">
              <span className={`block ${rotulo}`}>Gastos</span>
              <span className="block mt-1 text-[15px] font-bold num whitespace-nowrap">{mascarar(resumoCaixa.totalGastosDespesas)}</span>
            </span>
          </div>
        </div>
      ),
    }]

    // Gasto de cada pessoa nos últimos dias (data da compra, todos os cartões)
    const ativ = atividadeRecente
    if (ativ && ativ.comprasJanela > 0) {
      const ritmo = ativ.mediaDiariaAnterior > 0 ? pct(ativ.totalJanela / ativ.dias, ativ.mediaDiariaAnterior) : null
      // Todos aparecem (quem não comprou fica com R$ 0), quem está logado primeiro
      const totais = new Map(ativ.porPessoa.map(p => [p.responsavel, p.total]))
      const pessoas = ordenarResponsaveis(
        [...new Set<string>([...RESPONSAVEIS, ...totais.keys()])],
        isMatheus ? 'Matheus' : 'Jeniffer',
      ).slice(0, 3)
      itens.push(destaque('ultimos-dias', Users, `Gastos dos últimos ${ativ.dias} dias`,
        <span className="grid grid-cols-3 gap-x-2">
          {pessoas.map(r => {
            const total = totais.get(r) ?? 0
            return (
              <span key={r} className="min-w-0">
                <span className="flex items-center gap-1.5 text-[11px] font-medium text-white/80 leading-none">
                  <span className={`w-2 h-2 rounded-full shrink-0 ring-1 ring-white/40 ${estiloResponsavel(r).ponto}`} aria-hidden="true" />
                  <span className="break-words">{r}</span>
                </span>
                <span className={`block mt-px text-[15px] num whitespace-nowrap ${total === 0 ? 'text-white/55' : ''}`}>{mascarar(total)}</span>
              </span>
            )
          })}
        </span>,
        <>
          <span className="num">{mascarar(ativ.totalJanela)}</span> em <span className="num">{ativ.comprasJanela}</span> {ativ.comprasJanela === 1 ? 'compra' : 'compras'}
          {ritmo !== null && Math.abs(ritmo) >= 5 && <> · {variacao(ritmo)} vs. média</>}
        </>,
        { iconeSoEmTelaLarga: true }))
    }

    const ehMesCorrente = format(mesAtual, 'yyyy-MM') === format(new Date(), 'yyyy-MM')
    if (dataFechamentoNubank) {
      const d = new Date(dataFechamentoNubank + 'T12:00:00')
      const hoje = startOfDay(new Date())
      const dias = differenceInCalendarDays(d, hoje)
      if (dias >= 0 && dias <= 45) {
        const ciclo = Math.max(differenceInCalendarDays(d, subMonths(d, 1)), 1)
        const texto = dias === 0 ? 'Fecha hoje' : dias === 1 ? 'Fecha amanhã' : `Faltam ${dias} dias`
        itens.push(destaque('fechamento', CalendarClock, 'Fechamento da fatura', texto,
          `NuBank fecha ${format(d, "EEEE, dd/MM", { locale: ptBR })}`,
          { progresso: (ciclo - dias) / ciclo }))

        // Quanto dá para gastar por dia até o fechamento sem ficar no vermelho
        if (ehMesCorrente && dias > 0 && resumoCaixa.sobraLiquida > 0 && resumoCaixa.receitaTotal > 0) {
          itens.push(destaque('por-dia', Gauge, 'Dá para gastar por dia',
            <><span className="num">{mascarar(resumoCaixa.sobraLiquida / dias)}</span><span className="text-sm font-semibold text-white/75">/dia</span></>,
            `por ${dias} ${dias === 1 ? 'dia' : 'dias'}, até o fechamento, sem ficar no vermelho`))
        }
      }
    }

    if (ativ && ativ.totalSemana > 0) {
      const p = ativ.totalSemanaAnterior > 0 ? pct(ativ.totalSemana, ativ.totalSemanaAnterior) : null
      itens.push(destaque('semana', Activity, 'Gastos nos últimos 7 dias',
        <span className="num">{mascarar(ativ.totalSemana)}</span>,
        p !== null
          ? <>{variacao(p)} vs. 7 dias anteriores (<span className="num">{mascarar(ativ.totalSemanaAnterior)}</span>)</>
          : 'sem compras nos 7 dias anteriores'))
    }

    if (ativ?.maiorCompraSemana) {
      const m = ativ.maiorCompraSemana
      itens.push(destaque('maior-compra', Receipt, 'Maior compra da semana',
        <span className="num">{mascarar(m.valor)}</span>,
        `${m.descricao} · ${m.responsavel} · ${format(new Date(m.data + 'T12:00:00'), 'dd/MM')}`))
    }

    const metaInvest = resumoCaixa.sobraLiquida > 0
      ? investimentos.reduce((a, i) => a + resumoCaixa.sobraLiquida * i.percentual / 100, 0)
      : 0
    if (investimentos.length > 0 && metaInvest > 0) {
      const p = Math.round((totalInvestido / metaInvest) * 100)
      itens.push(destaque('investimentos', PiggyBank, 'Investimentos',
        p >= 100 ? 'Meta do mês atingida' : <><span className="num">{p}%</span> da meta do mês</>,
        <>Aportado <span className="num">{mascarar(totalInvestido)}</span> de <span className="num">{mascarar(metaInvest)}</span></>,
        { progresso: totalInvestido / metaInvest }))
    }

    if (resumoCaixa.pendentesNaFatura > 0) {
      itens.push(destaque('a-cair', Clock, 'Ainda vai cair na fatura',
        <span className="num">{mascarar(resumoCaixa.pendentesNaFatura)}</span>,
        'assinaturas e compras previstas'))
    }

    const ultimas = fatura.principalBlocks.flatMap(b => b.projecaoItens).filter(i => i.total_parcelas > 1 && i.parcela_atual === i.total_parcelas)
    if (ultimas.length > 0) {
      const libera = ultimas.reduce((a, i) => a + i.valor, 0)
      itens.push(destaque('parcelas-fim', Hourglass,
        'Parcelas no fim',
        `${ultimas.length} ${ultimas.length === 1 ? 'parcela termina' : 'parcelas terminam'} este mês`,
        <>liberam <span className="num">{mascarar(libera)}</span>/mês a partir do próximo</>))
    }

    if (resumoCaixa.contasFixas > 0) {
      itens.push(destaque('contas-fixas', Home, 'Contas fixas do mês',
        <span className="num">{mascarar(resumoCaixa.contasFixas)}</span>,
        resumoCaixa.extras > 0 ? <>mais <span className="num">{mascarar(resumoCaixa.extras)}</span> em despesas extras</> : undefined))
    }

    return itens
  }, [resumoCaixa, dataFechamentoNubank, atividadeRecente, isMatheus, mesAtual, investimentos, totalInvestido, fatura.principalBlocks, mascarar])

  const hora = new Date().getHours()
  const saudacao = hora < 12 ? 'Bom dia' : hora < 18 ? 'Boa tarde' : 'Boa noite'

  return (
    <ValoresOcultosProvider ocultar={ocultarSaldo}>
    <div className="min-h-screen bg-gray-50 page-bottom-safe page-enter">

      <PeriodSelectorSheet
        isOpen={seletorAberto}
        currentPeriod={mesAtual}
        onConfirm={setMesAtual}
        onClose={() => setSeletorAberto(false)}
      />

      {/* ── Topo colorido: saldo do mês ── */}
      <header data-page-header className="bg-primary-600 dark:bg-primary-900 text-white px-5 md:px-6 lg:px-8
                         pt-[calc(1rem+var(--safe-top))] pb-9 lg:pt-6 lg:pb-8 lg:mt-4 lg:mx-8 lg:rounded-3xl">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="truncate text-base leading-tight">
              {/* Nome de quem está logado; até o e-mail carregar, só a saudação */}
              <span className="text-white/80">{saudacao}{nomeLogado ? ',' : ''}</span>
              {nomeLogado && <>{' '}<span className="font-bold">{nomeLogado}</span></>}
            </h1>
            {/* Momento da última importação; toque leva para a tela de importação */}
            <UltimaImportacaoInfo href="/importar" className="text-white/75" />
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={alternarOcultarSaldo}
              className="w-11 h-11 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center
                         tap-scale focus:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
              aria-label={ocultarSaldo ? 'Mostrar valores' : 'Ocultar valores'}
              aria-pressed={ocultarSaldo}
            >
              {ocultarSaldo ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
            </button>
            <NotificacoesBell tone="inverse" />
          </div>
        </div>

        <div className="mt-3 flex items-center justify-between gap-2">
          <MonthSelector
            tone="inverse"
            value={mesAtual}
            onChange={setMesAtual}
            onOpenSelector={() => setSeletorAberto(true)}
          />
          {/* Só aparece quando há algo a avisar: sem conexão ou sincronizando */}
          {syncState && (syncState.status === 'offline' || syncState.status === 'loading') && (
            <DataStatusIndicator
              status={syncState.status}
              lastUpdated={syncState.lastUpdated}
              onRefresh={syncState.refetch}
              compact
            />
          )}
        </div>

        <div className="mt-4">
          {carregando ? (
            <div className="space-y-3" aria-hidden="true">
              <div className="skeleton-inverse h-4 w-36 rounded-full" />
              <div className="skeleton-inverse h-10 w-56" />
              <div className="skeleton-inverse h-1.5 w-full rounded-full" />
              <div className="grid grid-cols-2 gap-2 pt-1">
                <div className="skeleton-inverse h-12 rounded-xl" />
                <div className="skeleton-inverse h-12 rounded-xl" />
              </div>
            </div>
          ) : (
            <div className="content-enter">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm text-white/85 flex items-center gap-1">
                  {resumoCaixa.faturaEhPrevisto ? 'Saldo estimado do mês' : 'Saldo atual do mês'}
                  <InfoPopover tone="inverse" texto={`${detalheSaldo}Quanto sobra da renda após todos os gastos do mês. 'Saldo atual' usa os lançamentos reais da fatura NuBank mais o que ainda vai cair nela: assinaturas que não apareceram na fatura e compras previstas ainda não feitas. 'Saldo estimado' aparece quando a fatura ainda não tem lançamentos — o valor é calculado com base nas parcelas em andamento. O valor menor ao lado ('Previsto') é o saldo pelo planejamento do mês. Branco = saldo saudável, âmbar = sobra abaixo de 10% da renda, vermelho = saldo negativo. A barra mostra o % da renda comprometido com gastos.`} />
                </p>
                {resumoCaixa.todasDespesasPagas ? (
                  <span key="historico" className="text-xs rounded-full px-2.5 py-1 font-semibold bg-white/15 badge-fade-in">
                    Histórico
                  </span>
                ) : resumoCaixa.faturaEhPrevisto ? (
                  <span key="previsao" className="text-xs rounded-full px-2.5 py-1 font-semibold bg-white/15 badge-fade-in">
                    Previsão
                  </span>
                ) : null}
              </div>

              {/* Previsto ao lado do real, discreto: só referência, o destaque é o saldo real */}
              <div className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                <p className={`text-[38px] lg:text-5xl font-extrabold leading-[1.05] num value-tight ${heroColor}`}>
                  {ocultarSaldo ? 'R$ ••••••' : (
                    <>{saldoInt}<span className="text-[22px] lg:text-3xl font-bold opacity-75">{saldoDec}</span></>
                  )}
                </p>
                {resumoCaixa.receitaTotal > 0 && (
                  <p className="text-xs lg:text-sm text-white/55 num whitespace-nowrap">
                    Previsto {mascarar(resumoCaixa.saldoPrevisto)}
                  </p>
                )}
              </div>

              {/* Barra e % na mesma linha: o topo fica mais baixo e a fatura
                  de quem está logado aparece sem rolar */}
              <div className="mt-2.5 flex items-center gap-3">
                <div className="flex-1 h-1.5 bg-white/20 rounded-full overflow-hidden">
                  <div
                    key={resumoCaixa.percentualComprometimento}
                    className={`h-full rounded-full bar-enter ${comprometimentoBarColor}`}
                    style={{ '--bar-w': `${Math.min(resumoCaixa.percentualComprometimento, 100)}%` } as React.CSSProperties}
                  />
                </div>
                <p className="shrink-0 text-xs text-white/85 leading-none">
                  <span className="font-semibold num">{formatDecimal(resumoCaixa.percentualComprometimento)}%</span> da renda
                </p>
              </div>

              {/* Destaques do mês: troca sozinho (receita e gastos, fechamento,
                  investimentos, o que ainda vai cair…). Toque pausa até tocar
                  de novo — por isso os destaques não abrem outras telas. */}
              <CarrosselRotativo
                tone="inverse"
                itens={destaquesTopo}
                intervaloMs={6000}
                rotulo="Destaques do mês"
                pontosNoTopo
                alturaDoMaior
                className="mt-3 bg-white/10 rounded-xl px-3 py-2"
              />
            </div>
          )}
        </div>
      </header>

      {/* ── Folha de conteúdo sobreposta ao topo ── */}
      <div className="-mt-6 lg:mt-0 rounded-t-3xl lg:rounded-none bg-gray-50 pt-5 lg:pt-6">
      <div className="page-content">

        {/* Abas com pílula deslizante */}
        <div className="relative grid grid-cols-2 bg-gray-100 rounded-full p-1 mb-3 lg:max-w-xs">
          <span
            aria-hidden="true"
            className={`absolute top-1 bottom-1 left-1 w-[calc(50%-4px)] rounded-full bg-white shadow-sm
                        transition-transform duration-300 ease-smooth ${aba === 'graficos' ? 'translate-x-full' : ''}`}
          />
          {(['resumo', 'graficos'] as const).map((t) => (
            <button
              key={t}
              onClick={() => handleSetAba(t)}
              aria-pressed={aba === t}
              className={`relative py-2 rounded-full text-sm font-semibold transition-colors duration-200 ${
                aba === t ? 'text-gray-900' : 'text-gray-500 hover:text-gray-700'
              }`}
            >
              {t === 'resumo' ? 'Resumo' : 'Gráficos'}
            </button>
          ))}
        </div>

        {/* ── Resumo tab ── */}
        <div key={`resumo-${aba}`} className={aba === 'resumo' ? 'tab-enter-left space-y-4' : 'hidden'}>

          {/* ── 1. Atalhos — uma fileira de pílulas de 36px, para não empurrar a
                 fatura: o bloco do 1º usuário continua visível ao abrir o app ── */}
          <nav aria-label="Atalhos" className="grid grid-cols-3 gap-2 lg:flex -mb-1">
            {ATALHOS.filter(a => online || a.offline).map(({ label, Icon, href }) => {
              const conteudo = (
                <>
                  <Icon className="w-4 h-4 text-primary-600 dark:text-primary-300 shrink-0" strokeWidth={2.25} />
                  {label}
                </>
              )
              const classe = 'inline-flex items-center justify-center gap-1.5 h-9 px-2 lg:px-4 rounded-full bg-white dark:bg-white/10 shadow-soft text-[13px] font-semibold text-gray-700 dark:text-gray-200 whitespace-nowrap min-w-0 tap-scale focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-400'
              return online ? (
                <Link key={label} href={href} className={classe}>{conteudo}</Link>
              ) : (
                <a key={label} href={href} className={classe}>{conteudo}</a>
              )
            })}
          </nav>

          {/* ── 2. Fatura dos cartões (logo após os atalhos: visível ao abrir o app) ── */}
          <div className="bg-white rounded-3xl shadow-soft p-4">
            <div className="flex items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-full bg-primary-50 flex items-center justify-center">
                  <CreditCard className="w-4 h-4 text-primary-600" />
                </div>
                <h2 className="text-base font-semibold text-gray-800 flex items-center gap-1.5">
                  Fatura NuBank
                  <InfoPopover texto="Gastos no NuBank divididos por pessoa. 'Atual': valor já lançado na fatura do mês. 'Previsto': orçamento planejado. 'Sobra': margem restante dentro do orçamento. 'A cair': o que ainda vai entrar na fatura — parcelas previstas (quando a fatura ainda não tem lançamentos), assinaturas a cobrar e compras previstas (tela Compras previstas); toque para ver o detalhe. Esses valores já estão descontados do restante e do saldo do mês. 'Outros cartões' e o 'Resumo' consolidam todos os cartões por pessoa." />
                </h2>
              </div>
              {dataFechamentoNubank && !carregando && (() => {
                const d = new Date(dataFechamentoNubank + 'T12:00:00')
                return (
                  <div className="shrink-0 bg-gray-100 dark:bg-white/15 rounded-full px-3 py-1 text-xs text-gray-500 dark:text-gray-300 whitespace-nowrap">
                    Fecha <span className="font-bold text-gray-800 dark:text-white num">{format(d, 'dd/MM')}</span>
                    {' · '}{format(d, 'EEE', { locale: ptBR }).replace('.', '')}
                  </div>
                )
              })()}
            </div>

            {carregando ? (
              <div className="skeleton-group space-y-3">
                <div className="h-8 bg-gray-100 rounded-xl w-2/5" />
                <div className="grid grid-cols-2 gap-3">
                  <div className="h-28 bg-gray-100 rounded-2xl" />
                  <div className="h-28 bg-gray-100 rounded-2xl" />
                </div>
              </div>
            ) : (
              <div className="content-enter">
                {/* Total */}
                <div className="mb-3 pb-3 border-b border-gray-100 flex items-baseline justify-between gap-3 flex-wrap">
                  <p className="text-xs font-medium text-gray-500">Total atual</p>
                  {(() => {
                    const totalExibido = fatura.totalRealizado > 0 ? fatura.totalRealizado : totalProjecaoParcelas
                    const totalStr = mascarar(totalExibido)
                    const commaIdx = totalStr.lastIndexOf(',')
                    const intPart = commaIdx >= 0 ? totalStr.slice(0, commaIdx) : totalStr
                    const decPart = commaIdx >= 0 ? totalStr.slice(commaIdx) : ''
                    return (
                      <div className="text-right">
                        <p className="text-2xl font-bold text-gray-900 num leading-none">
                          {intPart}<span className="text-gray-300">{decPart}</span>
                        </p>
                        {fatura.totalRealizado === 0 && totalProjecaoParcelas > 0 && (
                          <button
                            type="button"
                            onClick={() => abrirDetalhesProjecao('Todos', totalProjecaoParcelas, fatura.principalBlocks.flatMap(b => b.projecaoItens))}
                            className="text-[10px] text-orange-500 font-medium underline decoration-dotted underline-offset-2 mt-1"
                          >
                            soma das parcelas previstas
                          </button>
                        )}
                      </div>
                    )
                  })()}
                </div>

                {/* Fixo: a fatura de quem está logado (primeiro bloco). O resto —
                    outras pessoas, outros cartões e totais — gira num carrossel;
                    tocar nele abre tudo de uma vez. */}
                {blocoUsuario && (
                  <BlocoFaturaPrincipal
                    bloco={blocoUsuario}
                    onComposicao={abrirComposicaoFatura}
                    onProjecao={abrirDetalhesProjecao}
                  />
                )}
                {itensFaturaRotativos.length > 0 && (
                  <CarrosselRotativo
                    expansivel
                    itens={itensFaturaRotativos}
                    intervaloMs={5000}
                    rotulo="Demais faturas"
                    className="mt-3 bg-gray-50 dark:bg-white/5 rounded-2xl p-3"
                  />
                )}
              </div>
            )}
          </div>

          {/* ── Cotações do dia rolando e notícias (somem se as fontes não
                 responderem). Ficam abaixo da fatura para ela caber na 1ª tela ── */}
          <CotacoesTicker />
          <NoticiasFinancas />


          {/* ── CDI × INCC-M (alerta quando o INCC-M passa o CDI) ── */}
          <GraficoCdiIncc />

          {/* ── 3. Investimentos ── */}
          {(carregando || investimentos.length > 0) && (
            <div className="bg-white rounded-3xl shadow-soft p-4">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-full bg-violet-50 flex items-center justify-center">
                    <PiggyBank className="w-4 h-4 text-violet-600" />
                  </div>
                  <h2 className="text-base font-semibold text-gray-800 flex items-center gap-1.5">
                    Investimentos
                    <InfoPopover texto="Progresso dos aportes do mês em cada investimento. A meta é calculada como um percentual do saldo atual (receita − gastos reais). Verde = meta atingida. A linha 'prev.' indica a meta com base no saldo planejado, quando for diferente do saldo real." />
                  </h2>
                </div>
                <a href="/investimentos" className="text-xs text-violet-600 hover:text-violet-700 transition-colors font-medium">
                  Ver tudo
                </a>
              </div>
              {carregando ? (
                <div className="skeleton-group space-y-2.5">
                  <div className="h-20 bg-gray-100 rounded-2xl" />
                  <div className="h-20 bg-gray-100 rounded-2xl" />
                </div>
              ) : (
                <div className="content-enter space-y-2.5">
                  {investimentos.map((inv) => {
                    const meta = resumoCaixa.sobraLiquida > 0 ? resumoCaixa.sobraLiquida * inv.percentual / 100 : 0
                    const metaPrevista = resumoCaixa.saldoPrevisto > 0 ? resumoCaixa.saldoPrevisto * inv.percentual / 100 : 0
                    const progresso = meta > 0 ? Math.min((inv.aportado / meta) * 100, 100) : 0
                    const concluido = meta > 0 && inv.aportado >= meta
                    const pct = Math.round(progresso)
                    return (
                      <div key={inv.id} className="bg-gray-50 rounded-2xl p-3.5">
                        {/* Name + badge */}
                        <div className="flex items-center justify-between gap-2 mb-2.5">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <div className={`w-1.5 h-1.5 rounded-full shrink-0 ${concluido ? 'bg-emerald-500' : 'bg-violet-400'}`} />
                            <span className="text-sm font-semibold text-gray-700 truncate">{inv.descricao}</span>
                          </div>
                          {concluido ? (
                            <span className="text-[10px] font-bold text-white bg-emerald-500 rounded-full px-2 py-0.5 shrink-0">✓ Calc. Atual</span>
                          ) : (
                            <span className={`text-[11px] font-bold num text-white rounded-full px-2 py-0.5 shrink-0 ${
                              pct >= 80 ? 'bg-amber-400' : 'bg-violet-500'
                            }`}>{pct}%</span>
                          )}
                        </div>

                        {/* Progress bar */}
                        <div className="w-full bg-gray-200 rounded-full h-1.5 mb-2.5 overflow-hidden">
                          <div
                            key={`${inv.id}-${inv.aportado}`}
                            className={`h-full rounded-full bar-enter ${
                              concluido
                                ? 'bg-emerald-400'
                                : pct >= 80
                                ? 'bg-amber-400'
                                : 'bg-violet-400'
                            }`}
                            style={{ '--bar-w': `${progresso}%` } as React.CSSProperties}
                          />
                        </div>

                        {/* Aportado / meta */}
                        <div className="flex items-baseline justify-between gap-2">
                          <span className={`text-base font-bold num ${concluido ? 'text-emerald-600' : 'text-gray-800'}`}>
                            {mascarar(inv.aportado)}
                          </span>
                          <div className="text-right">
                            <span className="text-xs text-gray-400 num">Calculado Atual {mascarar(meta)}</span>
                            {metaPrevista !== meta && metaPrevista > 0 && (
                              <span className="block text-[10px] text-gray-500 num">Previsto {mascarar(metaPrevista)}</span>
                            )}
                          </div>
                        </div>
                      </div>
                    )
                  })}

                  {/* Total row */}
                  {investimentos.length > 0 && (
                    <div className="flex items-center justify-between px-1 pt-1">
                      <span className="text-xs text-gray-400 font-medium">Total aportado</span>
                      <span className="text-sm font-bold text-violet-700 num">{mascarar(totalInvestido)}</span>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

        </div>{/* /resumo */}

        {/* ── Gráficos tab ── */}
        {graficosAbertos && (
          <div key={`graficos-${aba}`} className={aba === 'graficos' ? 'tab-enter-right space-y-4 lg:grid lg:grid-cols-2 lg:gap-6 lg:space-y-0 lg:items-start' : 'hidden'}>

            <div className="bg-white rounded-3xl shadow-soft p-4 lg:col-span-2">
              <div className="flex items-center gap-2 mb-1">
                <div className="w-8 h-8 rounded-full bg-violet-50 flex items-center justify-center shrink-0">
                  <Activity className="w-4 h-4 text-violet-600" />
                </div>
                <h2 className="text-base font-semibold text-gray-800 flex items-center gap-1.5 whitespace-nowrap shrink-0">
                  Gastos Diários
                  <InfoPopover texto="Evolução dos gastos ao longo dos dias do mês selecionado. Considera todas as compras com data de compra registrada no período. Use os filtros para visualizar por pessoa ou por cartão." />
                </h2>
                <div className="inline-flex items-center bg-gray-100 rounded-full p-[2px] gap-[1px] ml-auto shrink-0">
                  <button
                    onClick={() => setVisaoGastosDiarios('valor')}
                    className={`flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold transition-all duration-200 ${
                      visaoGastosDiarios === 'valor'
                        ? 'bg-violet-600 text-white shadow-sm'
                        : 'text-gray-400 hover:text-gray-600'
                    }`}
                  >
                    <TrendingUp className="w-2.5 h-2.5" />
                    Valor
                  </button>
                  <button
                    onClick={() => setVisaoGastosDiarios('burndown')}
                    className={`flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold transition-all duration-200 ${
                      visaoGastosDiarios === 'burndown'
                        ? 'bg-violet-600 text-white shadow-sm'
                        : 'text-gray-400 hover:text-gray-600'
                    }`}
                  >
                    <BarChart2 className="w-2.5 h-2.5" />
                    Burndown
                  </button>
                </div>
              </div>
              <p className="text-xs text-gray-400 mb-4 ml-10">
                {visaoGastosDiarios === 'burndown' ? 'Consumo do previsto · Toque para detalhes' : 'Dia a dia · Toque para detalhes'}
              </p>
              <GraficoOcultavel>
                <GraficoGastosDiarios
                  mesAtual={mesAtual}
                  cartao1Nome={fatura.cartao1Nome}
                  cartao2Nome={fatura.cartao2Nome}
                  visao={visaoGastosDiarios}
                  previsto={{ matheus: fatura.principalPrevistoPorResponsavel.Matheus ?? 0, jeniffer: fatura.principalPrevistoPorResponsavel.Jeniffer ?? 0, cartao1: fatura.cartao1Previsto, cartao2: fatura.cartao2Previsto }}
                  dataFechamentoFatura={dataFechamentoNubank}
                />
              </GraficoOcultavel>
            </div>

            {/* Planejado · Fatura · Limites num único card — antes eram três cards
                seguidos com fontes de dados diferentes e nada explicando a diferença */}
            <PainelCategorias
              mesAtual={mesAtual}
              cartao1Nome={fatura.cartao1Nome}
              cartao2Nome={fatura.cartao2Nome}
              ativo={aba === 'graficos'}
              onCategoriaClicada={abrirDetalhesCategoria}
            />

            <div className="bg-white rounded-3xl shadow-soft p-4 lg:col-span-2">
              <div className="flex items-center gap-2 mb-1">
                <div className="w-8 h-8 rounded-full bg-orange-50 flex items-center justify-center">
                  <Scale className="w-4 h-4 text-orange-500" />
                </div>
                <h2 className="text-base font-semibold text-gray-800 flex items-center gap-1.5">
                  O que mudou no mês
                  <InfoPopover texto="Compara o gasto de cada categoria nesta fatura com a média das 3 faturas anteriores. Enquanto a fatura está em aberto, a média é ajustada à fração do ciclo já decorrida, para não parecer que tudo caiu. Barras vermelhas indicam gasto acima do normal; verdes, abaixo." />
                </h2>
              </div>
              <p className="text-xs text-gray-400 mb-4 ml-10">
                Maiores variações vs. média das faturas anteriores
              </p>
              <GraficoOcultavel>
              <LazyRender alturaPlaceholder={280}>
                <GraficoVariacaoCategorias
                  mesAtual={mesAtual}
                  dataFechamentoFatura={dataFechamentoNubank}
                  ativo={aba === 'graficos'}
                />
              </LazyRender>
              </GraficoOcultavel>
            </div>

            <div className="bg-white rounded-3xl shadow-soft p-4 lg:col-span-2">
              <div className="flex items-center gap-2 mb-1">
                <div className="w-8 h-8 rounded-full bg-teal-50 flex items-center justify-center">
                  <Layers className="w-4 h-4 text-teal-700" />
                </div>
                <h2 className="text-base font-semibold text-gray-800 flex items-center gap-1.5">
                  Composição da Fatura
                  <InfoPopover texto="Quanto de cada fatura do NuBank veio de parcelas contratadas em meses anteriores, de assinaturas recorrentes e de compras novas do mês — ou seja, o quanto já estava comprometido antes do mês começar. A identificação de assinaturas usa o valor vigente hoje, então meses antigos com preço diferente podem cair em 'compras novas'." />
                </h2>
              </div>
              <p className="text-xs text-gray-400 mb-4 ml-10">
                Últimas 6 faturas do NuBank · Parcelas, assinaturas e compras novas
              </p>
              <GraficoOcultavel>
              <LazyRender alturaPlaceholder={280}>
                <GraficoComposicaoFatura mesAtual={mesAtual} ativo={aba === 'graficos'} />
              </LazyRender>
              </GraficoOcultavel>
            </div>

            <div className="bg-white rounded-3xl shadow-soft p-4">
              <div className="flex items-center gap-2 mb-1">
                <div className="w-8 h-8 rounded-full bg-indigo-50 flex items-center justify-center">
                  <BarChart3 className="w-4 h-4 text-indigo-600" />
                </div>
                <h2 className="text-base font-semibold text-gray-800 flex items-center gap-1.5">
                  Projeção de Parcelamentos
                  <InfoPopover texto="Total de parcelas já contratadas que vencem nos próximos meses, separado por pessoa e despesas extras. O gráfico vai até o último mês com parcela em aberto. Toque duas vezes em um ponto do gráfico para ver os detalhes do mês." />
                </h2>
              </div>
              <p className="text-xs text-gray-400 mb-4 ml-10">Parcelas em aberto · Toque duas vezes no mês para ver detalhes</p>
              <GraficoOcultavel>
              <LazyRender alturaPlaceholder={280}>
                <GraficoProjecao
                  mesInicio={mesAtual}
                  onPontoClicado={(serie, mes, valor, itens) => {
                    setDetalhesPonto({ serie, mes, valor, itens })
                    setDrawerAberto(true)
                  }}
                  ativo={aba === 'graficos'}
                />
              </LazyRender>
              </GraficoOcultavel>
            </div>

            <div className="bg-white rounded-3xl shadow-soft p-4">
              <div className="flex items-center gap-2 mb-1">
                <div className="w-8 h-8 rounded-full bg-violet-50 flex items-center justify-center">
                  <PiggyBank className="w-4 h-4 text-violet-600" />
                </div>
                <h2 className="text-base font-semibold text-gray-800 flex items-center gap-1.5">
                  Alocação dos Aportes
                  <InfoPopover texto="Como os aportes do mês se dividem entre os investimentos configurados. Sem nenhum aporte registrado, o gráfico mostra a alocação-alvo — o percentual do saldo reservado para cada investimento." />
                </h2>
              </div>
              <p className="text-xs text-gray-400 mb-4 ml-10">Divisão dos aportes do mês</p>
              <GraficoOcultavel>
              <LazyRender alturaPlaceholder={224}>
                <GraficoAlocacaoInvestimentos mesAtual={mesAtual} ativo={aba === 'graficos'} />
              </LazyRender>
              </GraficoOcultavel>
            </div>

            <div className="bg-white rounded-3xl shadow-soft p-4 lg:col-span-2">
              <div className="flex items-center gap-2 mb-1">
                <div className="w-8 h-8 rounded-full bg-emerald-50 flex items-center justify-center">
                  <LineChart className="w-4 h-4 text-emerald-600" />
                </div>
                <h2 className="text-base font-semibold text-gray-800 flex items-center gap-1.5">
                  Evolução Financeira
                  <InfoPopover texto="Receitas e despesas mês a mês nos últimos 6 meses, com base no planejamento: meses passados usam o valor real dos itens pagos, o mês corrente e os seguintes usam o previsto (trecho tracejado). O tooltip mostra o saldo do mês e a variação da despesa contra o mês anterior." />
                </h2>
              </div>
              <p className="text-xs text-gray-400 mb-4 ml-10">Últimos 6 meses · Passe o cursor para detalhes</p>
              <GraficoOcultavel>
              <LazyRender alturaPlaceholder={280}>
                <GraficoEvolucaoMensal mesAtual={mesAtual} ativo={aba === 'graficos'} />
              </LazyRender>
              </GraficoOcultavel>
            </div>

            <div className="bg-white rounded-3xl shadow-soft p-4 lg:col-span-2">
              <div className="flex items-center gap-2 mb-1">
                <div className="w-8 h-8 rounded-full bg-violet-50 flex items-center justify-center">
                  <PiggyBank className="w-4 h-4 text-violet-600" />
                </div>
                <h2 className="text-base font-semibold text-gray-800 flex items-center gap-1.5">
                  Evolução de Investimentos
                  <InfoPopover texto="Evolução dos aportes mês a mês nos últimos 6 meses. A linha sólida mostra o valor efetivamente investido; a linha tracejada indica a meta calculada (percentual do saldo). Meses futuros exibem apenas a projeção da meta." />
                </h2>
              </div>
              <p className="text-xs text-gray-400 mb-4 ml-10">Últimos 6 meses · Realizado vs. Meta</p>
              <GraficoOcultavel>
              <LazyRender alturaPlaceholder={280}>
                <GraficoEvolucaoInvestimentos mesAtual={mesAtual} ativo={aba === 'graficos'} />
              </LazyRender>
              </GraficoOcultavel>
            </div>

            <div className="bg-white rounded-3xl shadow-soft p-4 lg:col-span-2">
              <div className="flex items-center gap-2 mb-1">
                <div className="w-8 h-8 rounded-full bg-emerald-50 flex items-center justify-center">
                  <BarChart3 className="w-4 h-4 text-emerald-600" />
                </div>
                <h2 className="text-base font-semibold text-gray-800 flex items-center gap-1.5">
                  Visão Anual {mesAtual.getFullYear()}
                  <InfoPopover texto="Receitas, despesas e saldo de cada mês do ano selecionado, a partir do planejamento. Meses já pagos usam o valor real; os demais usam o previsto. Meses futuros ainda sem lançamento ficam em branco." />
                </h2>
              </div>
              <p className="text-xs text-gray-400 mb-4 ml-10">Receitas, despesas e saldo mês a mês</p>
              <GraficoOcultavel>
              <LazyRender alturaPlaceholder={280}>
                <GraficoAnual ano={mesAtual.getFullYear()} />
              </LazyRender>
              </GraficoOcultavel>
            </div>

            <div className="bg-white rounded-3xl shadow-soft p-4 lg:col-span-2">
              <div className="flex items-center gap-2 mb-1">
                <div className="w-8 h-8 rounded-full bg-indigo-50 flex items-center justify-center">
                  <CalendarRange className="w-4 h-4 text-indigo-600" />
                </div>
                <h2 className="text-base font-semibold text-gray-800 flex items-center gap-1.5">
                  {mesAtual.getFullYear()} vs. {mesAtual.getFullYear() - 1}
                  <InfoPopover texto="Despesas mês a mês do ano selecionado contra o ano anterior, a partir do planejamento. O total comparado considera só os meses já decorridos nos dois anos — comparar um ano em andamento com um ano fechado exageraria a diferença." />
                </h2>
              </div>
              <p className="text-xs text-gray-400 mb-4 ml-10">Despesas do ano contra o ano anterior</p>
              <GraficoOcultavel>
              <LazyRender alturaPlaceholder={280}>
                <GraficoComparativoAnual ano={mesAtual.getFullYear()} ativo={aba === 'graficos'} />
              </LazyRender>
              </GraficoOcultavel>
            </div>

          </div>
        )}{/* /graficos */}

      </div>
      </div>{/* /folha */}

      <DrawerDetalhes
        aberto={drawerAberto}
        onClose={() => setDrawerAberto(false)}
        dados={detalhesPonto}
        cartaoLabels={{ nubank: 'NuBank', cartao1: fatura.cartao1Nome, cartao2: fatura.cartao2Nome }}
      />

      <ComposicaoFaturaModal
        aberto={composicaoAberta}
        onClose={() => setComposicaoAberta(false)}
        dados={composicaoDados}
        onVerCompras={verComprasDoTipo}
      />
    </div>
    </ValoresOcultosProvider>
  )
}
