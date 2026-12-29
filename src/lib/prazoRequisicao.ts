export const PRAZO_LEITURA = 30_000
export const PRAZO_GRAVACAO = 75_000

export async function comPrazo<T>(
  executar: (signal: AbortSignal) => Promise<T>,
  prazo = PRAZO_LEITURA,
): Promise<T> {
  const controle = new AbortController()
  const timer = setTimeout(() => {
    controle.abort(new DOMException('A resposta demorou mais que o esperado.', 'TimeoutError'))
  }, prazo)
  try {
    return await executar(controle.signal)
  } finally {
    clearTimeout(timer)
  }
}

export function respostaIncerta(erro: unknown): boolean {
  if (erro instanceof TypeError) return true
  if (!erro || typeof erro !== 'object') return false
  if ('name' in erro && ['AbortError', 'TimeoutError'].includes(String(erro.name))) return true
  return 'status' in erro && (erro.status === 0 || Number(erro.status) >= 500)
}
