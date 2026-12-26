import type { Viewport } from 'next'

// Barra de status do celular na cor do topo azul do Dashboard.
export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#1e40af' },
    { media: '(prefers-color-scheme: dark)',  color: '#172554' },
  ],
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return children
}
