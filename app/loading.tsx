import RouteLoading from '@/components/RouteLoading'

// Aparece entre telas quando a rede demora: mesmo skeleton das rotas, para a
// troca não passar por uma tela diferente (o logo aqui parecia um piscar).
export default function Loading() {
  return <RouteLoading />
}
