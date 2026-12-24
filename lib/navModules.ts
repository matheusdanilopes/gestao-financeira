import type { ComponentType } from 'react'
import {
  Wallet, CreditCard, ListChecks, FileText, SlidersHorizontal,
  Receipt, TrendingUp, PiggyBank,
  ShoppingCart, RepeatIcon, Layers,
  Heart, ShoppingBasket, Crown,
  BarChart3, BookmarkPlus, Building2, LineChart, MessageCircle,
} from 'lucide-react'

type IconeNav = ComponentType<{ className?: string; strokeWidth?: number }>

export interface NavModuleItem {
  href: string
  label: string
  Icon: IconeNav
  /** Só aparece no dropdown desktop — ex: Analytics, pensado pra tela larga. */
  desktopOnly?: boolean
}

export interface NavModule {
  key: string
  label: string
  Icon: IconeNav
  items: NavModuleItem[]
}

const financas: NavModule = {
  key: 'financas',
  label: 'Finanças',
  Icon: Wallet,
  items: [
    { href: '/financas?tab=despesas', label: 'Despesas', Icon: Receipt },
    { href: '/financas?tab=receitas', label: 'Receitas', Icon: TrendingUp },
    { href: '/financas?tab=investimentos', label: 'Investimentos', Icon: PiggyBank },
    { href: '/imovel', label: 'Imóveis', Icon: Building2 },
    { href: '/analise-comportamento', label: 'Análise do Fin', Icon: LineChart },
  ],
}

const cartao: NavModule = {
  key: 'cartao',
  label: 'Cartão',
  Icon: CreditCard,
  items: [
    { href: '/compras', label: 'Compras', Icon: ShoppingCart },
    { href: '/assinaturas', label: 'Assinaturas', Icon: RepeatIcon },
    { href: '/parcelamentos', label: 'Parcelamentos', Icon: Layers },
    { href: '/compras-previstas', label: 'Compras previstas', Icon: BookmarkPlus },
  ],
}

const listas: NavModule = {
  key: 'listas',
  label: 'Listas & Desejos',
  Icon: ListChecks,
  items: [
    { href: '/wishlist', label: 'Wishlist', Icon: Heart },
    { href: '/lista-mercado', label: 'Mercado', Icon: ShoppingBasket },
    { href: '/listas-compras', label: 'Princesa', Icon: Crown },
  ],
}

const relatorios: NavModule = {
  key: 'relatorios',
  label: 'Relatórios',
  Icon: FileText,
  items: [
    { href: '/relatorios', label: 'Relatórios', Icon: FileText },
    { href: '/analytics', label: 'Analytics', Icon: BarChart3, desktopOnly: true },
  ],
}

// O robô do Fin mora só na conversa; nos menus ele é um ícone como os outros.
const ia: NavModule = {
  key: 'ia',
  label: 'Assistente',
  Icon: MessageCircle,
  items: [
    { href: '/chat', label: 'Fin', Icon: MessageCircle },
  ],
}

const configuracoes: NavModule = {
  key: 'configuracoes',
  label: 'Configurações',
  Icon: SlidersHorizontal,
  items: [
    { href: '/configuracoes', label: 'Configurações', Icon: SlidersHorizontal },
  ],
}

// Catálogo único de módulos de navegação, consumido tanto pelos popovers do
// bottom nav mobile quanto pelos dropdowns da barra superior desktop — evita
// que os dois divergam com o tempo.
export const NAV_MODULES = { financas, cartao, listas, relatorios, ia, configuracoes }

export type NavModuleKey = keyof typeof NAV_MODULES
