/* PWA: registro do service worker e detecção de app instalado */

export const SERVICE_WORKER_URL = '/sw.js'

/** true quando o app está aberto a partir do ícone instalado (não dentro do navegador) */
export function isStandalone(): boolean {
  if (typeof window === 'undefined') return false
  const nav = window.navigator as Navigator & { standalone?: boolean }
  return window.matchMedia('(display-mode: standalone)').matches || nav.standalone === true
}

/**
 * Registra o service worker que deixa o app funcionar com internet ruim
 * e depois de instalado no celular. Falha em silêncio: sem ele o sistema
 * continua funcionando online normalmente.
 */
export function registerServiceWorker(): void {
  if (typeof window === 'undefined') return
  if (!('serviceWorker' in navigator)) return
  // Em desenvolvimento o cache atrapalha o preview; só registra no build.
  if (import.meta.env.DEV) return

  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register(SERVICE_WORKER_URL, { scope: '/', updateViaCache: 'none' })
      .catch(() => {
        /* sem service worker o app segue funcionando, apenas sem cache offline */
      })
  })
}
