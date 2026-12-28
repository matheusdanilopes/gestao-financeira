import { formatBRL } from './format'

/** Dados da compra gravada usados no aviso de compra avulsa (POST /api/compras). */
export interface CompraNotificada {
  id: string
  descricao: string
  valor: number
  /** 'yyyy-MM-dd' */
  data_compra: string
  responsavel: string | null
  categoria: string | null
  /** 'yyyy-MM-dd' */
  projeto_fatura: string
}

/**
 * Conteúdo do aviso de UMA compra registrada via API: diz qual foi a compra, em vez
 * do "1 nova compra foi importada" das importações de arquivo.
 */
export function montarNotificacaoCompra(compra: CompraNotificada, nomeCartao: string, ts: number) {
  const [, mes, dia] = compra.data_compra.split('-')
  const [anoFatura, mesFatura] = compra.projeto_fatura.split('-')
  const params = new URLSearchParams({
    ts: String(ts),
    mes: `${anoFatura}-${mesFatura}`,
    highlight: compra.id,
  })

  return {
    title: `Nova compra: ${compra.descricao}`,
    body: [
      // Number(): colunas numeric podem chegar do banco como texto.
      `${formatBRL(Number(compra.valor))} no ${nomeCartao} em ${dia}/${mes}`,
      [compra.responsavel, compra.categoria, `Fatura ${mesFatura}/${anoFatura}`].filter(Boolean).join(' · '),
    ].join('\n'),
    url: `/compras?${params}`,
    // Uma tag por compra: duas compras seguidas não se substituem na bandeja. O prefixo
    // mantém o fechamento automático das importações de sucesso (public/sw.js).
    tag: `importacao-sucesso-compra-${compra.id}`,
  }
}
