'use client'

import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import {
  LayoutDashboard, Sparkles, Plus, MoreHorizontal, WifiOff, ChevronDown, ChevronRight, ShoppingBasket, FileSpreadsheet, X,
} from 'lucide-react'
import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { useCategorizacao } from '@/components/CategorizacaoProvider'
import { useImportacaoScript } from '@/components/ImportacaoScriptProvider'
import { useOnline } from '@/lib/useOnline'
import ModalPortal from '@/components/ModalPortal'
import FabQuickLaunchSheet, { medirAncora, type Ancora } from '@/components/FabQuickLaunchSheet'
import { NAV_MODULES, type NavModuleItem, type NavModuleKey } from '@/lib/navModules'

const ROTAS_COM_MENU = [
  '/dashboard', '/financas', '/contas', '/receitas', '/investimentos', '/imovel',
  '/compras', '/assinaturas', '/parcelamentos', '/compras-previstas',
  '/wishlist', '/lista-mercado', '/lista-mercado/historico', '/listas-compras',
  '/relatorios', '/analytics', '/analise-comportamento', '/chat', '/configuracoes', '/importar',
]

// Rotas acessíveis sem conexão. Critério: não só ter cache de leitura
// (várias telas têm, via useGlobalSync/localStorage), mas também suas escritas
// serem seguras offline — enfileiradas e sincronizadas depois, nunca perdidas
// nem falhando em silêncio. Hoje só a Lista de Mercado tem essa fila
// (lib/offlineQueue.ts); '/listas-compras' usa apenas cache de leitura — criar/
// renomear/arquivar/excluir lista ou item falha ali sem enfileirar nada, então
// fica de fora daqui até ganhar o mesmo suporte.
const ROTAS_OFFLINE = ['/dashboard', '/lista-mercado']

const ROTAS_FINANCAS = ['/financas', '/contas', '/receitas', '/investimentos', '/imovel', '/analise-comportamento']
const ROTAS_CARTAO   = ['/compras', '/assinaturas', '/parcelamentos', '/compras-previstas']
const ROTAS_LISTAS   = ['/wishlist', '/lista-mercado', '/listas-compras']
const ROTAS_RELATORIOS = ['/relatorios', '/analytics']
// União de tudo que hoje mora dentro do popover "Extras" no mobile.
const ROTAS_EXTRAS = [...ROTAS_LISTAS, ...ROTAS_RELATORIOS, '/chat', '/configuracoes']

// Sucesso some sozinho depois de um tempo — erro fica visível até o usuário
// dispensar ou visitar /importar, onde o painel completo assume.
const IMPORT_BAND_AUTO_HIDE_MS = 8000

const IMPORT_BAND_ESTILOS: Record<'running' | 'success' | 'error', string> = {
  running: 'bg-blue-50 border-blue-100 text-blue-600',
  success: 'bg-green-50 border-green-100 text-green-600',
  error: 'bg-red-50 border-red-100 text-red-600',
}

const IMPORT_BAND_TEXTOS: Record<'running' | 'success' | 'error', string> = {
  running: 'Importando dados…',
  success: 'Importação concluída',
  error: 'Falha na importação',
}

function rotaAtiva(pathname: string | null, rotas: readonly string[]) {
  if (!pathname) return false
  return rotas.some(r => pathname === r || pathname.startsWith(r + '/'))
}

// Um item de módulo pode ter query string (ex: /financas?tab=despesas) — o
// usePathname() do Next nunca inclui query string, então comparamos só o path.
function itemAtivo(pathname: string | null, item: NavModuleItem) {
  if (!pathname) return false
  const path = item.href.split('?')[0]
  return pathname === path || pathname.startsWith(path + '/')
}

// Módulos com múltiplos itens que viram dropdown na barra desktop.
const DESKTOP_GROUPS: NavModuleKey[] = ['financas', 'cartao', 'listas', 'relatorios']

// Módulos exibidos no popover "Extras" do mobile (tudo que não tem botão próprio).
const MOBILE_EXTRAS_GROUPS: NavModuleKey[] = ['listas', 'relatorios', 'ia', 'configuracoes']

// ── Sub-menus mobile (popovers flutuantes, abrem pra cima) ────────────────────

// Duração da saída animada dos popovers (.nav-popover-out em globals.css).
const MENU_EXIT_MS = 170

type MobileMenuKey = 'financas' | 'cartao' | 'extras'

// Cada popover ancora perto do botão que o abre; o transform-origin aponta
// para ele, então a animação parece "brotar" do botão.
const POPOVER_LAYOUT: Record<MobileMenuKey, { className: string; origin: string; width: string }> = {
  financas: { className: 'left-3',   origin: '25% 100%', width: 'w-60' },
  cartao:   { className: 'right-14', origin: '70% 100%', width: 'w-60' },
  extras:   { className: 'right-3',  origin: '88% 100%', width: 'w-64' },
}

function ModuleItemsList({
  items, onClose, pathname, startIndex = 0, animated = false,
}: {
  items: readonly NavModuleItem[]
  onClose: () => void
  pathname?: string | null
  /** Índice inicial da cascata de entrada (para seções seguintes no Extras). */
  startIndex?: number
  animated?: boolean
}) {
  return (
    <>
      {items.map((item, i) => {
        const { href, label, Icon, iconColor, iconBg } = item
        const ativo = pathname !== undefined && itemAtivo(pathname, item)
        return (
          <Link
            key={href}
            href={href}
            onClick={onClose}
            prefetch={true}
            aria-current={ativo ? 'page' : undefined}
            style={animated ? ({ '--i': startIndex + i } as React.CSSProperties) : undefined}
            className={`group flex items-center gap-3 px-3 py-2.5 rounded-2xl
                        transition-colors duration-150
                        focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary-400
                        ${animated ? 'nav-popover-item' : ''}
                        ${ativo
                          ? 'bg-primary-50 dark:bg-primary-900/30'
                          : 'hover:bg-gray-100/80 dark:hover:bg-gray-800 active:bg-gray-100 dark:active:bg-gray-700'}`}
          >
            <div className={`w-9 h-9 rounded-xl ${iconBg} flex items-center justify-center shrink-0
                             transition-transform duration-200 group-active:scale-90`}>
              <Icon className={`w-[18px] h-[18px] ${iconColor}`} strokeWidth={1.9} />
            </div>
            <span className={`flex-1 text-sm font-semibold leading-tight
                              ${ativo ? 'text-primary-700 dark:text-primary-300' : 'text-gray-700 dark:text-gray-200'}`}>
              {label}
            </span>
            {ativo
              ? <span className="w-1.5 h-1.5 rounded-full bg-primary-500 shrink-0" aria-hidden="true" />
              : <ChevronRight className="w-4 h-4 text-gray-300 dark:text-gray-600 shrink-0" aria-hidden="true" />}
          </Link>
        )
      })}
    </>
  )
}

// Extras agrupa tudo que não tem botão próprio no bottom nav — Listas &
// Desejos, Relatórios, IA e Configurações — com cabeçalho por seção, no
// mesmo espírito do que existia isolado em app/extras/page.tsx.
function MobileMenuPopover({
  menu, saindo, pathname, onClose,
}: {
  menu: MobileMenuKey
  saindo: boolean
  pathname: string | null
  onClose: () => void
}) {
  const layout = POPOVER_LAYOUT[menu]
  const grupos = (menu === 'extras' ? MOBILE_EXTRAS_GROUPS : [menu])
    .map(key => ({ key, mod: NAV_MODULES[key], items: NAV_MODULES[key].items.filter(i => !i.desktopOnly) }))
    .filter(g => g.items.length > 0)
  // Índice global de cada seção para a cascata continuar entre seções.
  const inicios = grupos.map((_, gi) => grupos.slice(0, gi).reduce((n, g) => n + g.items.length, 0))

  return (
    <div
      className={`fixed z-[51] ${layout.className} ${layout.width} ${saindo ? 'nav-popover-out' : 'nav-popover'}`}
      style={{ bottom: 'calc(76px + var(--safe-bottom))', transformOrigin: layout.origin }}
    >
      <div className="nav-glass rounded-[28px] p-1.5 max-h-[70vh] overflow-y-auto">
        {grupos.map(({ key, mod, items }, gi) => (
          <div key={key} className={gi > 0 ? 'mt-1 pt-1 border-t border-gray-100/80 dark:border-gray-800' : ''}>
            <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-gray-400 dark:text-gray-500 px-3 pt-2 pb-1.5">
              <mod.Icon className="w-3.5 h-3.5" strokeWidth={2} aria-hidden="true" />
              {mod.label}
            </p>
            <ModuleItemsList
              items={items}
              onClose={onClose}
              pathname={pathname}
              startIndex={inicios[gi]}
              animated
            />
          </div>
        ))}
      </div>
    </div>
  )
}

// ── Sub-menu desktop (dropdown ancorado no item da barra, abre pra baixo) ──────

function DesktopModuleDropdown({ items, onClose }: { items: readonly NavModuleItem[]; onClose: () => void }) {
  return (
    <div className="absolute left-0 top-full mt-1.5 z-[51] w-56">
      <div className="nav-glass rounded-2xl p-1.5 animate-in">
        <ModuleItemsList items={items} onClose={onClose} />
      </div>
    </div>
  )
}

// ── Nav item offline (ícone maior, label visível, centralizado) ───────────────

function OfflineNavItem({
  href, label, icon: Icon, isActive,
}: {
  href: string
  label: string
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>
  isActive: boolean
}) {
  function handleClick(e: React.MouseEvent<HTMLAnchorElement>) {
    // O App Router do Next.js intercepta cliques em <a> da mesma origem via
    // listener global no document, convertendo-os em navegação RSC (client-side).
    // Em modo offline o RSC fetch falha silenciosamente. Usar window.location
    // escapa do interceptor e força request.mode==='navigate', permitindo que
    // o service worker sirva a página do cache HTML pré-cacheado.
    e.preventDefault()
    window.location.href = href
  }

  return (
    <a
      href={href}
      onClick={handleClick}
      className="flex flex-col items-center justify-center gap-1 flex-1 py-2
                 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-400
                 focus-visible:ring-offset-1 rounded-xl"
      aria-current={isActive ? 'page' : undefined}
    >
      <span className={`flex items-center justify-center w-14 h-9 rounded-2xl transition-colors duration-200
                        ${isActive ? 'bg-primary-100' : ''}`}>
        <Icon
          className={`transition-colors duration-200 w-[24px] h-[24px]
                      ${isActive ? 'text-primary-600' : 'text-gray-400'}`}
          strokeWidth={isActive ? 2.5 : 1.8}
        />
      </span>
      <span className={`text-[11px] font-semibold transition-colors duration-200 leading-none
                        ${isActive ? 'text-primary-600' : 'text-gray-500'}`}>
        {label}
      </span>
    </a>
  )
}

// ── Nav item button (Finanças / Cartão / Extras) ──────────────────────────────

function MobileMenuButton({
  label, icon: Icon, isActive, onClick, ariaExpanded,
}: {
  label: string
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>
  isActive: boolean
  onClick: () => void
  ariaExpanded: boolean
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-expanded={ariaExpanded}
      className="flex flex-col items-center justify-center gap-0.5 flex-1 py-2
                 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-400
                 focus-visible:ring-offset-1 rounded-xl"
    >
      <span className={`flex items-center justify-center w-10 h-6 rounded-full transition-colors duration-200
                        ${isActive ? 'bg-primary-100' : ''}`}>
        <Icon
          className={`transition-colors duration-200 w-[20px] h-[20px]
                      ${isActive ? 'text-primary-600' : 'text-gray-400'}`}
          strokeWidth={isActive ? 2.5 : 1.8}
        />
      </span>
      <span className={`text-[10px] font-medium transition-colors duration-200 leading-none
                        ${isActive ? 'text-primary-600' : 'text-gray-400'}`}>
        {label}
      </span>
    </button>
  )
}

// ── Nav item link (Dashboard) ─────────────────────────────────────────────────

function MobileNavItem({
  href, label, icon: Icon, isActive,
}: {
  href: string
  label: string
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>
  isActive: boolean
}) {
  return (
    <Link
      href={href}
      className="flex flex-col items-center justify-center gap-0.5 flex-1 py-2
                 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-400
                 focus-visible:ring-offset-1 rounded-xl"
      aria-current={isActive ? 'page' : undefined}
    >
      <span className={`flex items-center justify-center w-10 h-6 rounded-full transition-colors duration-200
                        ${isActive ? 'bg-primary-100' : ''}`}>
        <Icon
          className={`transition-colors duration-200 w-[20px] h-[20px]
                      ${isActive ? 'text-primary-600' : 'text-gray-400'}`}
          strokeWidth={isActive ? 2.5 : 1.8}
        />
      </span>
      <span className={`text-[10px] font-medium transition-colors duration-200 leading-none
                        ${isActive ? 'text-primary-600' : 'text-gray-400'}`}>
        {label}
      </span>
    </Link>
  )
}

// ── Nav item link desktop (Dashboard / IA / Config) ───────────────────────────

function DesktopNavLink({
  href, label, icon: Icon, isActive,
}: {
  href: string
  label: string
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>
  isActive: boolean
}) {
  return (
    <Link
      href={href}
      className="flex flex-row items-center gap-1.5 px-3 py-1.5 rounded-xl flex-none
                 transition-colors duration-200
                 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-400 focus-visible:ring-offset-1"
      aria-current={isActive ? 'page' : undefined}
    >
      <Icon
        className={`w-4 h-4 transition-colors duration-200 ${isActive ? 'text-primary-600' : 'text-gray-500'}`}
        strokeWidth={isActive ? 2.5 : 1.8}
      />
      <span className={`text-[13px] font-medium leading-none transition-colors duration-200
                        ${isActive ? 'text-primary-600' : 'text-gray-600'}`}>
        {label}
      </span>
    </Link>
  )
}

// ── Botão de módulo desktop (abre dropdown) ───────────────────────────────────

function DesktopModuleButton({
  moduleKey, isActive, isOpen, onClick,
}: {
  moduleKey: NavModuleKey
  isActive: boolean
  isOpen: boolean
  onClick: () => void
}) {
  const mod = NAV_MODULES[moduleKey]
  return (
    <button
      type="button"
      onClick={onClick}
      aria-expanded={isOpen}
      className={`flex flex-row items-center gap-1.5 px-3 py-1.5 rounded-xl flex-none
                  transition-colors duration-200
                  focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-400 focus-visible:ring-offset-1`}
    >
      <mod.Icon
        className={`w-4 h-4 transition-colors duration-200 ${isActive || isOpen ? 'text-primary-600' : 'text-gray-500'}`}
        strokeWidth={isActive || isOpen ? 2.5 : 1.8}
      />
      <span className={`text-[13px] font-medium leading-none transition-colors duration-200
                        ${isActive || isOpen ? 'text-primary-600' : 'text-gray-600'}`}>
        {mod.label}
      </span>
      <ChevronDown
        className={`w-3 h-3 transition-transform duration-200 ${isActive || isOpen ? 'text-primary-600' : 'text-gray-400'} ${isOpen ? 'rotate-180' : ''}`}
        strokeWidth={2}
      />
    </button>
  )
}

// ── Main component ────────────────────────────────────────────────────────────

export default memo(function BottomNav() {
  const pathname = usePathname()
  const router   = useRouter()

  const [openMenu, setOpenMenu] = useState<MobileMenuKey | null>(null)
  const [menuSaindo, setMenuSaindo] = useState(false)
  const menuTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const fabRef = useRef<HTMLSpanElement>(null)
  const [fabAncora, setFabAncora] = useState<Ancora | null>(null)

  function alternarFab() {
    fecharMenuJa()
    setFabAncora(medirAncora(fabRef.current))
    setFabSheetOpen(p => !p)
  }
  const [openDesktopMenu, setOpenDesktopMenu] = useState<NavModuleKey | null>(null)
  const [fabSheetOpen, setFabSheetOpen] = useState(false)
  const { categorizando } = useCategorizacao()
  const { execucaoManual: execucaoImportacao } = useImportacaoScript()
  const isOnline = useOnline()

  // Faixa de status da importação: só aparece para execuções de fato disparadas pelo
  // botão da tela de importação (execucaoManual) — nunca para as detectadas de forma
  // passiva ao carregar o app, que incluem o gatilho automático do Apps Script.
  const statusImportacao = execucaoImportacao?.status
  const importExecKey = `${statusImportacao ?? ''}|${execucaoImportacao?.iniciadoEm ?? ''}|${execucaoImportacao?.finalizadoEm ?? ''}`
  const [importDispensado, setImportDispensado] = useState(false)
  const [ultimaImportExecKey, setUltimaImportExecKey] = useState(importExecKey)
  if (importExecKey !== ultimaImportExecKey) {
    setUltimaImportExecKey(importExecKey)
    setImportDispensado(false)
  }

  useEffect(() => {
    if (statusImportacao !== 'success') return
    const id = setTimeout(() => setImportDispensado(true), IMPORT_BAND_AUTO_HIDE_MS)
    return () => clearTimeout(id)
  }, [statusImportacao, execucaoImportacao?.finalizadoEm])

  const mostrarFaixaImportacao =
    pathname !== '/importar' &&
    !importDispensado &&
    (statusImportacao === 'running' || statusImportacao === 'success' || statusImportacao === 'error')

  // Fecha o popover na hora (troca de rota, offline, FAB) — sem animação de saída.
  const fecharMenuJa = useCallback(() => {
    if (menuTimerRef.current) {
      clearTimeout(menuTimerRef.current)
      menuTimerRef.current = null
    }
    setMenuSaindo(false)
    setOpenMenu(null)
  }, [])

  // Fecha o popover tocando a animação de saída antes de desmontar.
  const fecharMenu = useCallback(() => {
    if (menuTimerRef.current) return
    setMenuSaindo(true)
    menuTimerRef.current = setTimeout(() => {
      menuTimerRef.current = null
      setMenuSaindo(false)
      setOpenMenu(null)
    }, MENU_EXIT_MS)
  }, [])

  const alternarMenu = useCallback((menu: MobileMenuKey) => {
    if (openMenu === menu && !menuSaindo) {
      fecharMenu()
      return
    }
    fecharMenuJa()
    setOpenMenu(menu)
  }, [openMenu, menuSaindo, fecharMenu, fecharMenuJa])

  useEffect(() => () => {
    if (menuTimerRef.current) clearTimeout(menuTimerRef.current)
  }, [])

  // Prefetch rotas dos sub-menus assim que o usuário os abre —
  // antecipa o RSC fetch antes do tap no item, tornando a navegação mais rápida.
  useEffect(() => {
    if (!isOnline || !openMenu) return
    if (openMenu === 'extras') {
      MOBILE_EXTRAS_GROUPS.forEach(key => {
        NAV_MODULES[key].items.forEach(item => {
          if (!item.desktopOnly) router.prefetch(item.href)
        })
      })
    } else {
      NAV_MODULES[openMenu].items.forEach(item => router.prefetch(item.href))
    }
  }, [openMenu, isOnline, router])

  useEffect(() => {
    if (!isOnline || !openDesktopMenu) return
    NAV_MODULES[openDesktopMenu].items.forEach(item => router.prefetch(item.href))
  }, [openDesktopMenu, isOnline, router])

  // Fecha menus ao navegar para outra rota
  useEffect(() => {
    fecharMenuJa()
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOpenDesktopMenu(null)
    setFabSheetOpen(false)
  }, [pathname, fecharMenuJa])

  // Ao ficar offline: fecha menus abertos e redireciona para dashboard
  // se a rota atual não estiver disponível offline.
  // Usa window.location.href (não router.replace) para forçar navegação via SW cache —
  // router.replace faz fetch RSC que falha silenciosamente em modo offline.
  useEffect(() => {
    if (isOnline) return
    fecharMenuJa()
    setOpenDesktopMenu(null)
    setFabSheetOpen(false)
    if (pathname && !ROTAS_OFFLINE.some(r => pathname === r || pathname.startsWith(r + '/'))) {
      window.location.href = '/dashboard'
    }
  }, [isOnline, pathname, fecharMenuJa])

  const deveExibirMenu = pathname ? ROTAS_COM_MENU.some(r => pathname === r || pathname.startsWith(r + '/')) : false

  // A visibilidade da barra depende só da rota — nunca do estado da sessão.
  // Quem chega a uma rota do app já passou pelo guard de auth do proxy.ts, que
  // redireciona para /login quando não há sessão; repetir a checagem aqui só
  // criava um jeito a mais de a barra sumir. Enquanto a sessão não resolvesse
  // — e sempre que ela resolvesse como nula — a nav era omitida em todas as
  // telas. No PWA do iOS isso a fazia desaparecer por completo: num cold start
  // com token expirado o refresh do Supabase demora mais que o timeout local de
  // 800ms (o mesmo motivo que levou o proxy.ts a subir o dele de 3s para 8s), e
  // se ele falhar — blip de rede ao acordar do background — a sessão nunca
  // chega. Como o documento do PWA vive por dias, a barra não voltava mais.
  if (!deveExibirMenu) return null

  const isFinancasActive = rotaAtiva(pathname, ROTAS_FINANCAS)
  const isCartaoActive   = rotaAtiva(pathname, ROTAS_CARTAO)
  const isExtrasActive   = rotaAtiva(pathname, ROTAS_EXTRAS)

  return (
    <div
      data-bottom-nav="true"
      className="fixed bottom-0 left-0 right-0 z-[50]
                 lg:bottom-auto lg:top-0 lg:border-b lg:border-t-0"
    >
      {categorizando && isOnline && (
        <div className="flex items-center justify-center gap-1.5 bg-violet-50 border-b border-violet-100 py-1.5 text-xs text-violet-600 font-medium">
          <Sparkles className="w-3 h-3 animate-pulse" />
          Categorizando com IA…
        </div>
      )}

      {mostrarFaixaImportacao && statusImportacao && (
        <Link
          href="/importar"
          className={`flex items-center justify-center gap-1.5 border-b py-1.5 text-xs font-medium transition-colors ${IMPORT_BAND_ESTILOS[statusImportacao]}`}
        >
          {statusImportacao === 'running'
            ? <span className="w-3 h-3 shrink-0 rounded-full border-2 border-current border-t-transparent animate-spin" />
            : <FileSpreadsheet className="w-3 h-3 shrink-0" aria-hidden="true" />}
          {IMPORT_BAND_TEXTOS[statusImportacao]}
          {statusImportacao !== 'running' && (
            <button
              onClick={(e) => { e.preventDefault(); e.stopPropagation(); setImportDispensado(true) }}
              className="ml-0.5 opacity-60 hover:opacity-100 transition-opacity"
              aria-label="Dispensar aviso de importação"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </Link>
      )}

      {/* Indicador discreto de modo offline */}
      {!isOnline && (
        <div className="flex items-center justify-center gap-1.5 bg-amber-50 border-b border-amber-100 py-1 text-xs text-amber-700 font-medium">
          <WifiOff className="w-3 h-3" />
          Modo Offline
        </div>
      )}

      <nav aria-label="Navegação principal">
        {/* ── Mobile: offline — Dashboard + FAB simplificado + Lista Mercado ── */}
        {!isOnline ? (
          <div className="flex lg:hidden justify-around items-center h-16 px-1">
            <OfflineNavItem
              href="/dashboard"
              label="Dashboard"
              icon={LayoutDashboard}
              isActive={pathname === '/dashboard'}
            />

            {/* FAB offline: abre diretamente a lista de mercado */}
            <button
              type="button"
              aria-label={fabSheetOpen ? 'Fechar menu' : 'Adicionar à lista'}
              aria-expanded={fabSheetOpen}
              onClick={alternarFab}
              className="flex flex-col items-center justify-center flex-none -mt-5 group"
            >
              <span ref={fabRef} className={`w-14 h-14 rounded-full flex items-center justify-center
                                fab-premium
                                ${fabSheetOpen ? 'fab-premium-active' : ''}
                                focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-400 focus-visible:ring-offset-2`}>
                <Plus
                  className={`w-6 h-6 text-white transition-transform duration-300
                              ${fabSheetOpen ? 'rotate-45' : ''}`}
                  strokeWidth={2.5}
                />
              </span>
              <span className="text-[10px] font-medium text-gray-400 mt-0.5 leading-none">
                Adicionar
              </span>
            </button>

            <OfflineNavItem
              href="/lista-mercado"
              label="Lista Mercado"
              icon={ShoppingBasket}
              isActive={pathname ? pathname === '/lista-mercado' || pathname.startsWith('/lista-mercado/') : false}
            />
          </div>
        ) : (
          /* ── Mobile: online — 5 itens com FAB central ──────────────────── */
          <div className="flex lg:hidden justify-around items-center h-16 px-1">
            <MobileNavItem
              href="/dashboard"
              label="Dashboard"
              icon={LayoutDashboard}
              isActive={pathname === '/dashboard'}
            />

            <MobileMenuButton
              label="Finanças"
              icon={NAV_MODULES.financas.Icon}
              isActive={isFinancasActive || openMenu === 'financas'}
              ariaExpanded={openMenu === 'financas'}
              onClick={() => alternarMenu('financas')}
            />

            {/* FAB — central de lançamento rápido */}
            <button
              type="button"
              aria-label={fabSheetOpen ? 'Fechar menu' : 'Lançamento rápido'}
              aria-expanded={fabSheetOpen}
              onClick={alternarFab}
              className="flex flex-col items-center justify-center flex-none -mt-5 group"
            >
              <span ref={fabRef} className={`w-14 h-14 rounded-full flex items-center justify-center
                                fab-premium
                                ${fabSheetOpen ? 'fab-premium-active' : ''}
                                focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-400 focus-visible:ring-offset-2`}>
                <Plus
                  className={`w-6 h-6 text-white transition-transform duration-300
                              ${fabSheetOpen ? 'rotate-45' : ''}`}
                  strokeWidth={2.5}
                />
              </span>
              <span className="text-[10px] font-medium text-gray-400 mt-0.5 leading-none">
                Adicionar
              </span>
            </button>

            <MobileMenuButton
              label="Cartão"
              icon={NAV_MODULES.cartao.Icon}
              isActive={isCartaoActive || openMenu === 'cartao'}
              ariaExpanded={openMenu === 'cartao'}
              onClick={() => alternarMenu('cartao')}
            />

            <MobileMenuButton
              label="Extras"
              icon={MoreHorizontal}
              isActive={isExtrasActive || openMenu === 'extras'}
              ariaExpanded={openMenu === 'extras'}
              onClick={() => alternarMenu('extras')}
            />
          </div>
        )}

        {/* ── Desktop: barra superior agrupada em módulos ────────────────────── */}
        <div className="hidden lg:flex justify-start items-center h-14 px-4 gap-1">
          <DesktopNavLink
            href="/dashboard"
            label="Dashboard"
            icon={LayoutDashboard}
            isActive={pathname === '/dashboard'}
          />

          {DESKTOP_GROUPS.map((key) => {
            const mod = NAV_MODULES[key]
            const isOpen = openDesktopMenu === key
            const isActive = mod.items.some(item => itemAtivo(pathname, item))
            return (
              <div key={key} className={`relative ${isOpen ? 'z-10' : ''}`}>
                <DesktopModuleButton
                  moduleKey={key}
                  isActive={isActive}
                  isOpen={isOpen}
                  onClick={() => setOpenDesktopMenu(p => p === key ? null : key)}
                />
                {isOpen && (
                  <DesktopModuleDropdown
                    items={mod.items}
                    onClose={() => setOpenDesktopMenu(null)}
                  />
                )}
              </div>
            )
          })}

          <DesktopNavLink
            href="/chat"
            label="Fin"
            icon={NAV_MODULES.ia.Icon}
            isActive={pathname === '/chat'}
          />
          <DesktopNavLink
            href="/configuracoes"
            label="Config"
            icon={NAV_MODULES.configuracoes.Icon}
            isActive={pathname === '/configuracoes'}
          />
        </div>

        {/* ── Overlay para fechar dropdown desktop ao clicar fora ────────────── */}
        {openDesktopMenu && (
          <div
            className="hidden lg:block fixed inset-0 z-[49]"
            onClick={() => setOpenDesktopMenu(null)}
            aria-hidden="true"
          />
        )}

        {/* ── Menus flutuantes mobile via portal (apenas online) ─────────────── */}
        {isOnline && openMenu && (
          <ModalPortal>
            <div
              className={`fixed inset-0 z-[49] backdrop-blur-[3px] ${menuSaindo ? 'nav-overlay-out' : 'nav-overlay'}`}
              style={{ background: 'rgba(15, 23, 42, 0.28)' }}
              onClick={fecharMenu}
              aria-hidden="true"
            />
            <MobileMenuPopover
              key={openMenu}
              menu={openMenu}
              saindo={menuSaindo}
              pathname={pathname}
              onClose={fecharMenu}
            />
          </ModalPortal>
        )}

        {/* ── FAB Quick Launch Sheet (online: completo, offline: só mercado) ── */}
        {fabSheetOpen && (
          <FabQuickLaunchSheet anchor={fabAncora} anchorRef={fabRef} onClose={() => setFabSheetOpen(false)} />
        )}
      </nav>
    </div>
  )
})
