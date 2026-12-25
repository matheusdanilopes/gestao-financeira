import { normalizarDescricaoParaHash } from '@/lib/csvparser'

/**
 * O NuBank descreve o mesmo IOF de dois jeitos: 'IOF de compra internacional' com a
 * fatura aberta e 'IOF de "Loja"' depois que ela fecha.
 */
const IOF_GENERICO = 'iof de compra internacional'

const ehGenerico = (descricao: string) => normalizarDescricaoParaHash(descricao) === IOF_GENERICO
const ehEspecifico = (descricao: string) => /^iof de ".+"/.test(normalizarDescricaoParaHash(descricao))

/** Um é o nome genérico e o outro o específico: podem ser a mesma cobrança (conferir valor e data). */
export function iofComNomeTrocado(a: string, b: string): boolean {
  return (ehGenerico(a) && ehEspecifico(b)) || (ehEspecifico(a) && ehGenerico(b))
}

/** `nova` traz a loja que falta em `gravada`. */
export function iofGanhouLoja(gravada: string, nova: string): boolean {
  return ehGenerico(gravada) && ehEspecifico(nova)
}
