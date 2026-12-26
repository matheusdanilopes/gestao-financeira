export interface OpcaoSelect { value: string; label: string }

const normalizar = (s: string) =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase()

/** Opções cujo texto contém todos os termos digitados, sem diferenciar acento ou maiúscula. */
export function filtrarOpcoes<T extends { label: string }>(opcoes: T[], texto: string): T[] {
  const termos = normalizar(texto).split(/\s+/).filter(Boolean)
  if (termos.length === 0) return opcoes
  return opcoes.filter(o => {
    const label = normalizar(o.label)
    return termos.every(t => label.includes(t))
  })
}
