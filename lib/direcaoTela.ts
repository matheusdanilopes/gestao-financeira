import { NAV_MODULES } from './navModules'

export type DirecaoTela = 'avancar' | 'voltar'

// Mesma ordem em que os destinos aparecem na barra e nos menus.
const ORDEM = [
  '/dashboard',
  ...Object.values(NAV_MODULES).flatMap(m => m.items.map(i => i.href.split('?')[0])),
]

function posicao(rota: string): number {
  const i = ORDEM.findIndex(r => rota === r || rota.startsWith(r + '/'))
  return i === -1 ? ORDEM.length : i
}

/**
 * Lado de onde a nova tela entra: detalhe → lista volta; entre telas do menu,
 * vale a ordem da navegação (destino à esquerda entra pela esquerda).
 */
export function direcaoTela(de: string, para: string): DirecaoTela {
  if (para.startsWith(de + '/')) return 'avancar'
  if (de.startsWith(para + '/')) return 'voltar'
  return posicao(para) < posicao(de) ? 'voltar' : 'avancar'
}
