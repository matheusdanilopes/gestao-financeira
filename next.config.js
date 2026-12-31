/** @type {import('next').NextConfig} */
const nextConfig = {
  images: { unoptimized: true },

  compiler: {
    removeConsole: process.env.NODE_ENV === 'production'
      ? { exclude: ['error', 'warn'] }
      : false,
  },

  experimental: {
    // <ViewTransition> nas trocas de rota (components/TransicaoTela.tsx)
    viewTransition: true,
    // Tree-shakes heavy icon/date libraries — reduz bundle inicial significativamente
    optimizePackageImports: ['lucide-react', 'date-fns', 'chart.js', 'react-chartjs-2'],
    // Scroll restoration via Next.js App Router
    scrollRestoration: true,
  },
}

module.exports = nextConfig
