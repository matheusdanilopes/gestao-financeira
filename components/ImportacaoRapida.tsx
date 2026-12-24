'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { AlertCircle, CheckCircle2, ChevronRight, Info, RefreshCw, XCircle } from 'lucide-react'
import { format, isToday, isYesterday } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import { useImportacaoScript } from '@/components/ImportacaoScriptProvider'
import { useUltimaImportacao } from '@/lib/useUltimaImportacao'
import {
  classificarCenarioScript,
  formatarDuracao,
  parseInstante,
  type TomCenario,
} from '@/lib/importacaoScriptStatus'

// Tempo que um resultado "bom" (sucesso / nada novo) fica visível antes de voltar
// para a data da última importação.
const RESULTADO_OK_VISIVEL_MS = 6000

function formatarData(d: Date): string {
  if (isToday(d)) return `hoje às ${format(d, 'HH:mm')}`
  if (isYesterday(d)) return `ontem às ${format(d, 'HH:mm')}`
  return format(d, "dd 'de' MMM 'às' HH:mm", { locale: ptBR })
}

const ICONE_TOM: Record<TomCenario, typeof CheckCircle2> = {
  sucesso: CheckCircle2,
  neutro: Info,
  aviso: AlertCircle,
  erro: XCircle,
}

/**
 * Acionamento rápido da importação via Google Apps Script, para o topo do dashboard
 * (fundo colorido). Mostra a última importação e, ao tocar, dispara a importação do
 * NuBank sem sair da tela — o andamento aparece aqui mesmo.
 */
export default function ImportacaoRapida({
  className = 'mt-1',
  onConcluida,
}: {
  className?: string
  /** Chamado quando uma execução termina com sucesso (ex.: recarregar a lista da tela). */
  onConcluida?: () => void
} = {}) {
  const { disparando, erro, execucao, execucaoManual, disparar } = useImportacaoScript()

  // Se o polling desistiu (erro de timeout), o status fica 'running' — libera o botão.
  const rodando = disparando || (execucao?.status === 'running' && !erro)
  const resultadoManual =
    execucaoManual && execucaoManual.status !== 'running' && execucaoManual.status !== null
      ? classificarCenarioScript(execucaoManual)
      : null

  // Recarrega a data da última importação quando uma execução termina.
  const chaveFim = execucao?.status === 'running' ? null : `${execucao?.status ?? ''}|${execucao?.finalizadoEm ?? ''}`
  const { ultimaImportacao, loading } = useUltimaImportacao(chaveFim)

  // Avisa a tela quando uma execução que vimos rodar termina com sucesso.
  const statusAnteriorRef = useRef(execucao?.status ?? null)
  const onConcluidaRef = useRef(onConcluida)
  useEffect(() => { onConcluidaRef.current = onConcluida }, [onConcluida])
  useEffect(() => {
    const atual = execucao?.status ?? null
    if (atual === 'success' && statusAnteriorRef.current === 'running') onConcluidaRef.current?.()
    statusAnteriorRef.current = atual
  }, [execucao?.status])

  // Resultado de sucesso/neutro some sozinho; aviso/erro ficam até a próxima ação.
  const chaveResultado = `${execucaoManual?.status ?? ''}|${execucaoManual?.finalizadoEm ?? ''}|${execucaoManual?.iniciadoEm ?? ''}`
  const [resultadoOculto, setResultadoOculto] = useState<string | null>(null)
  const resultadoTemporario = resultadoManual?.tom === 'sucesso' || resultadoManual?.tom === 'neutro'
  useEffect(() => {
    if (!resultadoTemporario) return
    const id = setTimeout(() => setResultadoOculto(chaveResultado), RESULTADO_OK_VISIVEL_MS)
    return () => clearTimeout(id)
  }, [resultadoTemporario, chaveResultado])

  // Relógio do "há Xs" enquanto roda.
  const [agora, setAgora] = useState(() => Date.now())
  useEffect(() => {
    if (!rodando) return
    const id = setInterval(() => setAgora(Date.now()), 1000)
    return () => clearInterval(id)
  }, [rodando])

  const inicio = parseInstante(execucao?.iniciadoEm)
  const decorrido = rodando && inicio ? formatarDuracao(inicio, agora) : null

  const status = useMemo(() => {
    if (rodando) return { tipo: 'rodando' as const }
    if (erro) return { tipo: 'falha-disparo' as const }
    if (resultadoManual && resultadoOculto !== chaveResultado) return { tipo: 'resultado' as const, resultado: resultadoManual }
    return { tipo: 'ocioso' as const }
  }, [rodando, erro, resultadoManual, resultadoOculto, chaveResultado])

  const comFalha = status.tipo === 'falha-disparo' || (status.tipo === 'resultado' && status.resultado.tom === 'erro')

  return (
    <div className={`flex items-center gap-1.5 min-w-0 ${className}`}>
      <button
        type="button"
        onClick={() => disparar('nubank')}
        disabled={rodando}
        className="inline-flex items-center gap-1 shrink-0 py-1 -my-1 rounded-md
                   text-xs font-medium text-primary-600 hover:text-primary-700 hover:underline underline-offset-2
                   transition-colors disabled:cursor-default disabled:no-underline disabled:hover:text-primary-600
                   focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-400"
        aria-label={rodando ? 'Importação em andamento' : 'Importar faturas agora via Google Sheets'}
      >
        {rodando
          ? <span className="w-3 h-3 shrink-0 rounded-full border-[1.5px] border-primary-200 border-t-primary-600 animate-spin" aria-hidden="true" />
          : <RefreshCw className="w-3 h-3 shrink-0" aria-hidden="true" />}
        {disparando ? 'Acionando…' : rodando ? 'Importando…' : comFalha ? 'Tentar de novo' : 'Importar'}
      </button>

      {!(status.tipo === 'ocioso' && loading) && <span className="text-xs text-gray-400" aria-hidden="true">·</span>}
      <span className="min-w-0 text-xs text-gray-500 truncate" aria-live="polite">
        {status.tipo === 'rodando' && (decorrido ? `há ${decorrido}` : 'Buscando faturas no e-mail…')}

        {status.tipo === 'falha-disparo' && (
          <Link href="/importar" className="inline-flex items-center gap-1 hover:underline">
            <XCircle className="w-3 h-3 shrink-0" aria-hidden="true" />
            Não foi possível acionar
            <ChevronRight className="w-3 h-3 shrink-0" aria-hidden="true" />
          </Link>
        )}

        {status.tipo === 'resultado' && (() => {
          const { resultado } = status
          const Icone = ICONE_TOM[resultado.tom]
          const texto = resultado.cenario === 'sucesso-total' ? resultado.descricao.replace(/ com sucesso\.$/, '') : resultado.titulo
          const conteudo = (
            <>
              <Icone className="w-3 h-3 shrink-0" aria-hidden="true" />
              {texto}
            </>
          )
          // Aviso/erro: leva aos detalhes na tela de importação.
          return resultado.tom === 'aviso' || resultado.tom === 'erro' ? (
            <Link href="/importar" className="inline-flex items-center gap-1 hover:underline">
              {conteudo}
              <ChevronRight className="w-3 h-3 shrink-0" aria-hidden="true" />
            </Link>
          ) : (
            <span className="inline-flex items-center gap-1 text-gray-600">{conteudo}</span>
          )
        })()}

        {status.tipo === 'ocioso' && !loading && (
          ultimaImportacao ? `Última: ${formatarData(ultimaImportacao)}` : 'Nenhuma importação ainda'
        )}
      </span>
    </div>
  )
}
