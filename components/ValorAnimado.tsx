'use client'

import { formatBRL } from '@/lib/format'
import { useCountUp } from '@/lib/useCountUp'

/** Valor em reais que conta a partir de zero ao aparecer e do anterior ao mudar. */
export default function ValorAnimado({ valor }: { valor: number }) {
  return <>{formatBRL(useCountUp(valor, 700, 0))}</>
}
