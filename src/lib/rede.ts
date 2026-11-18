/**
 * Diferencia "o servidor recusou" (token inválido, sem permissão) de
 * "não deu para falar com o servidor" (sem internet, rede caindo, servidor fora).
 *
 * Isso decide coisas opostas:
 *  - no primeiro caso a sessão deve cair e a pessoa vai para o login;
 *  - no segundo a pessoa continua logada e o app deve usar a cópia local.
 *
 * Confundir os dois foi o que fez o técnico ser expulso do app justamente
 * quando estava sem sinal (18/11/2026).
 */
export function ehFalhaDeRede(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true
  if (err instanceof TypeError) return true // fetch rejeitado por falta de conexão

  const status = (err as { status?: number })?.status
  if (status === 0 || status === undefined) return true
  // 401/403 = credencial/permissão recusada; 5xx = servidor com problema.
  return status >= 500
}
