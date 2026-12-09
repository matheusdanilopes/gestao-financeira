import { NextResponse } from 'next/server'
import { buscarComparativoCdiIncc } from '@/lib/indicadores/cdiInccServer'

// Gráfico CDI × INCC-M do Resumo. Dados públicos do Banco Central (sem dados
// do usuário), como /api/mercado. Os índices são mensais: cache de 6 h na CDN.
export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const comparativo = await buscarComparativoCdiIncc()
    return NextResponse.json(
      { ...comparativo, atualizadoEm: new Date().toISOString() },
      { headers: { 'Cache-Control': 'public, s-maxage=21600, stale-while-revalidate=86400' } }
    )
  } catch (err) {
    const motivo = err instanceof Error ? err.message : 'falha'
    return NextResponse.json({ error: 'Não foi possível consultar o Banco Central', motivo }, { status: 502 })
  }
}
