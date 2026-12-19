import type { StatusExecucaoScript } from '@/components/ImportacaoScriptProvider'

// Classificação única do resultado de uma execução do Google Apps Script — usada
// pelo card de /importar e pelo acionamento rápido do dashboard, para que os dois
// falem a mesma língua.

export type CenarioScript =
  | 'sucesso-total'
  | 'sucesso-parcial'
  | 'nada-para-importar'
  | 'email-sem-anexo'
  | 'erro'
  | 'generico'

export type TomCenario = 'sucesso' | 'neutro' | 'aviso' | 'erro'

export interface ResultadoScript {
  cenario: CenarioScript
  tom: TomCenario
  /** Título curto (cabe num chip). */
  titulo: string
  /** Frase explicando o que aconteceu. */
  descricao: string
}

function plural(n: number, singular: string, pluralTxt: string): string {
  return `${n} ${n === 1 ? singular : pluralTxt}`
}

export function classificarCenarioScript(execucao: StatusExecucaoScript): ResultadoScript {
  if (execucao.status === 'error') {
    return {
      cenario: 'erro',
      tom: 'erro',
      titulo: 'Falha na importação',
      descricao: execucao.erro || 'O Google Apps Script terminou com erro, sem detalhes.',
    }
  }

  const resumo = execucao.resumo
  if (!resumo) {
    return {
      cenario: 'generico',
      tom: 'sucesso',
      titulo: 'Importação concluída',
      descricao: execucao.mensagem || 'O Google Apps Script terminou sem erros.',
    }
  }

  if (!resumo.arquivoEncontrado) {
    return resumo.emailsEncontrados === 0
      ? {
          cenario: 'nada-para-importar',
          tom: 'neutro',
          titulo: 'Tudo em dia',
          descricao: 'Nenhum e-mail novo com fatura para importar.',
        }
      : {
          cenario: 'email-sem-anexo',
          tom: 'aviso',
          titulo: 'CSV não encontrado',
          descricao: `${plural(resumo.emailsEncontrados, 'e-mail encontrado', 'e-mails encontrados')}, mas sem anexo CSV.`,
        }
  }

  if (resumo.sucessoGeral) {
    return {
      cenario: 'sucesso-total',
      tom: 'sucesso',
      titulo: 'Importação concluída',
      descricao: `${plural(resumo.arquivosEnviadosComSucesso, 'arquivo importado', 'arquivos importados')} com sucesso.`,
    }
  }

  const total = resumo.totalArquivosCsv || resumo.arquivosEnviadosComSucesso + resumo.arquivosComFalha
  return {
    cenario: 'sucesso-parcial',
    tom: 'aviso',
    titulo: 'Importação parcial',
    descricao: `${resumo.arquivosEnviadosComSucesso} de ${plural(total, 'arquivo importado', 'arquivos importados')} — ${plural(resumo.arquivosComFalha, 'falhou', 'falharam')}.`,
  }
}

/** "1m 05s" / "12s" a partir de dois instantes (ms). */
export function formatarDuracao(inicioMs: number, fimMs: number): string {
  const segundos = Math.max(0, Math.floor((fimMs - inicioMs) / 1000))
  if (segundos < 60) return `${segundos}s`
  const minutos = Math.floor(segundos / 60)
  return `${minutos}m ${String(segundos % 60).padStart(2, '0')}s`
}

export function parseInstante(iso: string | null | undefined): number | null {
  if (!iso) return null
  const t = new Date(iso).getTime()
  return Number.isNaN(t) ? null : t
}
