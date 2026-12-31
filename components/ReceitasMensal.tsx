'use client'

import React, { useEffect, useMemo, useState, useCallback, useRef } from 'react'
import EmptyState from '@/components/EmptyState'
import ValorAnimado from '@/components/ValorAnimado'
import { SkeletonReceitas } from '@/components/Skeletons'
import { BottomSheet } from '@/components/BottomSheet'
import { ConfirmSheet } from '@/components/ConfirmSheet'
import { useToast } from '@/components/ToastProvider'
import BotaoExcluir from '@/components/BotaoExcluir'
import SelectField, { opcoesDe } from '@/components/SelectField'
import { substituirRegistros, mensagemErroSubstituicao } from '@/lib/substituirRegistros'
import { BTN_CANCELAR, BTN_PRIMARIO, CAMPO, CAMPO_VALOR, LABEL } from '@/lib/estilosUi'
import { supabase } from '@/lib/supabaseClient'
import { format, startOfMonth, subMonths } from 'date-fns'
import { useGlobalSync } from '@/lib/useGlobalSync'
import { TrendingUp, CirclePlus, History, Trash2, X, WifiOff } from 'lucide-react'
import PageActionButtons from '@/components/PageActionButtons'
import { SwipeableItem } from '@/components/SwipeableItem'
import { log } from '@/lib/logger'
import { mascaraMoeda, formatarMoedaInput, parseMoeda, formatBRL } from '@/lib/format'
import {
  atualizarRegistrosFuturos,
  excluirRegistrosFuturos,
  criarRegistrosFuturos,
  camposAlterados,
  MESES_FUTUROS_PADRAO,
  MESES_FUTUROS_MAXIMO,
} from '@/lib/registrosFuturos'

const RECEITA_PREFIXO = '[RECEITA] '

interface ItemReceita {
  id: string
  item: string
  responsavel: string
  valor_previsto: number
  valor_real: number | null
  pago: boolean
  mes_referencia: string
  /** Fora do saldo; soma na base da tela de Investimentos. */
  para_investimento?: boolean | null
}

interface Recebimento {
  id: string
  planejamento_id: string
  valor: number
  data_recebimento: string
  observacao: string | null
  created_at: string
}

function paraNomeInterno(nome: string) {
  return `${RECEITA_PREFIXO}${nome}`
}

function paraNomeExibicao(nome: string) {
  return nome.startsWith(RECEITA_PREFIXO) ? nome.replace(RECEITA_PREFIXO, '') : nome
}

export default function ReceitasMensal({ mesSelecionado, autoOpen }: { mesSelecionado: Date; autoOpen?: boolean }) {
  const [itens, setItens] = useState<ItemReceita[]>([])
  const [recebimentos, setRecebimentos] = useState<Record<string, Recebimento[]>>({})

  // Modais de item (adicionar/editar/excluir)
  const [modalAberto, setModalAberto] = useState<string | null>(null)
  useEffect(() => {
    if (autoOpen) {
      setModalAberto('adicionar')
    }
  }, [autoOpen])
  const [itemSelecionado, setItemSelecionado] = useState<ItemReceita | null>(null)
  const [formData, setFormData] = useState({ item: '', responsavel: 'Matheus', valor_previsto: '' })
  const [paraInvestimento, setParaInvestimento] = useState(false)
  const [aplicarFuturos, setAplicarFuturos] = useState(false)
  const [quantidadeMesesFuturos, setQuantidadeMesesFuturos] = useState(String(MESES_FUTUROS_PADRAO))

  // Modais de recebimento parcial
  const [modalRecebimento, setModalRecebimento] = useState<ItemReceita | null>(null)
  const [formRecebimento, setFormRecebimento] = useState({
    valor: '',
    data_recebimento: format(new Date(), 'yyyy-MM-dd'),
    observacao: '',
  })
  const [modalHistorico, setModalHistorico] = useState<ItemReceita | null>(null)
  const [recebimentoPendingDelete, setRecebimentoPendingDelete] = useState<string | null>(null) // id do recebimento ou 'legado'

  const showToast = useToast()
  const [importando, setImportando] = useState(false)
  const [exitingIds, setExitingIds] = useState<Set<string>>(new Set())
  const [newItemId, setNewItemId] = useState<string | null>(null)
  const pendingNewRef = useRef<string | null>(null)

  const mesRefStr = format(startOfMonth(mesSelecionado), 'yyyy-MM-dd')

  // Fetcher estável para o useDataSync
  const fetcherReceitas = useCallback(async () => {
    const { data: lista } = await supabase
      .from('planejamento')
      .select('*')
      .eq('mes_referencia', mesRefStr)
      .ilike('item', '[RECEITA]%')
      .order('item', { ascending: true })
    const itensList: ItemReceita[] = lista || []
    const ids = itensList.map(i => i.id)
    const recsMap: Record<string, Recebimento[]> = {}
    if (ids.length > 0) {
      const { data: recs } = await supabase
        .from('receitas_recebimentos')
        .select('*')
        .in('planejamento_id', ids)
        .order('data_recebimento', { ascending: true })
      for (const r of (recs || [])) {
        if (!recsMap[r.planejamento_id]) recsMap[r.planejamento_id] = []
        recsMap[r.planejamento_id].push(r)
      }
    }
    return { itens: itensList, recebimentos: recsMap }
  }, [mesRefStr])

  // Sincronização automática: Realtime + polling 45s + cache localStorage
  const { isOnline, refetch, primeiraCarga } = useGlobalSync({
    cacheKey: `receitas:${mesRefStr}`,
    tables: ['planejamento', 'receitas_recebimentos'],
    fetcher: fetcherReceitas,
    onData: (raw: unknown) => {
      const d = raw as { itens: ItemReceita[]; recebimentos: Record<string, Recebimento[]> }
      setItens(d.itens)
      setRecebimentos(d.recebimentos)
      if (pendingNewRef.current) {
        const id = pendingNewRef.current
        pendingNewRef.current = null
        setNewItemId(id)
        setTimeout(() => setNewItemId(null), 400)
      }
    },
    pollInterval: 45_000,
  })

  // Total recebido por item: usa recebimentos da tabela; fallback para valor_real (dados legados)
  function totalRecebidoItem(item: ItemReceita): number {
    const recs = recebimentos[item.id] || []
    if (recs.length > 0) return recs.reduce((acc, r) => acc + r.valor, 0)
    if (item.pago) return item.valor_real ?? item.valor_previsto
    return 0
  }

  async function salvarRecebimento() {
    if (!modalRecebimento) return
    const valor = parseMoeda(formRecebimento.valor)
    if (isNaN(valor) || valor <= 0) { showToast('Informe um valor válido', 'erro'); return }

    const { error } = await supabase.from('receitas_recebimentos').insert([{
      planejamento_id: modalRecebimento.id,
      valor,
      data_recebimento: formRecebimento.data_recebimento,
      observacao: formRecebimento.observacao.trim() || null,
    }])

    if (error) { showToast('Erro ao registrar recebimento', 'erro'); return }

    // Atualiza flag pago se total >= previsto
    const novoTotal = totalRecebidoItem(modalRecebimento) + valor
    let statusOk = true
    if (novoTotal >= modalRecebimento.valor_previsto) {
      const { error: erroStatus } = await supabase.from('planejamento').update({ pago: true, valor_real: novoTotal }).eq('id', modalRecebimento.id)
      statusOk = !erroStatus
    }

    log('receber', 'receitas', `Recebimento: ${paraNomeExibicao(modalRecebimento.item)} — ${formatBRL(valor)}`, valor)
    if (statusOk) showToast(`${formatBRL(valor)} registrado!`)
    else showToast('Recebimento registrado, mas a receita não foi marcada como recebida', 'erro')
    setModalRecebimento(null)
    setFormRecebimento({ valor: '', data_recebimento: format(new Date(), 'yyyy-MM-dd'), observacao: '' })
    refetch()
  }

  async function excluirRecebimento(r: Recebimento) {
    const item = itens.find(i => i.id === r.planejamento_id)
    const prevRecs = recebimentos[r.planejamento_id] || []
    // Optimistic: remove the recebimento locally
    setRecebimentos(prev => ({
      ...prev,
      [r.planejamento_id]: prevRecs.filter(x => x.id !== r.id),
    }))
    setRecebimentoPendingDelete(null)
    const { error } = await supabase.from('receitas_recebimentos').delete().eq('id', r.id)
    if (!error) {
      const remaining = prevRecs.filter(x => x.id !== r.id)
      const novoTotal = remaining.reduce((acc, x) => acc + x.valor, 0)
      let statusOk = true
      if (item && novoTotal < item.valor_previsto) {
        const { error: erroStatus } = await supabase.from('planejamento').update({ pago: false, valor_real: null }).eq('id', r.planejamento_id)
        statusOk = !erroStatus
      }
      log('excluir', 'receitas', `Recebimento excluído: ${item ? paraNomeExibicao(item.item) : ''}`, r.valor)
      if (statusOk) showToast('Recebimento excluído')
      else showToast('Recebimento excluído, mas a receita continua marcada como recebida', 'erro')
      refetch()
    } else {
      setRecebimentos(prev => ({ ...prev, [r.planejamento_id]: prevRecs }))
      showToast('Erro ao excluir recebimento', 'erro')
    }
  }

  // Desfaz um recebimento registrado pelo método legado (pago=true sem entradas na tabela)
  async function excluirLegado(item: ItemReceita) {
    setItens(prev => prev.map(i => i.id === item.id ? { ...i, pago: false, valor_real: null } : i))
    setRecebimentoPendingDelete(null)
    setModalHistorico(null)
    const { error } = await supabase.from('planejamento').update({ pago: false, valor_real: null }).eq('id', item.id)
    if (!error) {
      log('excluir', 'receitas', `Recebimento desfeito: ${paraNomeExibicao(item.item)}`)
      showToast('Recebimento desfeito')
      refetch()
    } else {
      setItens(prev => prev.map(i => i.id === item.id ? { ...i, pago: item.pago, valor_real: item.valor_real } : i))
      showToast('Erro ao desfazer recebimento', 'erro')
    }
  }

  async function excluir(id: string, tambemFuturos: boolean) {
    const item = itens.find(i => i.id === id)
    setModalAberto(null)

    setExitingIds(prev => new Set(prev).add(id))
    const removeTimer = setTimeout(() => {
      setItens(prev => prev.filter(i => i.id !== id))
      setExitingIds(prev => { const s = new Set(prev); s.delete(id); return s })
    }, 300)

    const { error } = await supabase.from('planejamento').delete().eq('id', id)
    if (!error) {
      log('excluir', 'receitas', `Excluída: ${item ? paraNomeExibicao(item.item) : id}`)
      if (tambemFuturos && item) {
        try {
          const removidos = await excluirRegistrosFuturos(
            'planejamento',
            { item: item.item, responsavel: item.responsavel },
            mesSelecionado
          )
          showToast(removidos > 0 ? `Receita excluída (e ${removidos} ocorrência(s) futura(s))` : 'Receita excluída')
        } catch {
          showToast('Receita excluída, mas houve erro ao excluir as ocorrências futuras', 'erro')
        }
      } else {
        showToast('Receita excluída')
      }
      refetch()
    } else {
      clearTimeout(removeTimer)
      setExitingIds(prev => { const s = new Set(prev); s.delete(id); return s })
      if (item) setItens(prev => [...prev, item].sort((a, b) => a.item.localeCompare(b.item)))
      showToast('Erro ao excluir receita', 'erro')
    }
  }

  async function salvar() {
    const valor = parseMoeda(formData.valor_previsto)
    if (!formData.item.trim()) { showToast('Informe a descrição', 'erro'); return }
    if (isNaN(valor) || valor <= 0) { showToast('Informe um valor válido', 'erro'); return }
    const payload = {
      item: paraNomeInterno(formData.item.trim()),
      responsavel: formData.responsavel,
      valor_previsto: valor,
      // Só vai no payload quando muda: sem a migração da coluna, as demais
      // receitas continuam sendo salvas normalmente.
      ...(paraInvestimento !== (modalAberto === 'editar' && !!itemSelecionado?.para_investimento)
        ? { para_investimento: paraInvestimento }
        : {}),
    }
    const tambemFuturos = aplicarFuturos
    if (modalAberto === 'adicionar') {
      const mesRef = format(startOfMonth(mesSelecionado), 'yyyy-MM-dd')
      const tempId = `temp-${Date.now()}`
      const itemOtimista: ItemReceita = {
        id: tempId,
        item: payload.item,
        responsavel: formData.responsavel,
        valor_previsto: valor,
        valor_real: null,
        pago: false,
        mes_referencia: mesRef,
        para_investimento: paraInvestimento,
      }
      const novoItem = {
        ...payload,
        categoria: 'Extra',
        mes_referencia: mesRef,
        pago: false,
        valor_real: null,
      }
      const quantidade = Math.min(
        MESES_FUTUROS_MAXIMO,
        Math.max(1, parseInt(quantidadeMesesFuturos, 10) || MESES_FUTUROS_PADRAO)
      )

      // Feedback imediato: fecha modal e adiciona item otimisticamente
      setModalAberto(null)
      setItemSelecionado(null)
      setFormData({ item: '', responsavel: 'Matheus', valor_previsto: '' })
      setAplicarFuturos(false)
      setItens(prev => [...prev, itemOtimista])
      setNewItemId(tempId)
      setTimeout(() => setNewItemId(null), 400)

      // Persiste em background
      const { data: insertData, error } = await supabase.from('planejamento').insert([novoItem]).select()
      if (error) {
        setItens(prev => prev.filter(i => i.id !== tempId))
        showToast('Erro ao adicionar receita', 'erro')
        return
      }
      if (insertData?.[0]) {
        const realId = insertData[0].id
        setItens(prev => prev.map(i => i.id === tempId ? { ...itemOtimista, id: realId } : i))
      }
      log('inserir', 'receitas', `Nova receita: ${formData.item} — ${formatBRL(valor)}`, valor)

      if (tambemFuturos) {
        const { mes_referencia, ...base } = novoItem
        try {
          await criarRegistrosFuturos('planejamento', base, mesSelecionado, quantidade)
          showToast(`Receita adicionada e repetida nos próximos ${quantidade} mês(es)`)
        } catch {
          showToast('Receita adicionada, mas houve erro ao repetir nos meses futuros', 'erro')
        }
      } else {
        showToast('Receita adicionada')
      }

    } else if (itemSelecionado) {
      const id = itemSelecionado.id
      const originalItem = itemSelecionado

      // Feedback imediato: fecha modal e atualiza lista sem aguardar servidor
      setModalAberto(null)
      setItemSelecionado(null)
      setFormData({ item: '', responsavel: 'Matheus', valor_previsto: '' })
      setAplicarFuturos(false)
      setItens(prev => prev.map(i => i.id === id ? { ...i, ...payload } : i))

      const { error } = await supabase.from('planejamento').update(payload).eq('id', id)
      if (!error) {
        log('editar', 'receitas', `Editada: ${formData.item} — ${formatBRL(valor)}`, valor, originalItem.valor_previsto)
        showToast('Receita atualizada')
        if (tambemFuturos) {
          // Só o que mudou nesta edição é propagado: um campo que ficou igual
          // pode ter sido personalizado mês a mês e não deve ser sobrescrito.
          const alteracoes = camposAlterados(
            {
              item: originalItem.item,
              responsavel: originalItem.responsavel,
              valor_previsto: originalItem.valor_previsto,
              para_investimento: !!originalItem.para_investimento,
            },
            payload
          )
          if (Object.keys(alteracoes).length > 0) {
            try {
              const alterados = await atualizarRegistrosFuturos(
                'planejamento',
                { item: originalItem.item, responsavel: originalItem.responsavel },
                mesSelecionado,
                alteracoes
              )
              if (alterados > 0) showToast(`Receita editada (e ${alterados} ocorrência(s) futura(s))`)
            } catch {
              showToast('Receita editada, mas houve erro ao aplicar aos meses futuros', 'erro')
            }
          }
        }
      } else {
        // Reverte em caso de erro
        setItens(prev => prev.map(i => i.id === id ? originalItem : i))
        showToast('Erro ao editar receita', 'erro')
      }
    }
  }

  async function importarMesAnterior() {
    setImportando(true)
    const mesAnterior = format(startOfMonth(subMonths(mesSelecionado, 1)), 'yyyy-MM-dd')
    const mesAtual = format(startOfMonth(mesSelecionado), 'yyyy-MM-dd')

    try {
      const { data: itensAnteriores, error: erroAnteriores } = await supabase
        .from('planejamento')
        .select('*')
        .eq('mes_referencia', mesAnterior)
        .ilike('item', '[RECEITA]%')

      if (erroAnteriores) throw erroAnteriores
      if (!itensAnteriores || itensAnteriores.length === 0) {
        showToast('Nenhuma receita encontrada no mês anterior', 'erro')
        return
      }

      // 1. Busca IDs das receitas existentes no mês atual
      const { data: existentes, error: erroExistentes } = await supabase
        .from('planejamento')
        .select('id')
        .eq('mes_referencia', mesAtual)
        .ilike('item', '[RECEITA]%')
      if (erroExistentes) throw erroExistentes
      const idsExistentes = (existentes || []).map(i => i.id)

      // 2. Troca as receitas existentes pelas do mês anterior
      const inserts = itensAnteriores.map(({ id, mes_referencia, pago, valor_real, data_pagamento, created_at, parcela_atual, total_parcelas, ...resto }) => ({
        ...resto,
        mes_referencia: mesAtual,
        pago: false,
        valor_real: null,
        data_pagamento: null,
        parcela_atual: parcela_atual ? parcela_atual + 1 : null,
        total_parcelas: total_parcelas ?? null,
      }))

      await substituirRegistros('planejamento', inserts, idsExistentes)

      log('inserir', 'receitas', `Importadas ${inserts.length} receita(s) do mês anterior`)
      showToast(`${inserts.length} receita${inserts.length > 1 ? 's' : ''} importada${inserts.length > 1 ? 's' : ''}!`)
      refetch()
    } catch (e) {
      console.error('Erro ao importar receitas:', e)
      showToast(mensagemErroSubstituicao(e), 'erro')
    } finally {
      setImportando(false)
    }
  }

  function abrirEditar(item: ItemReceita) {
    setItemSelecionado(item)
    setFormData({
      item: paraNomeExibicao(item.item),
      responsavel: item.responsavel,
      valor_previsto: formatarMoedaInput(item.valor_previsto),
    })
    setParaInvestimento(!!item.para_investimento)
    setAplicarFuturos(false)
    setModalAberto('editar')
  }

  const [filtroStatus, setFiltroStatus] = useState<'' | 'recebido' | 'pendente'>('')

  const totalPrevisto = useMemo(() => itens.reduce((acc, i) => acc + i.valor_previsto, 0), [itens])
  const totalRecebido = itens.reduce((acc, i) => acc + totalRecebidoItem(i), 0)
  const percentual = totalPrevisto > 0 ? Math.min((totalRecebido / totalPrevisto) * 100, 100) : 0

  const itensFiltrados = useMemo(() => {
    if (filtroStatus === 'recebido') return itens.filter(i => totalRecebidoItem(i) >= i.valor_previsto)
    if (filtroStatus === 'pendente') return itens.filter(i => totalRecebidoItem(i) < i.valor_previsto)
    return itens
  }, [itens, filtroStatus, recebimentos])

  if (primeiraCarga) return <SkeletonReceitas />

  return (
    <div className="space-y-3 cascata">

      {/* Resumo */}
      <div className="bg-white rounded-3xl shadow-soft p-4">
        <div className="flex items-center gap-2 mb-3.5">
          <span className="font-semibold text-gray-800 text-sm">Resumo de Receitas</span>
        </div>
        <div className="grid grid-cols-2 gap-2.5 mb-3.5">
          <div className="bg-gray-50 rounded-2xl p-3 text-center">
            <p className="text-xs font-semibold text-gray-500 mb-0.5">Previsto</p>
            <p className="text-base font-bold text-gray-800 num"><ValorAnimado valor={totalPrevisto} /></p>
          </div>
          <div className="bg-emerald-50 rounded-2xl p-3 text-center">
            <p className="text-xs font-semibold text-emerald-500 mb-0.5">Recebido</p>
            <p className="text-base font-bold text-emerald-700 num"><ValorAnimado valor={totalRecebido} /></p>
          </div>
        </div>
        <div>
          <div className="flex justify-between text-xs text-gray-500 mb-1.5">
            <span>Progresso do mês</span>
            <span className="font-bold text-emerald-600 tabular-nums">{percentual.toFixed(0)}%</span>
          </div>
          <div className="w-full bg-gray-100 rounded-full h-1.5 overflow-hidden">
            <div
              key={Math.round(percentual)}
              className="h-1.5 rounded-full bg-emerald-500 bar-enter"
              style={{ '--bar-w': `${percentual}%` } as React.CSSProperties}
            />
          </div>
        </div>

        {/* Filtros compactos */}
        <div className="flex gap-1.5 pt-3 border-t border-gray-100">
          {(['', 'recebido', 'pendente'] as const).map((f) => {
            const label = f === '' ? 'Todos' : f === 'recebido' ? 'Recebidas' : 'Pendentes'
            return (
              <button
                key={f}
                onClick={() => setFiltroStatus(f)}
                className={`text-xs px-3 py-1 rounded-xl font-medium transition-all duration-150 active:scale-95 ${
                  filtroStatus === f
                    ? 'bg-primary-600 text-white'
                    : 'bg-gray-100 text-gray-500 hover:bg-gray-200'
                }`}
              >
                {label}
              </button>
            )
          })}
        </div>
      </div>

      {/* Banner offline */}
      {!isOnline && (
        <div className="bg-blue-50 rounded-2xl p-3 flex items-center gap-2">
          <WifiOff className="w-4 h-4 text-blue-600 shrink-0" />
          <p className="text-sm text-blue-700 font-medium">Você está offline — edição desabilitada</p>
        </div>
      )}

      {/* Botões de ação */}
      {isOnline && (
        <PageActionButtons
          onAdd={() => {
            setParaInvestimento(false)
            setAplicarFuturos(false)
            setQuantidadeMesesFuturos(String(MESES_FUTUROS_PADRAO))
            setModalAberto('adicionar')
          }}
          onImport={importarMesAnterior}
          isImporting={importando}
        />
      )}

      {/* Lista */}
      <div className="bg-white rounded-3xl shadow-soft overflow-hidden divide-y divide-gray-100">
        {itensFiltrados.length === 0 ? (
          <EmptyState
            icon={TrendingUp}
            iconClassName="text-emerald-500"
            title={filtroStatus ? 'Nenhum item neste filtro' : 'Nenhuma receita cadastrada'}
            description={filtroStatus ? undefined : 'Toque em + Adicionar para começar'}
          />
        ) : (
          itensFiltrados.map((item) => {
            const recebido = totalRecebidoItem(item)
            const progresso = item.valor_previsto > 0 ? Math.min((recebido / item.valor_previsto) * 100, 100) : 0
            const concluido = recebido > 0 && recebido >= item.valor_previsto
            const parcial = recebido > 0 && !concluido
            const hasRecs = (recebimentos[item.id] || []).length > 0
            // Legado: pago=true sem entradas na tabela — também mostra histórico
            const showHistory = hasRecs || (item.pago && !hasRecs)

            return (
              <SwipeableItem
                key={item.id}
                onDelete={() => { setItemSelecionado(item); setAplicarFuturos(false); setModalAberto('excluir') }}
                disabled={!isOnline}
              >
                <div
                  className={`px-4 py-3 transition-[background-color,color,opacity] duration-200 ${concluido ? 'bg-green-100/50 dark:bg-green-900/25' : 'bg-white'} ${isOnline ? 'cursor-pointer active:bg-gray-50 dark:active:bg-white/[0.06] hover:bg-gray-50/50 dark:hover:bg-white/[0.06]' : ''} ${exitingIds.has(item.id) ? 'item-exit' : newItemId === item.id ? 'item-new' : ''}`}
                  onClick={() => { if (isOnline) abrirEditar(item) }}
                  role={isOnline ? 'button' : undefined}
                  tabIndex={isOnline ? 0 : undefined}
                  onKeyDown={isOnline ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); abrirEditar(item) } } : undefined}
                  aria-label={isOnline ? `Editar ${paraNomeExibicao(item.item)}` : undefined}
                >
                  <div className="flex items-center gap-3">
                    {/* Status dot */}
                    <div className={`w-2 h-2 rounded-full shrink-0 mt-0.5 ${
                      concluido ? 'bg-green-500' : parcial ? 'bg-yellow-400' : 'bg-gray-300'
                    }`} />

                    {/* Info */}
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-gray-800 truncate">
                        {paraNomeExibicao(item.item)}
                      </p>
                      <p className="text-xs text-gray-400">
                        {item.responsavel}
                        {item.para_investimento && <span className="font-medium text-violet-600"> · Investimento</span>}
                      </p>
                    </div>

                    {/* Valores */}
                    <div className="text-right shrink-0 mr-1">
                      <p className="text-sm font-semibold text-gray-800">
                        {formatBRL(item.valor_previsto)}
                      </p>
                      {recebido > 0 && (
                        <p className={`text-xs font-medium ${concluido ? 'text-green-600' : 'text-yellow-600'}`}>
                          ✓ {formatBRL(recebido)}
                        </p>
                      )}
                    </div>

                    {/* Ações rápidas */}
                    <div className="flex items-center gap-0.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                      {showHistory && (
                        <button
                          onClick={() => { setModalHistorico(item); setRecebimentoPendingDelete(null) }}
                          className="p-1.5 rounded-lg text-gray-400 hover:bg-gray-100 transition"
                          title="Histórico"
                        >
                          <History className="w-4 h-4" />
                        </button>
                      )}
                      {isOnline && (
                        <button
                          onClick={() => {
                            setModalRecebimento(item)
                            setFormRecebimento({ valor: '', data_recebimento: format(new Date(), 'yyyy-MM-dd'), observacao: '' })
                          }}
                          className="p-1.5 rounded-lg text-green-600 hover:bg-green-100 transition"
                          title="Registrar recebimento"
                        >
                          <CirclePlus className="w-5 h-5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Barra de progresso por item */}
                  <div className="mt-2 ml-4">
                    <div className="w-full bg-gray-100 rounded-full h-1.5 overflow-hidden">
                      <div
                        className={`h-1.5 rounded-full transition-[width] duration-500 ease-smooth ${
                          concluido ? 'bg-green-500' : parcial ? 'bg-yellow-400' : 'bg-gray-200'
                        }`}
                        style={{ width: `${progresso}%` }}
                      />
                    </div>
                  </div>
                </div>
              </SwipeableItem>
            )
          })
        )}
      </div>

      {/* ── Modal: registrar recebimento parcial ── */}
      {modalRecebimento && (
        <BottomSheet variante="dialogo" onClose={() => setModalRecebimento(null)}>
          <div className="flex items-start justify-between mb-1">
            <h3 className="text-lg font-bold">Registrar Recebimento</h3>
            <button onClick={() => setModalRecebimento(null)} className="p-1 rounded-lg text-gray-400 hover:bg-gray-100">
              <X className="w-5 h-5" />
            </button>
          </div>
          <p className="text-sm text-gray-500 mb-4">{paraNomeExibicao(modalRecebimento.item)}</p>

          {/* Progresso atual */}
          {(() => {
            const recebido = totalRecebidoItem(modalRecebimento)
            const restante = Math.max(0, modalRecebimento.valor_previsto - recebido)
            return (
              <div className="bg-green-50 rounded-xl px-3 py-2 mb-4 text-xs text-gray-600 flex justify-between">
                <span>Recebido: <strong>{formatBRL(recebido)}</strong></span>
                <span>Restante: <strong className="text-green-700">{formatBRL(restante)}</strong></span>
              </div>
            )
          })()}

          <div className="space-y-3">
            <div>
              <label className={LABEL}>Valor (R$)</label>
              <input
                type="text"
                inputMode="decimal"
                className={CAMPO_VALOR}
                placeholder="0,00"
                value={formRecebimento.valor}
                onChange={(e) => setFormRecebimento(f => ({ ...f, valor: mascaraMoeda(e.target.value) }))}
                autoFocus
              />
            </div>
            <div>
              <label className={LABEL}>Data</label>
              <input
                type="date"
                className={CAMPO}
                value={formRecebimento.data_recebimento}
                onChange={(e) => setFormRecebimento(f => ({ ...f, data_recebimento: e.target.value }))}
              />
            </div>
            <div>
              <label className={LABEL}>Observação (opcional)</label>
              <input
                className={CAMPO}
                placeholder="Ex: Adiantamento, comissão…"
                value={formRecebimento.observacao}
                onChange={(e) => setFormRecebimento(f => ({ ...f, observacao: e.target.value }))}
              />
            </div>
          </div>

          <div className="flex gap-3 mt-5">
            <button onClick={() => setModalRecebimento(null)} className={BTN_CANCELAR}>
              Cancelar
            </button>
            <button onClick={salvarRecebimento} className={BTN_PRIMARIO}>
              Confirmar
            </button>
          </div>
        </BottomSheet>
      )}

      {/* ── Modal: histórico de recebimentos ── */}
      {modalHistorico && (
        <BottomSheet variante="dialogo" onClose={() => { setModalHistorico(null); setRecebimentoPendingDelete(null) }}>
          <div className="flex items-start justify-between mb-1">
            <h3 className="text-lg font-bold">Histórico</h3>
            <button onClick={() => { setModalHistorico(null); setRecebimentoPendingDelete(null) }} className="p-1 rounded-lg text-gray-400 hover:bg-gray-100">
              <X className="w-5 h-5" />
            </button>
          </div>
          <p className="text-sm text-gray-500 mb-4">{paraNomeExibicao(modalHistorico.item)}</p>
          <div className="space-y-2 max-h-72 overflow-y-auto">
            {/* Entradas da tabela (novo sistema) */}
            {(recebimentos[modalHistorico.id] || []).map((r) => (
              <div key={r.id} className={`rounded-xl overflow-hidden transition-all ${
                recebimentoPendingDelete === r.id ? 'ring-2 ring-red-300' : ''
              }`}>
                <div className="flex items-center gap-3 bg-gray-50 px-3 py-2.5">
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-gray-800">{formatBRL(r.valor)}</p>
                    <p className="text-xs text-gray-400">
                      {new Date(r.data_recebimento + 'T12:00:00').toLocaleDateString('pt-BR')}
                      {r.observacao && <span className="ml-1">· {r.observacao}</span>}
                    </p>
                  </div>
                  {recebimentoPendingDelete === r.id ? (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        onClick={() => setRecebimentoPendingDelete(null)}
                        className="px-2.5 py-1 rounded-lg text-xs font-medium bg-gray-200 text-gray-600 hover:bg-gray-300 transition"
                      >
                        Cancelar
                      </button>
                      <button
                        onClick={() => excluirRecebimento(r)}
                        className="px-2.5 py-1 rounded-lg text-xs font-medium bg-red-600 text-white hover:bg-red-800 transition"
                      >
                        Excluir
                      </button>
                    </div>
                  ) : (
                    <button
                      onClick={() => setRecebimentoPendingDelete(r.id)}
                      className="p-1.5 rounded-lg text-red-400 hover:bg-red-50 transition shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}

            {/* Entrada legada: pago=true sem registros na tabela */}
            {(recebimentos[modalHistorico.id] || []).length === 0 && modalHistorico.pago && (
              <div className={`rounded-xl overflow-hidden transition-all ${
                recebimentoPendingDelete === 'legado' ? 'ring-2 ring-red-300' : ''
              }`}>
                <div className="flex items-center gap-3 bg-gray-50 px-3 py-2.5">
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-gray-800">
                      {formatBRL(modalHistorico.valor_real ?? modalHistorico.valor_previsto)}
                    </p>
                    <p className="text-xs text-gray-400">Recebido integralmente</p>
                  </div>
                  {recebimentoPendingDelete === 'legado' ? (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        onClick={() => setRecebimentoPendingDelete(null)}
                        className="px-2.5 py-1 rounded-lg text-xs font-medium bg-gray-200 text-gray-600 hover:bg-gray-300 transition"
                      >
                        Cancelar
                      </button>
                      <button
                        onClick={() => excluirLegado(modalHistorico)}
                        className="px-2.5 py-1 rounded-lg text-xs font-medium bg-red-600 text-white hover:bg-red-800 transition"
                      >
                        Desfazer
                      </button>
                    </div>
                  ) : (
                    <button
                      onClick={() => setRecebimentoPendingDelete('legado')}
                      className="p-1.5 rounded-lg text-red-400 hover:bg-red-50 transition shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
          <div className="border-t mt-3 pt-3 flex justify-between text-sm font-medium text-gray-600">
            <span>Total recebido</span>
            <span className="text-green-700 font-bold">
              {(recebimentos[modalHistorico.id] || []).length > 0
                ? formatBRL((recebimentos[modalHistorico.id] || []).reduce((a, r) => a + r.valor, 0))
                : formatBRL(modalHistorico.pago ? (modalHistorico.valor_real ?? modalHistorico.valor_previsto) : 0)}
            </span>
          </div>
          <button
            onClick={() => {
              setModalHistorico(null)
              setModalRecebimento(modalHistorico)
              setFormRecebimento({ valor: '', data_recebimento: format(new Date(), 'yyyy-MM-dd'), observacao: '' })
            }}
            className="w-full mt-4 py-3 rounded-xl bg-primary-600 text-white font-semibold flex items-center justify-center gap-2"
          >
            <CirclePlus className="w-5 h-5" />
            Novo recebimento
          </button>
        </BottomSheet>
      )}

      {/* ── Modal: adicionar / editar ── */}
      {(modalAberto === 'adicionar' || modalAberto === 'editar') && (
        <BottomSheet variante="dialogo" onClose={() => setModalAberto(null)}>
          <h3 className="text-lg font-bold mb-5">
            {modalAberto === 'adicionar' ? 'Nova Receita' : 'Editar Receita'}
          </h3>
          <div className="space-y-4">
            <div>
              <label className={LABEL}>Descrição</label>
              <input
                className={CAMPO}
                placeholder="Ex: Salário Matheus"
                value={formData.item}
                onChange={(e) => setFormData({ ...formData, item: e.target.value })}
              />
            </div>
            <div>
              <label className={LABEL}>Responsável</label>
              <SelectField
                ariaLabel="Responsável"
                value={formData.responsavel}
                onChange={(responsavel) => setFormData({ ...formData, responsavel })}
                options={opcoesDe(['Matheus', 'Jeniffer'])}
              />
            </div>
            <div>
              <label className={LABEL}>Valor previsto (R$)</label>
              <input
                type="text"
                inputMode="decimal"
                className={CAMPO}
                placeholder="0,00"
                value={formData.valor_previsto}
                onChange={(e) => setFormData({ ...formData, valor_previsto: mascaraMoeda(e.target.value) })}
              />
            </div>
            <div className="bg-gray-50 rounded-xl p-3">
              <label className="flex items-center gap-2 text-sm font-medium text-gray-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={paraInvestimento}
                  onChange={(e) => setParaInvestimento(e.target.checked)}
                  className="w-4 h-4 rounded accent-violet-600"
                />
                Destinar a investimentos
              </label>
              <p className="text-xs text-gray-500 mt-1">
                Não entra no cálculo do saldo; soma na base da tela de Investimentos.
              </p>
            </div>
            <div className="bg-gray-50 rounded-xl p-3">
              <label className="flex items-center gap-2 text-sm font-medium text-gray-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={aplicarFuturos}
                  onChange={(e) => setAplicarFuturos(e.target.checked)}
                  className="w-4 h-4 rounded accent-green-600"
                />
                {modalAberto === 'adicionar' ? 'Repetir nos meses futuros' : 'Aplicar também aos meses futuros'}
              </label>
              {modalAberto === 'adicionar' ? (
                aplicarFuturos && (
                  <div className="mt-2">
                    <label className={LABEL}>Por quantos meses</label>
                    <input
                      type="number"
                      min={1}
                      max={MESES_FUTUROS_MAXIMO}
                      value={quantidadeMesesFuturos}
                      onChange={(e) => setQuantidadeMesesFuturos(e.target.value)}
                      className={CAMPO}
                    />
                  </div>
                )
              ) : (
                <p className="text-xs text-gray-400 mt-1">
                  Aplica às ocorrências futuras desta receita apenas os campos que você alterou aqui.
                </p>
              )}
            </div>
          </div>
          {modalAberto === 'editar' && (
            <BotaoExcluir onClick={() => { setAplicarFuturos(false); setModalAberto('excluir') }}>Excluir receita</BotaoExcluir>
          )}
          <div className="flex gap-3 mt-6">
            <button onClick={() => setModalAberto(null)} className={BTN_CANCELAR}>
              Cancelar
            </button>
            <button onClick={salvar} className={BTN_PRIMARIO}>
              Salvar
            </button>
          </div>
        </BottomSheet>
      )}

      {/* ── Modal: excluir ── */}
      {modalAberto === 'excluir' && itemSelecionado && (
        <ConfirmSheet
          titulo="Excluir receita?"
          descricao={<><span className="font-semibold text-gray-800">&quot;{paraNomeExibicao(itemSelecionado.item)}&quot;</span> será removida.</>}
          onFechar={() => setModalAberto(null)}
          onConfirmar={() => excluir(itemSelecionado.id, aplicarFuturos)}
        >
          <label className="flex items-center gap-2 text-sm font-medium text-gray-700 cursor-pointer bg-gray-50 rounded-xl p-3">
            <input
              type="checkbox"
              checked={aplicarFuturos}
              onChange={(e) => setAplicarFuturos(e.target.checked)}
              className="w-4 h-4 rounded accent-red-500"
            />
            Excluir também dos meses futuros
          </label>
        </ConfirmSheet>
      )}
    </div>
  )
}
