'use client'

import { useEffect, useMemo, useState, useCallback, useRef } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import ModalPortal from '@/components/ModalPortal'
import { supabase } from '@/lib/supabaseClient'
import { useGlobalSync } from '@/lib/useGlobalSync'
import { SwipeableItem } from '@/components/SwipeableItem'
import { Trash2, X, ShoppingBag, Lock, WifiOff, SlidersHorizontal, Calendar, Search, CreditCard } from 'lucide-react'
import MonthSelector from '@/components/MonthSelector'
import EmptyState from '@/components/EmptyState'
import ImportacaoRapida from '@/components/ImportacaoRapida'
import { addMonths, subMonths, format, startOfMonth, endOfMonth, isToday, isYesterday, parseISO } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import { log } from '@/lib/logger'
import { mascaraMoeda, formatarMoedaInput, parseMoeda, formatBRL } from '@/lib/format'
import { useMes } from '@/components/MesProvider'
import { CATEGORIAS_PADRAO, parseCategoriasConfig } from '@/lib/categorias'
import FilterSelect from '@/components/FilterSelect'
import { calcularProjetoFatura } from '@/lib/fatura'
import { classificarTipoGasto, somarValorFatura, type TipoGasto, type AssinaturaAtiva } from '@/lib/composicaoFatura'
import { ativaEfetivaNoMes, type HistoricoStatusEntry } from '@/lib/assinaturaStatus'
import { AUTH_DISABLED } from '@/lib/authConfig'
import { atualizarAprendizado, categoriaFoiEscolhida, origemAposEdicao } from '@/lib/ragClassificacao'
import { ehMesmaCompra, descricaoSemParcela } from '@/lib/categorizacao/normalizacao'
import PageHeader from '@/components/PageHeader'

type Compra = {
  id: string
  hash_linha: string
  data_compra: string | null
  data: string | null
  descricao: string
  descricao_personalizada?: string | null
  valor: number
  responsavel: string
  parcela_atual: number | null
  total_parcelas: number | null
  categoria: string | null
  categoria_origem?: string | null
  cartao?: string
  created_at?: string
  status?: string | null
  is_estorno?: boolean | null
  conciliacao_ref?: string | null
}

type FormEditar = {
  descricao: string
  descricao_personalizada: string
  valor: string
  responsavel: string
  categoria: string
  data_compra: string
}

/** Nome exibido: a descrição personalizada, se houver, senão a original da fatura. */
function nomeExibido(c: Compra): string {
  return c.descricao_personalizada?.trim() || c.descricao
}

function correspondeDescricao(c: Compra, termo: string): boolean {
  const t = termo.toLowerCase()
  return c.descricao.toLowerCase().includes(t) ||
    !!c.descricao_personalizada?.toLowerCase().includes(t)
}

function dataEfetiva(c: Compra): string {
  return ((c.data_compra || c.data || '')).toString().substring(0, 10)
}

function formatarCabecalhoData(dateKey: string): string {
  if (!dateKey || dateKey.length < 10) return dateKey
  try {
    const d = parseISO(dateKey)
    if (isToday(d)) return 'Hoje'
    if (isYesterday(d)) return 'Ontem'
    return format(d, "EEEE',' dd 'de' MMMM", { locale: ptBR })
  } catch {
    return dateKey
  }
}

// Postgres/PostgREST às vezes devolve timestamp sem offset de fuso; sem 'Z'/±hh:mm,
// o JS interpretaria a string como horário local (errado), então assumimos UTC.
function parseTimestamp(ts: string): Date {
  const temFuso = /Z$|[+-]\d{2}:?\d{2}$/.test(ts)
  return new Date(temFuso ? ts : `${ts}Z`)
}

function formatarHoraInclusao(c: Compra, dateKey: string): string {
  if (!c.created_at) return ''
  try {
    const criadoEm = parseTimestamp(c.created_at)
    if (!isToday(parseISO(dateKey))) return format(criadoEm, 'HH:mm')

    const diffMin = Math.max(0, Math.floor((Date.now() - criadoEm.getTime()) / 60000))
    if (diffMin < 1) return 'agora'
    if (diffMin < 60) return `há ${diffMin} min`
    const diffHoras = Math.floor(diffMin / 60)
    return `há ${diffHoras} ${diffHoras === 1 ? 'hora' : 'horas'}`
  } catch {
    return ''
  }
}

function dataParaInput(dataStr: string | null): string {
  if (!dataStr) return format(new Date(), 'yyyy-MM-dd')
  return dataStr.toString().substring(0, 10)
}

const CARTAO_LABEL: Record<string, string> = {
  nubank: 'NuBank',
  cartao1: 'Cartão 1',
  cartao2: 'Cartão 2',
}

function getCartaoColors(val: string, labels: Record<string, string>) {
  const label = (labels[val] || val).toLowerCase()
  if (label.includes('picpay'))  return { avatar: 'bg-green-50 text-green-700',   chip: 'bg-green-500 text-white' }
  if (label.includes('conjunto')) return { avatar: 'bg-pink-50 text-pink-700',     chip: 'bg-pink-400 text-white' }
  if (label.includes('jeniffer') || label.includes('jennifer'))
                                  return { avatar: 'bg-violet-50 text-violet-700', chip: 'bg-violet-500 text-white' }
  if (label.includes('nubank') || val === 'nubank')
                                  return { avatar: 'bg-blue-50 text-blue-700',     chip: 'bg-blue-500 text-white' }
  return { avatar: 'bg-gray-100 text-gray-600', chip: 'bg-gray-600 text-white' }
}

// Círculo à esquerda de cada compra (inicial do nome), tingido pela cor do cartão.
function getCartaoAvatarClass(cartao: string | undefined, labels: Record<string, string>): string {
  if (!cartao) return 'bg-gray-100 text-gray-600'
  return getCartaoColors(cartao, labels).avatar
}


const CARTOES_VALIDOS = ['nubank', 'cartao1', 'cartao2'] as const
type CartaoValido = typeof CARTOES_VALIDOS[number]

const RESPONSAVEIS_VALIDOS = ['Matheus', 'Jeniffer', 'Conjunto'] as const
const TIPOS_GASTO_VALIDOS = ['existente', 'novo', 'assinatura'] as const

const TIPO_GASTO_LABEL: Record<TipoGasto, string> = {
  existente: 'Parcelas antigas',
  novo: 'Novas compras',
  assinatura: 'Assinaturas',
}

// Janela máxima para considerar uma compra "nova" — evita marcar todo o histórico
// como novo para um usuário que não acessa a tela há muito tempo.
const JANELA_COMPRA_NOVA_MS = 24 * 60 * 60 * 1000

export default function ComprasPage() {
  const router = useRouter()
  const { mesAtual: mesGlobal, setMesAtual } = useMes()
  const mesAtual = addMonths(mesGlobal, 1)

  // Parâmetros de deep link vindos da notificação de importação
  const searchParams = useSearchParams()
  const importCartao = searchParams.get('cartao')
  const importMes = searchParams.get('mes')   // YYYY-MM
  const importTs = searchParams.get('ts')     // Date.now() do momento da importação
  // ids de transações excedentes (notificação de divergência de fatura) a destacar
  const highlightParam = searchParams.get('highlight')
  const highlightIds = useMemo(
    () => (highlightParam ? highlightParam.split(',').filter(Boolean) : []),
    [highlightParam]
  )
  // id da compra que provavelmente é a mesma transação lançada em duplicidade
  // (notificação de divergência de fatura) — marcada com um selo diferente da
  // excedente para o usuário comparar as duas e decidir se é o caso de excluir uma.
  const duplicataId = searchParams.get('duplicata')
  // Deep link vindo do modal de composição da fatura (Dashboard): responsável + tipo
  // de gasto (parcela antiga/nova/assinatura) do card em que o usuário deu duplo clique.
  const importResponsavel = searchParams.get('responsavel')
  const importTipoGasto = searchParams.get('tipo')

  const [compras, setCompras] = useState<Compra[]>([])
  const [filtroResponsavel, setFiltroResponsavel] = useState('')
  const [filtroCartao, setFiltroCartao] = useState<'' | 'nubank' | 'cartao1' | 'cartao2'>('')
  const [filtroDescricaoInput, setFiltroDescricaoInput] = useState('')
  const [filtroDescricao, setFiltroDescricao] = useState('')
  const filtroDescricaoTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [filtroValorMin, setFiltroValorMin] = useState('')
  const [filtroData, setFiltroData] = useState('')
  const [filtroCategoria, setFiltroCategoria] = useState('')
  const [filtroParcelamento, setFiltroParcelamento] = useState<'' | 'avista' | 'parcelado'>('')
  const [filtroTipoGasto, setFiltroTipoGasto] = useState<'' | TipoGasto>('')
  const [categorias, setCategorias] = useState<string[]>(CATEGORIAS_PADRAO)
  const [assinaturasNubank, setAssinaturasNubank] = useState<(AssinaturaAtiva & { id: string; ativa: boolean })[]>([])
  const [assinaturasStatusHistorico, setAssinaturasStatusHistorico] = useState<HistoricoStatusEntry[]>([])

  const [modalEditar, setModalEditar] = useState<Compra | null>(null)
  const [modalExcluir, setModalExcluir] = useState<Compra | null>(null)
  const [formEditar, setFormEditar] = useState<FormEditar>({
    descricao: '', descricao_personalizada: '', valor: '', responsavel: 'Matheus', categoria: '', data_compra: '',
  })
  const [salvando, setSalvando] = useState(false)
  const [filtrosExpandidos, setFiltrosExpandidos] = useState(false)
  const [toast, setToast] = useState<{ msg: string; tipo: 'ok' | 'erro' } | null>(null)
  const [faturaFechada, setFaturaFechada] = useState(false)
  const [diaVencimento, setDiaVencimento] = useState(10)
  const [ajusteFechamento, setAjusteFechamento] = useState(0)
  const [cartaoLabels, setCartaoLabels] = useState(CARTAO_LABEL)

  // Tag "Nova" individualizada por usuário. `ultimaVisualizacaoAnterior` é a última
  // vez que O USUÁRIO ATUAL visitou esta tela (undefined = ainda carregando, null =
  // nunca visitou). `tagsNovasVisiveis` controla o fade automático: a tag some depois
  // de um tempo em tela mesmo sem o usuário sair da página.
  const [ultimaVisualizacaoAnterior, setUltimaVisualizacaoAnterior] = useState<Date | null | undefined>(undefined)
  const [tagsNovasVisiveis, setTagsNovasVisiveis] = useState(true)

  // Ref para garantir que o contexto de deep link só é aplicado uma vez na montagem
  const importContextApplied = useRef(false)
  // Ref para o primeiro item importado (usado no auto-scroll)
  const firstImportedRef = useRef<HTMLDivElement | null>(null)
  const hasScrolled = useRef(false)
  const hasScrolledHighlight = useRef(false)
  const [highlightTimedOut, setHighlightTimedOut] = useState(false)

  const mesAtualKey = format(startOfMonth(mesAtual), 'yyyy-MM')
  const mesRefStr = format(startOfMonth(mesAtual), 'yyyy-MM-dd')

  // Fetcher estável para o useDataSync
  const fetcherCompras = useCallback(async () => {
    const { data } = await supabase
      .from('transacoes_nubank')
      .select('*')
      .eq('projeto_fatura', mesRefStr)
      .order('data', { ascending: false })
    return data || []
  }, [mesRefStr])

  // Sincronização automática: Realtime + polling 45s + cache localStorage
  const { isOnline, status, refetch } = useGlobalSync({
    cacheKey: `compras:${mesRefStr}`,
    tables: ['transacoes_nubank'],
    fetcher: fetcherCompras,
    onData: (data: unknown) => { setCompras(data as Compra[]) },
    pollInterval: 45_000,
  })
  const loading = status === 'loading'

  const isFirstRender = useRef(true)

  // Navega ao mês correto vindo do deep link da notificação de importação.
  // Não aplica filtro automático de cartão/dia: a tela apresenta as compras novas
  // via tag "Nova" (individualizada por usuário — ver isCompraNova), sem restringir
  // a lista visível. O filtro de cartão só é aplicado no fluxo de destaque de
  // divergência de fatura (highlightParam), que precisa restringir a busca à
  // transação-alvo. Executado apenas uma vez na montagem para não sobrescrever
  // escolhas do usuário.
  useEffect(() => {
    if (importContextApplied.current) return
    if (!importCartao && !importMes && !highlightParam && !importResponsavel && !importTipoGasto) return
    importContextApplied.current = true

    if (importCartao && (CARTOES_VALIDOS as readonly string[]).includes(importCartao)) {
      setFiltroCartao(importCartao as CartaoValido)
    }
    // Deep link de destaque (fatura_divergencia): reseta filtros "não relacionados"
    // que podem ter ficado ativos de uma navegação anterior na mesma sessão e
    // esconderiam silenciosamente a transação alvo.
    if (highlightParam) {
      setFiltroResponsavel('')
      setFiltroDescricaoInput('')
      setFiltroDescricao('')
      setFiltroValorMin('')
      setFiltroCategoria('')
      setFiltroParcelamento('')
      setFiltroData('')
    }
    // Deep link vindo do modal de composição da fatura (Dashboard).
    if (importResponsavel && (RESPONSAVEIS_VALIDOS as readonly string[]).includes(importResponsavel)) {
      setFiltroResponsavel(importResponsavel)
    }
    if (importTipoGasto && (TIPOS_GASTO_VALIDOS as readonly string[]).includes(importTipoGasto)) {
      setFiltroTipoGasto(importTipoGasto as TipoGasto)
      setFiltrosExpandidos(true)
    }
    if (importMes) {
      // mesGlobal = mesAtual - 1; mesAtual é o mês exibido na tela
      const targetMesAtual = startOfMonth(parseISO(importMes + '-01'))
      const targetMesGlobal = subMonths(targetMesAtual, 1)
      setMesAtual(targetMesGlobal)
    }
  }, [importCartao, importMes, highlightParam, importResponsavel, importTipoGasto, setMesAtual])

  // Registra a visita do usuário atual à tela de Compras: lê a visualização anterior
  // (para saber o que era "novo" para ELE) e já grava o novo timestamp, garantindo
  // que a tag "Nova" não reapareça em acessos futuros — comportamento individualizado
  // por usuário (cada usuário tem sua própria linha em compras_ultima_visualizacao).
  useEffect(() => {
    let cancelado = false
    async function marcarVisualizacao() {
      let email = 'demo@demo.com'
      if (!AUTH_DISABLED) {
        const { data: { session } } = await supabase.auth.getSession()
        if (!session?.user?.email) return
        email = session.user.email
      }
      const { data } = await supabase
        .from('compras_ultima_visualizacao')
        .select('visto_em')
        .eq('usuario', email)
        .maybeSingle()
      if (cancelado) return
      setUltimaVisualizacaoAnterior(data?.visto_em ? parseTimestamp(data.visto_em) : null)
      await supabase
        .from('compras_ultima_visualizacao')
        .upsert({ usuario: email, visto_em: new Date().toISOString() }, { onConflict: 'usuario' })
    }
    marcarVisualizacao()
    return () => { cancelado = true }
  }, [])

  // Fade automático: mesmo sem sair da tela, a tag "Nova" some depois de um tempo.
  useEffect(() => {
    if (ultimaVisualizacaoAnterior === undefined) return
    const timer = setTimeout(() => setTagsNovasVisiveis(false), 8_000)
    return () => clearTimeout(timer)
  }, [ultimaVisualizacaoAnterior])

  // Compra "nova" para o usuário atual: criada depois da última visita DELE a esta
  // tela (individualizado por usuário) e dentro da janela de segurança. Deixa de
  // valer quando tagsNovasVisiveis vira false (fade por tempo em tela).
  const isCompraNova = useCallback((c: Compra): boolean => {
    if (!tagsNovasVisiveis || !c.created_at || ultimaVisualizacaoAnterior === undefined) return false
    const createdAt = parseTimestamp(c.created_at).getTime()
    const limite = ultimaVisualizacaoAnterior ? ultimaVisualizacaoAnterior.getTime() : 0
    return createdAt > limite && createdAt > Date.now() - JANELA_COMPRA_NOVA_MS
  }, [tagsNovasVisiveis, ultimaVisualizacaoAnterior])

  function showToast(msg: string, tipo: 'ok' | 'erro' = 'ok') {
    setToast({ msg, tipo })
    setTimeout(() => setToast(null), 3000)
  }

  async function carregarCategorias() {
    const res = await fetch('/api/configuracoes')
    const data = await res.json()
    const configs: Array<{ chave: string; valor: string }> = data.configuracoes ?? []
    const categoriasConfig = configs.find(c => c.chave === 'categorias_compras')
    setCategorias(parseCategoriasConfig(categoriasConfig?.valor))
    setDiaVencimento(parseInt(configs.find(c => c.chave === 'dia_vencimento')?.valor || '10'))
    setAjusteFechamento(parseInt(configs.find(c => c.chave === 'ajuste_fechamento')?.valor || '0'))
  }

  // Traz também as inativas: o que vale é o status no mês exibido (histórico), não o
  // de hoje — uma assinatura pausada "até novembro" volta a contar na fatura de novembro.
  async function carregarAssinaturasAtivas() {
    const [{ data }, { data: historicoStatus }] = await Promise.all([
      supabase
        .from('assinaturas')
        .select('id, nome, responsavel, valor, moeda, ativa')
        .eq('cartao', 'nubank'),
      supabase
        .from('assinaturas_status_historico')
        .select('assinatura_id, ativa, vigente_desde, criado_em'),
    ])
    setAssinaturasNubank(data || [])
    setAssinaturasStatusHistorico(historicoStatus || [])
  }

  // Mesmo cutoff da tela de Assinaturas: fim do mês selecionado (a fatura é a do mês seguinte).
  const assinaturasAtivas = useMemo<AssinaturaAtiva[]>(() => {
    const cutoff = format(endOfMonth(mesGlobal), 'yyyy-MM-dd')
    return assinaturasNubank
      .filter(a => ativaEfetivaNoMes(a.id, a.ativa, cutoff, assinaturasStatusHistorico))
      .map(({ nome, responsavel, valor, moeda }) => ({ nome, responsavel, valor, moeda }))
  }, [assinaturasNubank, assinaturasStatusHistorico, mesGlobal])

  async function carregarLabelsCartao() {
    const mesRef = format(startOfMonth(mesGlobal), 'yyyy-MM-dd')
    const { data } = await supabase
      .from('planejamento')
      .select('item')
      .eq('mes_referencia', mesRef)

    const c1 = (data || []).find(p => typeof p.item === 'string' && p.item.startsWith('[CARTAO1]'))?.item?.replace('[CARTAO1]', '').trim()
    const c2 = (data || []).find(p => typeof p.item === 'string' && p.item.startsWith('[CARTAO2]'))?.item?.replace('[CARTAO2]', '').trim()
    setCartaoLabels({
      nubank: 'NuBank',
      cartao1: c1 || 'Cartão 1',
      cartao2: c2 || 'Cartão 2',
    })
  }

  async function verificarFaturaFechada() {
    const mesRef = format(startOfMonth(mesGlobal), 'yyyy-MM-dd')
    const { data } = await supabase
      .from('planejamento')
      .select('pago')
      .eq('mes_referencia', mesRef)
      .ilike('item', 'NuBank%')
    setFaturaFechada((data || []).some(p => p.pago))
  }

  function abrirEditar(c: Compra) {
    setFormEditar({
      descricao: c.descricao,
      descricao_personalizada: c.descricao_personalizada || '',
      valor: formatarMoedaInput(c.valor),
      responsavel: c.responsavel,
      categoria: c.categoria || '',
      data_compra: dataParaInput(c.data_compra || c.data),
    })
    setModalEditar(c)
  }

  async function salvarEdicao() {
    if (!modalEditar) return
    const valor = parseMoeda(formEditar.valor)
    if (!formEditar.descricao.trim() || isNaN(valor) || valor <= 0) return

    setSalvando(true)
    const escolheuCategoria = categoriaFoiEscolhida(modalEditar.categoria, formEditar.categoria)
    const novoProjetoFatura = calcularProjetoFatura(
      new Date(formEditar.data_compra + 'T12:00:00'),
      diaVencimento,
      ajusteFechamento
    )
    const { error } = await supabase
      .from('transacoes_nubank')
      .update({
        descricao: formEditar.descricao.trim(),
        descricao_personalizada: formEditar.descricao_personalizada.trim() || null,
        valor,
        responsavel: formEditar.responsavel,
        categoria: formEditar.categoria || null,
        // Salvar outro campo não transforma a categoria automática em "escolha manual".
        categoria_origem: origemAposEdicao(modalEditar.categoria, modalEditar.categoria_origem, formEditar.categoria),
        ...(escolheuCategoria ? { categoria_confianca: 1, classificacao_status: 'validado' } : {}),
        ...(!formEditar.categoria ? { categoria_confianca: null } : {}),
        data: formEditar.data_compra,
        projeto_fatura: novoProjetoFatura,
      })
      .eq('hash_linha', modalEditar.hash_linha)

    setSalvando(false)
    if (error) { console.error('[salvarEdicao]', error); showToast(error.message || 'Erro ao salvar', 'erro'); return }

    // Só uma categoria ESCOLHIDA agora vira memória — e vale para as outras
    // parcelas da mesma compra que ainda estão com categoria automática.
    if (escolheuCategoria) {
      atualizarAprendizado(supabase, formEditar.descricao.trim(), formEditar.categoria).catch(err =>
        console.error('[salvarEdicao] falha ao memorizar categoria', err)
      )
      aplicarNasOutrasParcelas(modalEditar, formEditar.categoria, formEditar.responsavel, valor).catch(err =>
        console.error('[salvarEdicao] falha ao atualizar as outras parcelas', err)
      )
    }

    log('editar', 'transacoes_nubank',
      `Editado: ${formEditar.descricao_personalizada.trim() || formEditar.descricao.trim()} — ${formatBRL(valor)} (${formEditar.responsavel})`,
      valor,
      modalEditar.valor
    )
    showToast('Compra atualizada!')
    setModalEditar(null)
    refetch()
  }

  async function aplicarNasOutrasParcelas(compra: Compra, categoria: string, responsavel: string, valor: number) {
    if ((compra.total_parcelas ?? 0) <= 1) return
    const base = descricaoSemParcela(compra.descricao).replace(/[%_\\]/g, m => `\\${m}`)
    const { data: candidatas } = await supabase
      .from('transacoes_nubank')
      .select('hash_linha, descricao, total_parcelas, responsavel, valor, categoria_origem')
      .eq('total_parcelas', compra.total_parcelas)
      .eq('responsavel', responsavel)
      .ilike('descricao', `${base}%`)
    const referencia = { descricao: compra.descricao, total_parcelas: compra.total_parcelas, responsavel, valor }
    const irmas = (candidatas ?? [])
      .filter(c => c.hash_linha !== compra.hash_linha && c.categoria_origem !== 'MANUAL' && ehMesmaCompra(referencia, c))
      .map(c => c.hash_linha)
    if (irmas.length === 0) return
    await supabase
      .from('transacoes_nubank')
      .update({ categoria, categoria_origem: 'PARCELA', categoria_confianca: 0.97, classificacao_status: 'automatico' })
      .in('hash_linha', irmas)
    refetch()
  }

  async function confirmarExclusao() {
    if (!modalExcluir) return
    setSalvando(true)
    const { error } = await supabase
      .from('transacoes_nubank')
      .delete()
      .eq('hash_linha', modalExcluir.hash_linha)

    setSalvando(false)
    if (error) { showToast('Erro ao excluir', 'erro'); return }

    log('excluir', 'transacoes_nubank',
      `Excluído: ${modalExcluir.descricao} — ${formatBRL(modalExcluir.valor)} (${modalExcluir.responsavel})`,
      modalExcluir.valor
    )
    showToast('Compra excluída')
    setModalExcluir(null)
    refetch()
  }

  const filtrosAtivos = !!filtroResponsavel || !!filtroCartao || !!filtroDescricao || !!filtroValorMin || !!filtroData || !!filtroCategoria || !!filtroParcelamento || !!filtroTipoGasto

  // Mesma classificação usada nas barras da fatura do Dashboard (parcela antiga,
  // nova ou assinatura), para que o filtro "Tipo de gasto" mostre exatamente os
  // lançamentos que compõem cada card do modal de composição.
  const tipoGastoDe = useCallback((c: Compra): TipoGasto =>
    classificarTipoGasto(c.descricao, c.parcela_atual, c.total_parcelas, c.responsavel, assinaturasAtivas, c.valor),
  [assinaturasAtivas])

  function handleFiltroDescricaoChange(value: string) {
    setFiltroDescricaoInput(value)
    if (filtroDescricaoTimer.current) clearTimeout(filtroDescricaoTimer.current)
    filtroDescricaoTimer.current = setTimeout(() => setFiltroDescricao(value), 300)
  }

  function limparFiltros() {
    setFiltroResponsavel('')
    setFiltroCartao('')
    setFiltroDescricaoInput('')
    setFiltroDescricao('')
    setFiltroValorMin('')
    setFiltroData('')
    setFiltroCategoria('')
    setFiltroParcelamento('')
    setFiltroTipoGasto('')
  }

  const comprasFiltradas = useMemo(() => {
    return compras.filter((c) => {
      const dataStr = dataEfetiva(c)
      return (
        (!filtroResponsavel || c.responsavel === filtroResponsavel) &&
        (!filtroCartao || c.cartao === filtroCartao) &&
        (!filtroDescricao || correspondeDescricao(c, filtroDescricao)) &&
        (!filtroValorMin || c.valor >= parseMoeda(filtroValorMin)) &&
        (!filtroData || dataStr === filtroData) &&
        (!filtroCategoria || c.categoria === filtroCategoria) &&
        (!filtroParcelamento ||
          (filtroParcelamento === 'avista' && (c.total_parcelas === null || c.total_parcelas <= 1)) ||
          (filtroParcelamento === 'parcelado' && c.total_parcelas !== null && c.total_parcelas > 1)
        ) &&
        (!filtroTipoGasto || tipoGastoDe(c) === filtroTipoGasto)
      )
    })
  }, [compras, filtroResponsavel, filtroCartao, filtroDescricao, filtroValorMin, filtroData, filtroCategoria, filtroParcelamento, filtroTipoGasto, tipoGastoDe])

  const grupos = useMemo(() => {
    const map = new Map<string, Compra[]>()
    for (const c of comprasFiltradas) {
      const key = dataEfetiva(c) || 'sem-data'
      if (!map.has(key)) map.set(key, [])
      map.get(key)!.push(c)
    }
    for (const items of map.values()) {
      items.sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''))
    }
    return Array.from(map.entries()).sort(([a], [b]) => b.localeCompare(a))
  }, [comprasFiltradas])

  const comprasSemFiltroResponsavel = useMemo(() => {
    return compras.filter((c) => {
      const dataStr = dataEfetiva(c)
      return (
        (!filtroCartao || c.cartao === filtroCartao) &&
        (!filtroDescricao || correspondeDescricao(c, filtroDescricao)) &&
        (!filtroValorMin || c.valor >= parseMoeda(filtroValorMin)) &&
        (!filtroData || dataStr === filtroData) &&
        (!filtroCategoria || c.categoria === filtroCategoria) &&
        (!filtroParcelamento ||
          (filtroParcelamento === 'avista' && (c.total_parcelas === null || c.total_parcelas <= 1)) ||
          (filtroParcelamento === 'parcelado' && c.total_parcelas !== null && c.total_parcelas > 1)
        ) &&
        (!filtroTipoGasto || tipoGastoDe(c) === filtroTipoGasto)
      )
    })
  }, [compras, filtroCartao, filtroDescricao, filtroValorMin, filtroData, filtroCategoria, filtroParcelamento, filtroTipoGasto, tipoGastoDe])

  // Estorno sem par (conciliacao_ref nulo, não achou a compra original) precisa ser
  // subtraído do total, não só excluído — ver somarValorFatura para o motivo.
  const total = useMemo(() => somarValorFatura(comprasSemFiltroResponsavel), [comprasSemFiltroResponsavel])
  const totalMatheus = useMemo(() => somarValorFatura(comprasSemFiltroResponsavel.filter(c => c.responsavel === 'Matheus')), [comprasSemFiltroResponsavel])
  const totalJeniffer = useMemo(() => somarValorFatura(comprasSemFiltroResponsavel.filter(c => c.responsavel === 'Jeniffer')), [comprasSemFiltroResponsavel])
  const totalConjunto = useMemo(() => somarValorFatura(comprasSemFiltroResponsavel.filter(c => c.responsavel === 'Conjunto')), [comprasSemFiltroResponsavel])

  // Hash da primeira compra nova na lista visível (para scroll e ref). Só é usado
  // para o auto-scroll/banner ao chegar via notificação (importTs presente); a tag
  // "Nova" em si (isCompraNova) independe de importTs.
  const firstImportedHash = useMemo(() => {
    if (!importTs) return null
    for (const [, items] of grupos) {
      for (const c of items) {
        if (isCompraNova(c)) return c.hash_linha
      }
    }
    return null
  }, [grupos, importTs, isCompraNova])

  // Auto-scroll até a primeira compra importada após os dados carregarem
  useEffect(() => {
    if (!firstImportedHash || hasScrolled.current || loading) return
    const elem = firstImportedRef.current
    if (!elem) return
    hasScrolled.current = true
    const timer = setTimeout(() => {
      elem.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }, 400)
    return () => clearTimeout(timer)
  }, [firstImportedHash, loading])

  // Entre os ids de destaque (notificação de fatura_divergencia), o primeiro que já
  // está presente entre as transações atualmente renderizadas/filtradas. Recalcula
  // sempre que `grupos` muda (nova página de dados chega, filtro muda), permitindo
  // re-tentativa automática sem depender do status de loading (evita a corrida com
  // cache stale-while-revalidate do useDataSync).
  const highlightTargetId = useMemo(() => {
    if (highlightIds.length === 0) return null
    const idsPresentes = new Set<string>()
    for (const [, items] of grupos) {
      for (const c of items) idsPresentes.add(c.id)
    }
    return highlightIds.find(id => idsPresentes.has(id)) ?? null
  }, [grupos, highlightIds])

  // Prazo para desistir de aguardar a transação de destaque aparecer (filtro
  // residual escondendo a linha, ou o id realmente não está nesta tela/mês).
  useEffect(() => {
    if (highlightIds.length === 0) return
    const timer = setTimeout(() => setHighlightTimedOut(true), 8_000)
    return () => clearTimeout(timer)
  }, [highlightIds])

  // Scroll até a transação excedente apontada pela notificação de divergência de
  // fatura. Data-driven: só finaliza quando `highlightTargetId` confirma que o id
  // está entre os dados/filtro atuais E o elemento já está no DOM (pós-commit),
  // ou quando o prazo de espera (highlightTimedOut) se esgota.
  useEffect(() => {
    if (highlightIds.length === 0 || hasScrolledHighlight.current) return
    const elem = highlightTargetId ? document.getElementById(`compra-${highlightTargetId}`) : null
    if (!elem && !highlightTimedOut) return // ainda não apareceu; espera novo render

    hasScrolledHighlight.current = true

    const scrollTimer = setTimeout(() => {
      if (elem) {
        elem.scrollIntoView({ behavior: 'smooth', block: 'center' })
      } else {
        showToast('Transação não encontrada', 'erro')
      }
    }, 400)

    // Só limpa a URL rápido se desistimos sem achar nada; se achou, espera a
    // animação .animate-fatura-highlight (≈3.4s) terminar antes de remover o
    // parâmetro, para não cortar o destaque visual pela metade.
    const cleanupTimer = setTimeout(() => {
      const params = new URLSearchParams(window.location.search)
      params.delete('highlight')
      const query = params.toString()
      router.replace(query ? `/compras?${query}` : '/compras', { scroll: false })
    }, elem ? 3_800 : 400)

    return () => { clearTimeout(scrollTimer); clearTimeout(cleanupTimer) }
  }, [highlightIds, highlightTargetId, highlightTimedOut]) // eslint-disable-line react-hooks/exhaustive-deps

  // Troca de mês: recarrega dados laterais (compras já cobertas pelo useDataSync)
  useEffect(() => {
    if (isFirstRender.current) { isFirstRender.current = false; return }
    // eslint-disable-next-line react-hooks/set-state-in-effect
    verificarFaturaFechada()
    carregarLabelsCartao()
  }, [mesAtualKey]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { carregarCategorias(); carregarLabelsCartao(); verificarFaturaFechada(); carregarAssinaturasAtivas() }, []) // eslint-disable-line react-hooks/set-state-in-effect

  return (
    <div className="min-h-screen bg-gray-50 page-content page-bottom-safe page-enter">

      {toast && (
        <div className={`fixed top-4 left-1/2 -translate-x-1/2 z-[300] flex items-center gap-2 px-4 py-2.5 rounded-2xl text-sm font-semibold shadow-float transition-all ${
          toast.tipo === 'ok' ? 'bg-gray-900 text-white' : 'bg-red-500 text-white'
        }`}>
          {toast.msg}
        </div>
      )}

      <PageHeader
        title="Compras"
        subtitle={<ImportacaoRapida className="mt-1" onConcluida={refetch} />}
        bell
        sync
        bleed
      >
        <MonthSelector tone="inverse" value={mesGlobal} onChange={setMesAtual} />
      </PageHeader>

      {/* Filtros: acompanha o tema do app (claro/escuro) em vez de ficar sempre escuro */}
      <div className="bg-white rounded-3xl shadow-soft p-3 mb-3 space-y-2.5">
        {/* Tab chips + botão Filtros */}
        <div className="flex items-center gap-2">
          <div className="flex gap-1 flex-1 min-w-0 bg-gray-100 rounded-full p-1">
            {([
              ['', 'Todos'],
              ['nubank', cartaoLabels.nubank],
              ['cartao1', cartaoLabels.cartao1],
              ['cartao2', cartaoLabels.cartao2],
            ] as [string, string][]).map(([val, label]) => (
              <button
                key={val}
                onClick={() => setFiltroCartao(val as '' | 'nubank' | 'cartao1' | 'cartao2')}
                className={`flex-1 min-w-0 py-1.5 text-[11px] font-semibold rounded-full transition-all active:scale-95 truncate ${
                  filtroCartao === val
                    ? 'bg-white text-gray-900 shadow-sm'
                    : 'text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <button
            onClick={() => setFiltrosExpandidos(v => !v)}
            className={`shrink-0 flex items-center gap-1.5 py-2 px-3 rounded-full text-[11px] font-semibold transition-all active:scale-[0.97] ${
              filtrosAtivos
                ? 'bg-primary-50 text-primary-700 dark:bg-primary-500/30 dark:text-primary-300'
                : 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            Filtros
          </button>
        </div>

        {filtrosExpandidos && (
          <div className="space-y-2">
            {/* Busca */}
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
              <input
                type="text"
                className="w-full bg-gray-100 dark:bg-gray-700 border border-transparent rounded-xl pl-9 pr-3 py-2.5 text-sm text-gray-900 dark:text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-primary-400 transition-shadow"
                placeholder="Buscar por descrição..."
                value={filtroDescricaoInput}
                onChange={(e) => handleFiltroDescricaoChange(e.target.value)}
              />
            </div>

            {/* Categoria */}
            <FilterSelect
              value={filtroCategoria}
              onChange={v => setFiltroCategoria(v)}
              options={[
                { value: '', label: 'Categoria (todas)' },
                ...categorias.map(cat => ({ value: cat, label: cat })),
              ]}
            />

            {/* Tipo de gasto — mesma classificação das barras da fatura no Dashboard */}
            <FilterSelect
              value={filtroTipoGasto}
              onChange={v => setFiltroTipoGasto(v as '' | TipoGasto)}
              options={[
                { value: '', label: 'Tipo de gasto (todos)' },
                ...TIPOS_GASTO_VALIDOS.map(t => ({ value: t, label: TIPO_GASTO_LABEL[t] })),
              ]}
            />

            {/* Parcelamento — controle segmentado (3 opções fixas: dropdown seria clique extra à toa) */}
            <div className="flex items-center gap-1 bg-gray-100 dark:bg-gray-900/40 rounded-xl p-1">
              {([
                ['', 'Todos'],
                ['avista', 'À vista'],
                ['parcelado', 'Parcelado'],
              ] as [string, string][]).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setFiltroParcelamento(val as '' | 'avista' | 'parcelado')}
                  className={`flex-1 py-2 text-xs font-semibold rounded-lg transition-all duration-150 active:scale-[0.97] ${
                    filtroParcelamento === val
                      ? 'bg-primary-600 text-white shadow-sm dark:bg-white dark:text-gray-900'
                      : 'text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {/* Valor mínimo + Data */}
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                inputMode="decimal"
                className="bg-gray-100 dark:bg-gray-700 border border-transparent rounded-xl px-3 py-2.5 text-sm text-gray-900 dark:text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-primary-400 transition-shadow"
                placeholder="Valor mínimo"
                value={filtroValorMin}
                onChange={(e) => setFiltroValorMin(mascaraMoeda(e.target.value))}
              />
              <div className="relative">
                <input
                  type="date"
                  aria-label="Filtrar por data"
                  className={`${filtroData ? '' : 'data-vazia'} peer w-full bg-gray-100 dark:bg-gray-700 border border-transparent rounded-xl px-3 py-2.5 text-sm text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-primary-400 transition-shadow appearance-none [color-scheme:light] dark:[color-scheme:dark]`}
                  value={filtroData}
                  onChange={(e) => setFiltroData(e.target.value)}
                />
                {!filtroData && (
                  <div className="absolute inset-0 flex items-center gap-1.5 px-3 pointer-events-none peer-focus:hidden">
                    <Calendar className="w-4 h-4 text-gray-400 shrink-0" />
                    <span className="text-sm text-gray-400">Data</span>
                  </div>
                )}
              </div>
            </div>

            {filtrosAtivos && (
              <button
                onClick={limparFiltros}
                className="w-full text-xs text-red-500 hover:text-red-600 dark:text-red-400 dark:hover:text-red-300 py-1 font-semibold transition-colors"
              >
                Limpar filtros
              </button>
            )}
          </div>
        )}
      </div>

      {/* Resumo / Filtro de responsável — compacto */}
      <div className="flex flex-col gap-1.5 mb-3">
        <button
          onClick={() => setFiltroResponsavel('')}
          className={`rounded-2xl px-2 py-2.5 text-center transition-all duration-200 active:scale-[0.97] ${
            filtroResponsavel === ''
              ? 'bg-primary-50 border-primary-200'
              : 'bg-white shadow-soft'
          }`}
        >
          <p className={`text-[11px] font-medium mb-0.5 ${filtroResponsavel === '' ? 'text-primary-500' : 'text-gray-400'}`}>Total</p>
          <p className={`text-xs font-bold num leading-tight ${filtroResponsavel === '' ? 'text-primary-700' : 'text-gray-700'}`}>{formatBRL(total)}</p>
          <p className={`text-[9px] mt-0.5 ${filtroResponsavel === '' ? 'text-primary-400' : 'text-gray-400'}`}>{comprasSemFiltroResponsavel.length} itens</p>
        </button>
        <div className="grid grid-cols-3 gap-1.5">
          <button
            onClick={() => setFiltroResponsavel(filtroResponsavel === 'Matheus' ? '' : 'Matheus')}
            className={`rounded-2xl px-2 py-2.5 text-center transition-all duration-200 active:scale-[0.97] ${
              filtroResponsavel === 'Matheus'
                ? 'bg-blue-50 border-blue-200'
                : 'bg-white shadow-soft'
            }`}
          >
            <p className={`text-[11px] font-medium mb-0.5 ${filtroResponsavel === 'Matheus' ? 'text-blue-500' : 'text-gray-400'}`}>Matheus</p>
            <p className={`text-xs font-bold num leading-tight ${filtroResponsavel === 'Matheus' ? 'text-blue-700' : 'text-gray-700'}`}>{formatBRL(totalMatheus)}</p>
            <p className={`text-[9px] mt-0.5 ${filtroResponsavel === 'Matheus' ? 'text-blue-400' : 'text-gray-400'}`}>{comprasSemFiltroResponsavel.filter(c => c.responsavel === 'Matheus').length}x</p>
          </button>
          <button
            onClick={() => setFiltroResponsavel(filtroResponsavel === 'Jeniffer' ? '' : 'Jeniffer')}
            className={`rounded-2xl px-2 py-2.5 text-center transition-all duration-200 active:scale-[0.97] ${
              filtroResponsavel === 'Jeniffer'
                ? 'bg-pink-50 border-pink-200'
                : 'bg-white shadow-soft'
            }`}
          >
            <p className={`text-[11px] font-medium mb-0.5 ${filtroResponsavel === 'Jeniffer' ? 'text-pink-500' : 'text-gray-400'}`}>Jeniffer</p>
            <p className={`text-xs font-bold num leading-tight ${filtroResponsavel === 'Jeniffer' ? 'text-pink-600' : 'text-gray-700'}`}>{formatBRL(totalJeniffer)}</p>
            <p className={`text-[9px] mt-0.5 ${filtroResponsavel === 'Jeniffer' ? 'text-pink-400' : 'text-gray-400'}`}>{comprasSemFiltroResponsavel.filter(c => c.responsavel === 'Jeniffer').length}x</p>
          </button>
          <button
            onClick={() => setFiltroResponsavel(filtroResponsavel === 'Conjunto' ? '' : 'Conjunto')}
            className={`rounded-2xl px-2 py-2.5 text-center transition-all duration-200 active:scale-[0.97] ${
              filtroResponsavel === 'Conjunto'
                ? 'bg-purple-50 border-purple-200'
                : 'bg-white shadow-soft'
            }`}
          >
            <p className={`text-[11px] font-medium mb-0.5 ${filtroResponsavel === 'Conjunto' ? 'text-purple-500' : 'text-gray-400'}`}>Conjunto</p>
            <p className={`text-xs font-bold num leading-tight ${filtroResponsavel === 'Conjunto' ? 'text-purple-700' : 'text-gray-700'}`}>{formatBRL(totalConjunto)}</p>
            <p className={`text-[9px] mt-0.5 ${filtroResponsavel === 'Conjunto' ? 'text-purple-400' : 'text-gray-400'}`}>{comprasSemFiltroResponsavel.filter(c => c.responsavel === 'Conjunto').length}x</p>
          </button>
        </div>
      </div>

      {/* Banner de contexto de importação */}
      {importTs && firstImportedHash && (
        <div className="bg-green-50 rounded-2xl p-3 mb-3 flex items-center gap-2">
          <ShoppingBag className="w-4 h-4 text-green-600 shrink-0" />
          <p className="text-sm text-green-700 font-medium flex-1">Compras recém-importadas destacadas abaixo</p>
          <button
            onClick={limparFiltros}
            className="text-xs text-green-600 font-semibold hover:text-green-800 transition-colors shrink-0"
          >
            Limpar
          </button>
        </div>
      )}

      {/* Banner de offline */}
      {!isOnline && (
        <div className="bg-blue-50 rounded-2xl p-3 mb-3 flex items-center gap-2">
          <WifiOff className="w-4 h-4 text-blue-600 shrink-0" />
          <p className="text-sm text-blue-700 font-medium">Você está offline — edição desabilitada</p>
        </div>
      )}

      {/* Banner de fatura fechada */}
      {faturaFechada && (
        <div className="bg-amber-50 rounded-2xl p-3 mb-3 flex items-center gap-2">
          <Lock className="w-4 h-4 text-amber-600 shrink-0" />
          <p className="text-sm text-amber-700 font-medium">Fatura paga — inclusão de novas compras bloqueada</p>
        </div>
      )}

      {/* Lista agrupada por data */}
      {loading ? (
        <div className="space-y-3">
          {[0, 1].map(g => (
            <div key={g} className="bg-white rounded-3xl shadow-soft overflow-hidden skeleton-group">
              {/* Cabeçalho de grupo skeleton */}
              <div className="flex items-center justify-between px-4 py-2.5 bg-gray-50 border-b border-gray-100">
                <div className="h-3 bg-gray-200 rounded-lg w-28" />
                <div className="h-3 bg-gray-100 rounded-lg w-16" />
              </div>
              {/* Linhas skeleton */}
              {[1, 2, 3].map(i => (
                <div key={i} className="px-4 py-3.5 flex items-center gap-3 border-b border-gray-50 last:border-b-0">
                  <div className="flex-1 space-y-2">
                    <div className="h-3.5 bg-gray-100 rounded-xl" style={{ width: `${55 + (i * 13) % 30}%` }} />
                    <div className="h-2.5 bg-gray-50 rounded-xl w-2/5" />
                  </div>
                  <div className="h-4 bg-gray-100 rounded-xl w-16" />
                </div>
              ))}
            </div>
          ))}
        </div>
      ) : grupos.length === 0 ? (
        <div className="bg-white rounded-3xl shadow-soft">
          <EmptyState
            icon={ShoppingBag}
            title="Nenhuma compra encontrada"
            description={filtrosAtivos ? 'Tente remover os filtros aplicados' : 'As compras importadas aparecerão aqui'}
          />
        </div>
      ) : (
        <div className="space-y-3">
          {grupos.map(([dateKey, items], groupIdx) => {
            const subtotal = somarValorFatura(items)
            return (
              <div key={dateKey} className="bg-white rounded-3xl shadow-soft overflow-hidden list-item-enter" style={{ animationDelay: `${Math.min(groupIdx, 3) * 40}ms` }}>
                <div className="flex items-center justify-between px-4 pt-3.5 pb-1">
                  <span className="inline-block text-xs font-semibold text-gray-500 first-letter:uppercase">
                    {formatarCabecalhoData(dateKey)}
                  </span>
                  <span className="text-xs font-semibold text-gray-700 num">
                    {formatBRL(subtotal)}
                  </span>
                </div>

                <div className="divide-y divide-gray-50">
                  {items.map((c) => {
                    // total_parcelas > 1 é o mesmo critério usado no filtro "Parcelado" acima;
                    // sem o > 1, toda compra à vista (1/1) ganharia o selo de parcelamento à toa.
                    const isParcelado = !!c.parcela_atual && !!c.total_parcelas && c.total_parcelas > 1
                    const canInteract = !faturaFechada && isOnline
                    const isEstorno   = c.status === 'ESTORNO'
                    const isEstornado = c.status === 'ESTORNADO'
                    const avatarClass = isEstorno
                      ? 'bg-orange-50 text-orange-600'
                      : isEstornado
                        ? 'bg-gray-100 text-gray-400'
                        : getCartaoAvatarClass(c.cartao, cartaoLabels)
                    const compraNova = isCompraNova(c)
                    const isFirst = c.hash_linha === firstImportedHash
                    const isHighlighted = highlightIds.includes(c.id)
                    const isProvavelDuplicata = !!duplicataId && duplicataId === c.id
                    // A excedente também ganha o selo quando há uma provável duplicata
                    // apontada, para deixar claro que as duas compras (esta + a marcada
                    // ao lado) devem ser comparadas.
                    const mostrarSeloDuplicata = isProvavelDuplicata || (isHighlighted && !!duplicataId)
                    const metaParts = [
                      c.responsavel,
                      c.categoria || null,
                    ].filter(Boolean) as string[]
                    const horaInclusao = formatarHoraInclusao(c, dateKey)
                    return (
                      <SwipeableItem
                        key={c.hash_linha}
                        onDelete={() => setModalExcluir(c)}
                        disabled={!canInteract}
                      >
                        <div
                          id={`compra-${c.id}`}
                          ref={isFirst ? firstImportedRef : undefined}
                          className={`px-4 py-3.5 flex items-center gap-3 transition-colors ${isHighlighted ? ' animate-fatura-highlight' : ''}${isProvavelDuplicata ? ' ring-2 ring-amber-400 ring-offset-1 ring-offset-white dark:ring-offset-gray-900' : ''} ${
                            isEstornado
                              ? 'bg-gray-50/80 dark:bg-gray-800/50 opacity-60'
                              : isEstorno
                                ? 'bg-orange-50/40 dark:bg-orange-900/20'
                                : compraNova
                                  ? 'bg-green-50/60 dark:bg-green-900/10'
                                  : 'bg-white'
                          } ${canInteract ? 'cursor-pointer active:bg-gray-50 dark:active:bg-white/[0.06] hover:bg-gray-50/50 dark:hover:bg-white/[0.06]' : 'cursor-default'}`}
                          onClick={() => { if (canInteract) abrirEditar(c) }}
                          role={canInteract ? 'button' : undefined}
                          aria-label={canInteract ? `Editar ${nomeExibido(c)}` : undefined}
                          tabIndex={canInteract ? 0 : undefined}
                          onKeyDown={canInteract ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); abrirEditar(c) } } : undefined}
                        >
                          <span
                            className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 text-sm font-bold ${avatarClass}`}
                            aria-hidden="true"
                          >
                            {(nomeExibido(c).trim()[0] ?? '•').toUpperCase()}
                          </span>
                          <div className="flex-1 min-w-0">
                            <p className={`text-[15px] font-semibold leading-snug truncate ${isEstornado ? 'line-through text-gray-400' : 'text-gray-900'}`}>
                              {nomeExibido(c)}
                            </p>
                            {(metaParts.length > 0 || isParcelado) && (
                              <div className="flex items-center gap-1.5 mt-0.5 min-w-0">
                                {metaParts.length > 0 && (
                                  <p className="text-xs text-gray-400 dark:text-gray-300 leading-tight truncate">
                                    {metaParts.join(' · ')}
                                  </p>
                                )}
                                {isParcelado && (
                                  <span className="inline-flex items-center gap-1.5 shrink-0 text-[10px] font-bold text-primary-700 bg-primary-50 dark:bg-primary-900/30 dark:text-primary-300 pl-1.5 pr-2 py-[3px] rounded-full">
                                    <span
                                      className="w-2.5 h-2.5 rounded-full shrink-0"
                                      style={{
                                        background: `conic-gradient(#2563eb ${Math.round((c.parcela_atual! / c.total_parcelas!) * 360)}deg, #bfdbfe 0deg)`,
                                      }}
                                      aria-hidden="true"
                                    />
                                    {c.parcela_atual}/{c.total_parcelas}
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                          <div className="text-right shrink-0 flex flex-col items-end gap-1">
                            <p className={`text-[15px] font-bold num ${isEstorno ? 'text-orange-500' : isEstornado ? 'line-through text-gray-400' : 'text-gray-900'}`}>
                              {isEstorno ? `+${formatBRL(c.valor)}` : formatBRL(c.valor)}
                            </p>
                            {horaInclusao && (
                              <span className="text-[10px] font-medium text-gray-500 dark:text-gray-300 leading-none">
                                {horaInclusao}
                              </span>
                            )}
                            {isEstorno && (
                              <span className="text-[9px] font-bold text-orange-700 bg-orange-100 px-1.5 py-0.5 rounded-full leading-none">
                                Estorno
                              </span>
                            )}
                            {isEstornado && (
                              <span className="text-[9px] font-bold text-gray-500 bg-gray-100 px-1.5 py-0.5 rounded-full leading-none">
                                Estornada
                              </span>
                            )}
                            {!isEstorno && !isEstornado && compraNova && (
                              <span className="text-[9px] font-bold text-green-700 bg-green-100 px-1.5 py-0.5 rounded-full leading-none transition-opacity duration-500">
                                Nova
                              </span>
                            )}
                            {mostrarSeloDuplicata && (
                              <span className="text-[9px] font-bold text-amber-700 bg-amber-100 dark:text-amber-300 dark:bg-amber-900/40 px-1.5 py-0.5 rounded-full leading-none">
                                Possível duplicata
                              </span>
                            )}
                          </div>
                        </div>
                      </SwipeableItem>
                    )
                  })}
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* Modal: editar compra */}
      {modalEditar && (
        <ModalPortal>
        <div className="fixed inset-0 bg-black/40 backdrop-blur-sm flex items-end sm:items-center justify-center z-[200] p-4 modal-overlay">
          <div className="bg-white rounded-t-3xl sm:rounded-3xl w-full max-w-sm lg:max-w-lg p-6 shadow-float modal-sheet sm:modal-center">
            <div className="flex items-start justify-between mb-5">
              <div>
                <h3 className="text-lg font-bold">Editar Compra</h3>
                {!!modalEditar.total_parcelas && modalEditar.total_parcelas > 1 && (
                  <span className="inline-flex items-center gap-1.5 mt-1.5 text-[11px] font-bold text-primary-700 bg-primary-50 px-2 py-0.5 rounded-full">
                    <CreditCard className="w-3 h-3" />
                    Parcela {modalEditar.parcela_atual} de {modalEditar.total_parcelas}
                  </span>
                )}
              </div>
              <button onClick={() => setModalEditar(null)} className="p-1.5 rounded-full hover:bg-gray-100 text-gray-400 transition-all hover:rotate-90 duration-200">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <label className="text-xs font-semibold text-gray-500 mb-1.5 block">
                  Descrição personalizada <span className="font-normal text-gray-400">(opcional)</span>
                </label>
                <input
                  type="text"
                  className="w-full border border-gray-200 rounded-2xl p-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400 transition-shadow"
                  placeholder={formEditar.descricao}
                  value={formEditar.descricao_personalizada}
                  onChange={(e) => setFormEditar(f => ({ ...f, descricao_personalizada: e.target.value }))}
                />
                <p className="text-[11px] text-gray-400 mt-1">Exibida na lista no lugar da descrição original.</p>
              </div>
              <div>
                <label className="text-xs font-semibold text-gray-500 mb-1.5 block">Descrição original</label>
                <input
                  type="text"
                  className="w-full border border-gray-200 rounded-2xl p-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400 transition-shadow"
                  value={formEditar.descricao}
                  onChange={(e) => setFormEditar(f => ({ ...f, descricao: e.target.value }))}
                />
                <p className="text-[11px] text-gray-400 mt-1">Usada para identificar a compra na importação — evite alterar.</p>
              </div>
              <div>
                <label className="text-xs font-semibold text-gray-500 mb-1.5 block">Valor (R$)</label>
                <input
                  type="text"
                  inputMode="decimal"
                  className="w-full border border-gray-200 rounded-2xl p-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400 transition-shadow"
                  placeholder="0,00"
                  value={formEditar.valor}
                  onChange={(e) => setFormEditar(f => ({ ...f, valor: mascaraMoeda(e.target.value) }))}
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-gray-500 mb-1.5 block">Responsável</label>
                <div className="flex gap-2">
                  {(['Matheus', 'Jeniffer', 'Conjunto'] as const).map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setFormEditar(f => ({ ...f, responsavel: r }))}
                      className={`flex-1 py-2.5 rounded-full text-sm font-semibold transition-all active:scale-[0.97] border ${
                        formEditar.responsavel === r
                          ? r === 'Matheus'
                            ? 'bg-blue-600 text-white border-blue-600'
                            : r === 'Jeniffer'
                              ? 'bg-pink-500 text-white border-pink-500'
                              : 'bg-primary-600 text-white border-primary-600'
                          : 'bg-white text-gray-500 border-gray-200'
                      }`}
                    >
                      {r}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="text-xs font-semibold text-gray-500 mb-1.5 block">Categoria</label>
                <select
                  className="w-full border border-gray-200 rounded-2xl p-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400 transition-shadow bg-white"
                  value={formEditar.categoria}
                  onChange={(e) => setFormEditar(f => ({ ...f, categoria: e.target.value }))}
                >
                  <option value="">Sem categoria</option>
                  {categorias.map(cat => (
                    <option key={cat} value={cat}>{cat}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-semibold text-gray-500 mb-1.5 block">Data da compra</label>
                <input
                  type="date"
                  className="w-full border border-gray-200 rounded-2xl p-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400 transition-shadow"
                  value={formEditar.data_compra}
                  onChange={(e) => setFormEditar(f => ({ ...f, data_compra: e.target.value }))}
                />
              </div>
            </div>

            <div className="flex gap-3 mt-6">
              <button
                onClick={() => setModalEditar(null)}
                className="flex-1 py-3 rounded-2xl bg-gray-100 font-semibold text-gray-600 hover:bg-gray-200 transition-colors active:scale-[0.97]"
              >
                Cancelar
              </button>
              <button
                onClick={salvarEdicao}
                disabled={salvando}
                className="flex-1 py-3 rounded-full bg-primary-600 text-white font-semibold hover:bg-primary-700 disabled:opacity-50 transition-all active:scale-[0.97]"
              >
                {salvando ? 'Salvando…' : 'Salvar'}
              </button>
            </div>
          </div>
        </div>
        </ModalPortal>
      )}

      {/* Modal: excluir compra */}
      {modalExcluir && (
        <ModalPortal>
        <div className="fixed inset-0 bg-black/40 backdrop-blur-sm flex items-end sm:items-center justify-center z-[200] p-4 modal-overlay">
          <div className="bg-white rounded-t-3xl sm:rounded-3xl w-full max-w-sm lg:max-w-lg p-6 shadow-float modal-sheet sm:modal-center">
            <div className="w-12 h-12 rounded-full bg-red-100 flex items-center justify-center mx-auto mb-4">
              <Trash2 className="w-6 h-6 text-red-500" />
            </div>
            <h3 className="text-lg font-bold text-center mb-1">Excluir compra?</h3>
            <p className="text-sm text-gray-500 text-center mb-1">
              <span className="font-semibold text-gray-800">{nomeExibido(modalExcluir)}</span>
            </p>
            <p className="text-sm text-gray-400 text-center mb-6">
              <span className="num">{formatBRL(modalExcluir.valor)}</span> · {modalExcluir.responsavel}
            </p>
            <div className="flex gap-3">
              <button
                onClick={() => setModalExcluir(null)}
                className="flex-1 py-3 rounded-2xl bg-gray-100 font-semibold text-gray-600 hover:bg-gray-200 transition-colors active:scale-[0.97]"
              >
                Cancelar
              </button>
              <button
                onClick={confirmarExclusao}
                disabled={salvando}
                className="flex-1 py-3 rounded-full bg-red-500 text-white font-semibold hover:bg-red-600 disabled:opacity-50 transition-all active:scale-[0.97]"
              >
                {salvando ? 'Excluindo…' : 'Excluir'}
              </button>
            </div>
          </div>
        </div>
        </ModalPortal>
      )}

    </div>
  )
}
