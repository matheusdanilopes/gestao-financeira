/**
 * Confere se uma requisição veio mesmo da Alexa. O endpoint é público e grava
 * nas listas com a service role: sem isto, qualquer um poderia chamá-lo.
 *
 * Regras da Amazon para skills hospedadas em serviço próprio: URL do
 * certificado no endereço esperado, cadeia válida até uma CA confiável, emitida
 * para echo-api.amazon.com, assinatura SHA-256 do corpo bruto e horário a no
 * máximo 150 s do relógio do servidor.
 */

import { X509Certificate, verify } from 'node:crypto'
import { rootCertificates } from 'node:tls'

const DOMINIO = 'echo-api.amazon.com'
const TOLERANCIA_MS = 150_000
const MAX_CERTIFICADOS = 10

/** URL normalizada do certificado, ou null se não for a da Alexa. */
export function urlCertificadoValida(bruta: string | null): string | null {
  if (!bruta) return null
  let url: URL
  try {
    url = new URL(bruta)
  } catch {
    return null
  }
  url.pathname = url.pathname.replace(/\/{2,}/g, '/')
  url.hash = ''
  const ok =
    url.protocol === 'https:' &&
    url.hostname === 's3.amazonaws.com' &&
    url.port === '' && // a porta 443 explícita já vira ''
    !url.username && !url.password &&
    url.pathname.startsWith('/echo.api/')
  return ok ? url.toString() : null
}

function dentroDaValidade(c: X509Certificate, agora: number): boolean {
  return Date.parse(c.validFrom) <= agora && agora <= Date.parse(c.validTo)
}

function emitidoPor(c: X509Certificate, emissor: X509Certificate): boolean {
  return emissor.ca && c.checkIssued(emissor) && c.verify(emissor.publicKey)
}

/** Certificado da Alexa (o primeiro do PEM), se a cadeia chega a uma raiz confiável. */
export function certificadoConfiavel(
  pem: string,
  agora = Date.now(),
  raizes: readonly string[] = rootCertificates
): X509Certificate | null {
  const blocos = pem.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g) ?? []
  if (!blocos.length || blocos.length > MAX_CERTIFICADOS) return null
  try {
    const cadeia = blocos.map(b => new X509Certificate(b))
    if (!cadeia[0].checkHost(DOMINIO, { subject: 'never' })) return null

    const confiaveis = raizes.map(r => new X509Certificate(r))
    for (let i = 0; i < cadeia.length; i++) {
      if (!dentroDaValidade(cadeia[i], agora)) return null
      if (confiaveis.some(r => dentroDaValidade(r, agora) && emitidoPor(cadeia[i], r))) return cadeia[0]
      if (!cadeia[i + 1] || !emitidoPor(cadeia[i], cadeia[i + 1])) return null
    }
  } catch {
    // PEM corrompido
  }
  return null
}

export function horarioValido(timestamp: unknown, agora = Date.now()): boolean {
  if (typeof timestamp !== 'string') return false
  const t = Date.parse(timestamp)
  return Number.isFinite(t) && Math.abs(agora - t) <= TOLERANCIA_MS
}

/** Último PEM baixado: a Amazon usa o mesmo por meses. A cadeia é reconferida a cada uso. */
let cache: { url: string; pem: string } | null = null

async function baixarPem(url: string): Promise<string> {
  if (cache?.url === url) return cache.pem
  const res = await fetch(url, { redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(3000) })
  if (!res.ok) throw new Error(`certificado da Alexa: HTTP ${res.status}`)
  return res.text()
}

export async function assinaturaValida(
  headers: Headers,
  corpo: Buffer,
  opcoes: { agora?: number; raizes?: readonly string[] } = {}
): Promise<boolean> {
  const url = urlCertificadoValida(headers.get('signaturecertchainurl'))
  const assinatura = headers.get('signature-256')
  if (!url || !assinatura) return false
  try {
    const pem = await baixarPem(url)
    const cert = certificadoConfiavel(pem, opcoes.agora, opcoes.raizes)
    if (!cert) return false
    cache = { url, pem }
    return verify('RSA-SHA256', corpo, cert.publicKey, Buffer.from(assinatura, 'base64'))
  } catch (err) {
    console.error('[alexa] assinatura:', err instanceof Error ? err.message : err)
    return false
  }
}
