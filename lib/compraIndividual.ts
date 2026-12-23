import type { SupabaseClient } from '@supabase/supabase-js'
import { extrairParcela, processarTransacoesJSON, TransacaoNubank } from '@/lib/csvparser'
import { normalizarTexto, parseCategoriasConfig } from '@/lib/categorias'
import { aplicarResponsavelDeParcelaAnterior, conciliarEstornosLote, inserirRegistro } from '@/lib/conciliacao'
import { corrigirFaturaPeloFechamentoReal } from '@/lib/faturaVirada'
import { descricoesParecidas } from '@/lib/descricaoSimilaridade'

// Registro de UMA compra (POST /api/compras). Usa o mesmo parser, hash e cálculo de
// fatura das importações, para que o extrato importado depois reconheça a compra.
//
// A regra de duplicata é mais estrita que a da importação (lib/conciliacao.ts): só o
// mesmo dia conta e nada já gravado é alterado. Um arquivo mostra o período inteiro e
// permite casar por data próxima; uma compra avulsa não — o café de ontem e o de hoje,
// com o mesmo valor, são duas compras.

export const CARTOES = ['nubank', 'cartao1', 'cartao2'] as const
export const RESPONSAVEIS = ['Matheus', 'Jeniffer', 'Conjunto'] as const
type Cartao = typeof CARTOES[number]
type Responsavel = typeof RESPONSAVEIS[number]

const CAMPOS = [
  'descricao', 'valor', 'data', 'cartao', 'responsavel', 'categoria',
  'parcela_atual', 'total_parcelas', 'ocorrencia', 'estorno',
]
const TOLERANCIA_VALOR = 0.05
const VALOR_MAXIMO = 9_999_999.99
const DESCRICAO_MAXIMA = 200
const OCORRENCIA_MAXIMA = 20
// No banco a coluna se chama `data`; o app a trata como data_compra.
const COLUNAS_COMPRA =
  'id, descricao, valor, data_compra:data, cartao, responsavel, categoria, projeto_fatura, parcela_atual, total_parcelas'

export interface CompraEntrada {
  descricao: string
  valor: number
  data: string
  cartao: Cartao
  responsavel?: Responsavel
  categoria?: string
  parcela?: { atual: number; total: number }
  /** 1 = primeira compra igual do dia; 2 = segunda etc. */
  ocorrencia: number
  /** Devolução: `valor` continua positivo; a gravação usa o fluxo de estornos da importação. */
  estorno: boolean
}

export interface ErroCampo { campo: string; mensagem: string }

export type Validacao = { ok: true; compra: CompraEntrada } | { ok: false; erros: ErroCampo[] }

interface CompraGravada {
  id: string
  descricao: string
  valor: number
  data_compra: string
  cartao: string
  responsavel: string | null
  categoria: string | null
  projeto_fatura: string
  parcela_atual: number | null
  total_parcelas: number | null
}

export type ResultadoRegistro =
  | {
      situacao: 'registrada' | 'ja_registrada'
      compra: CompraGravada
      item: TransacaoNubank
      /** Só em estornos: se a compra original foi encontrada e marcada como estornada. */
      estorno?: { aplicado: boolean }
    }
  | { situacao: 'ocorrencia_invalida'; existentes: number }
  | { situacao: 'categoria_invalida'; categorias: string[] }

/** Data de hoje no Brasil ('yyyy-MM-dd') — o servidor roda em UTC. */
export function hojeBrasil(agora: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(agora)
}

/** Número ou texto ('45.90', '45,90', 'R$ 1.234,56'). Formatos ambíguos ('1.234') são recusados. */
function lerValor(bruto: unknown): number | null {
  let valor: number
  if (typeof bruto === 'number') {
    valor = bruto
  } else if (typeof bruto === 'string') {
    const texto = bruto.replace(/^\s*R\$/i, '').trim()
    if (/^\d+([.,]\d{1,2})?$/.test(texto)) valor = Number(texto.replace(',', '.'))
    else if (/^\d{1,3}(\.\d{3})+,\d{1,2}$/.test(texto)) valor = Number(texto.replace(/\./g, '').replace(',', '.'))
    else return null
  } else {
    return null
  }
  if (!Number.isFinite(valor) || valor <= 0 || valor > VALOR_MAXIMO) return null
  const centavos = Math.round(valor * 100)
  return centavos > 0 && Math.abs(valor * 100 - centavos) < 1e-4 ? centavos / 100 : null
}

function lerData(bruto: unknown): string | null {
  if (typeof bruto !== 'string') return null
  const br = bruto.trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/)
  const iso = br ? `${br[3]}-${br[2]}-${br[1]}` : bruto.trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null
  const data = new Date(iso + 'T00:00:00Z')
  // O segundo teste recusa datas que o JS "corrige" sozinho (30/02 → 02/03).
  return !Number.isNaN(data.getTime()) && data.toISOString().slice(0, 10) === iso ? iso : null
}

const inteiroEntre = (v: unknown, min: number, max: number): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max

export function validarCompra(corpo: unknown, hoje: string = hojeBrasil()): Validacao {
  if (!corpo || typeof corpo !== 'object' || Array.isArray(corpo)) {
    return { ok: false, erros: [{ campo: 'body', mensagem: 'Envie um objeto JSON com uma única compra.' }] }
  }
  const b = corpo as Record<string, unknown>
  const erros: ErroCampo[] = []
  const erro = (campo: string, mensagem: string) => { erros.push({ campo, mensagem }) }
  const informado = (campo: string) => b[campo] !== undefined && b[campo] !== null

  for (const campo of Object.keys(b)) {
    if (!CAMPOS.includes(campo)) erro(campo, `Campo desconhecido. Aceitos: ${CAMPOS.join(', ')}.`)
  }

  let descricao = typeof b.descricao === 'string'
    ? b.descricao.replace(/[\x00-\x1F\x7F]+/g, ' ').replace(/\s+/g, ' ').trim()
    : ''
  if (!descricao) erro('descricao', 'Obrigatória: texto não vazio.')
  else if (descricao.length > DESCRICAO_MAXIMA) erro('descricao', `Máximo de ${DESCRICAO_MAXIMA} caracteres.`)

  const valor = lerValor(b.valor)
  if (valor === null) erro('valor', 'Obrigatório: maior que zero, com até 2 casas decimais (ex.: 45.90 ou "45,90").')

  const data = informado('data') ? lerData(b.data) : hoje
  if (data === null) erro('data', 'Data inválida. Use AAAA-MM-DD ou DD/MM/AAAA.')
  else if (data > hoje) erro('data', 'A data não pode ser futura.')

  const cartao = informado('cartao') ? b.cartao : 'nubank'
  if (!CARTOES.includes(cartao as Cartao)) erro('cartao', `Use um de: ${CARTOES.join(', ')}.`)

  const responsavel = informado('responsavel') ? b.responsavel : undefined
  if (responsavel !== undefined && !RESPONSAVEIS.includes(responsavel as Responsavel)) {
    erro('responsavel', `Use um de: ${RESPONSAVEIS.join(', ')}.`)
  }

  const categoria = informado('categoria') ? b.categoria : undefined
  if (categoria !== undefined && (typeof categoria !== 'string' || !categoria.trim())) {
    erro('categoria', 'Deve ser um texto não vazio.')
  }

  const ocorrencia = informado('ocorrencia') ? b.ocorrencia : 1
  if (!inteiroEntre(ocorrencia, 1, OCORRENCIA_MAXIMA)) {
    erro('ocorrencia', `Deve ser um inteiro de 1 a ${OCORRENCIA_MAXIMA}.`)
  }

  let parcela = extrairParcela(descricao) ?? undefined
  if (informado('parcela_atual') || informado('total_parcelas')) {
    const { parcela_atual: atual, total_parcelas: total } = b
    if (!inteiroEntre(total, 2, 99) || !inteiroEntre(atual, 1, total)) {
      erro('parcela_atual', 'Informe parcela_atual e total_parcelas juntos: inteiros, com total de 2 a 99 e atual de 1 até o total.')
    } else if (parcela && (parcela.atual !== atual || parcela.total !== total)) {
      erro('parcela_atual', `Diverge da parcela na descrição (${parcela.atual}/${parcela.total}).`)
    } else if (!parcela) {
      parcela = { atual, total }
      // Mesmo formato do extrato do NuBank, para o arquivo importado depois reconhecer a compra.
      descricao = `${descricao} - Parcela ${atual}/${total}`
    }
  }

  const estorno = informado('estorno') ? b.estorno : false
  if (estorno !== true && estorno !== false && estorno !== 'true' && estorno !== 'false') {
    erro('estorno', 'Deve ser true ou false.')
  }
  const ehEstorno = estorno === true || estorno === 'true'
  if (ehEstorno) {
    if (parcela) erro('estorno', 'Estorno não aceita parcela.')
    if (categoria !== undefined) erro('categoria', 'Estorno não aceita categoria.')
    if (ocorrencia !== 1) erro('ocorrencia', 'Estorno não aceita ocorrência.')
    // Formato do extrato, para a importação posterior reconhecer o mesmo estorno.
    if (descricao && !/^estorno\b/i.test(descricao)) descricao = `Estorno de "${descricao.replace(/"/g, '')}"`
  }

  if (erros.length > 0) return { ok: false, erros }
  return {
    ok: true,
    compra: {
      descricao,
      valor: valor!,
      data: data!,
      cartao: cartao as Cartao,
      responsavel: responsavel as Responsavel | undefined,
      categoria: (categoria as string | undefined)?.trim(),
      parcela,
      ocorrencia: ocorrencia as number,
      estorno: ehEstorno,
    },
  }
}

export async function registrarCompra(supabase: SupabaseClient, compra: CompraEntrada): Promise<ResultadoRegistro> {
  const { data: configs, error: erroConfigs } = await supabase.from('configuracoes').select('chave, valor')
  // Sem as configurações a fatura sairia errada: melhor falhar do que gravar no mês errado.
  if (erroConfigs) throw new Error('Erro ao ler configurações: ' + erroConfigs.message)
  const config = (chave: string): string | undefined =>
    ((configs ?? []) as Array<{ chave: string; valor: string }>).find(c => c.chave === chave)?.valor

  let categoria: string | undefined
  if (compra.categoria) {
    const categorias = parseCategoriasConfig(config('categorias_compras'))
    categoria = categorias.find(c => normalizarTexto(c) === normalizarTexto(compra.categoria!))
    if (!categoria) return { situacao: 'categoria_invalida', categorias }
  }

  const diaVencimento = parseInt(config(`dia_vencimento_${compra.cartao}`) ?? config('dia_vencimento') ?? '10')
  const ajuste = parseInt(config(`ajuste_fechamento_${compra.cartao}`) ?? config('ajuste_fechamento') ?? '0')

  // N linhas iguais → a última recebe o hash da N-ésima ocorrência, como num extrato.
  const linha = { date: compra.data, title: compra.descricao, amount: compra.estorno ? -compra.valor : compra.valor }
  const item = processarTransacoesJSON(
    Array.from({ length: compra.ocorrencia }, () => linha),
    diaVencimento, ajuste, compra.cartao, compra.responsavel,
  )[compra.ocorrencia - 1]

  if (compra.estorno) return registrarEstorno(supabase, compra, item)

  const buscarPorHash = async (): Promise<CompraGravada | null> => {
    const { data, error } = await supabase
      .from('transacoes_nubank').select(COLUNAS_COMPRA).eq('hash_linha', item.hash_linha).maybeSingle()
    if (error) throw new Error('Erro ao buscar compra: ' + error.message)
    return data as CompraGravada | null
  }

  const jaGravada = await buscarPorHash()
  if (jaGravada) return { situacao: 'ja_registrada', compra: jaGravada, item }

  // Mesma compra já importada com o título ligeiramente diferente.
  const { data: doDia, error: erroDia } = await supabase
    .from('transacoes_nubank')
    .select(COLUNAS_COMPRA)
    .eq('cartao', compra.cartao)
    .eq('data', compra.data)
    .eq('is_estorno', false)
  if (erroDia) throw new Error('Erro ao verificar duplicatas: ' + erroDia.message)
  const iguais = ((doDia ?? []) as CompraGravada[]).filter(r =>
    Math.abs(Number(r.valor) - compra.valor) <= TOLERANCIA_VALOR + 1e-9 && descricoesParecidas(r.descricao, compra.descricao)
  )
  if (iguais.length >= compra.ocorrencia) {
    return { situacao: 'ja_registrada', compra: iguais[compra.ocorrencia - 1], item }
  }
  if (iguais.length < compra.ocorrencia - 1) return { situacao: 'ocorrencia_invalida', existentes: iguais.length }

  await Promise.all([
    corrigirFaturaPeloFechamentoReal(supabase, [item], compra.cartao),
    aplicarResponsavelDeParcelaAnterior(supabase, [item]),
  ])
  // Responsável informado vale mais que o herdado da parcela anterior.
  if (compra.responsavel) item.responsavel = compra.responsavel

  const { occurrence_index: _oi, ...base } = item
  const { ok } = await inserirRegistro(supabase, {
    ...base,
    status: 'PENDENTE',
    ...(categoria ? { categoria, categoria_origem: 'MANUAL', categoria_confianca: 1 } : {}),
  })
  const gravada = await buscarPorHash()
  if (!gravada) throw new Error('Compra não encontrada após a gravação.')
  // ok=false: outra requisição igual gravou primeiro (hash_linha é único no banco).
  return { situacao: ok ? 'registrada' : 'ja_registrada', compra: gravada, item }
}

async function registrarEstorno(
  supabase: SupabaseClient,
  compra: CompraEntrada,
  item: TransacaoNubank,
): Promise<ResultadoRegistro> {
  await corrigirFaturaPeloFechamentoReal(supabase, [item], compra.cartao)
  const [resultado] = await conciliarEstornosLote(supabase, [item])

  const id = resultado.transacaoId ?? resultado.registroConflitante?.id
  const busca = supabase.from('transacoes_nubank').select(COLUNAS_COMPRA)
  const { data, error } = await (id ? busca.eq('id', id) : busca.eq('hash_linha', item.hash_linha)).maybeSingle()
  if (error || !data) throw new Error('Estorno não encontrado após a gravação.' + (error ? ' ' + error.message : ''))

  return {
    situacao: resultado.acao === 'ignorado' ? 'ja_registrada' : 'registrada',
    compra: data as CompraGravada,
    item,
    estorno: { aplicado: resultado.acao === 'aplicado' },
  }
}
