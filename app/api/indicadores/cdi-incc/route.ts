import { NextResponse } from 'next/server'
import { buscarComparativoCdiIncc } from '@/lib/indicadores/cdiInccServer'
import { MESES_HISTORICO_GRAFICO } from '@/lib/indicadores/cdiIncc'

// Gráfico CDI × INCC-M do Resumo (até 5 anos). Dados públicos do Banco Central (sem dados
// do usuário), como /api/mercado. Os índices são mensais: cache de 6 h na CDN.
export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    // 5 anos de uma vez: o seletor de período do card só recorta no aparelho.
    const comparativo = await buscarComparativoCdiIncc(MESES_HISTORICO_GRAFICO)
    return NextResponse.json(
      { ...comparativo, atualizadoEm: new Date().toISOString() },
      { headers: { 'Cache-Control': 'public, s-maxage=21600, stale-while-revalidate=86400' } }
    )
  } catch (err) {
    const motivo = err instanceof Error ? err.message : 'falha'
    return NextResponse.json({ error: 'Não foi possível consultar o Banco Central', motivo }, { status: 502 })
  }
}
