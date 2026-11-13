import { ClientResponseError } from 'pocketbase'

export type FieldErrors = Record<string, string>

export function extractFieldErrors(error: unknown): FieldErrors {
  if (!(error instanceof ClientResponseError)) return {}
  const data = error.response?.data
  if (!data || typeof data !== 'object') return {}
  const errors: FieldErrors = {}
  for (const [field, detail] of Object.entries(data)) {
    if (
      detail &&
      typeof detail === 'object' &&
      'message' in detail &&
      typeof (detail as { message: unknown }).message === 'string'
    ) {
      errors[field] = (detail as { message: string }).message
    }
  }
  return errors
}

export function getErrorMessage(error: unknown): string {
  if (!(error instanceof ClientResponseError)) {
    return error instanceof Error ? error.message : 'An unexpected error occurred.'
  }
  const msgs = Object.values(extractFieldErrors(error))
  return msgs.length > 0 ? msgs.join(' ') : error.message || 'An unexpected error occurred.'
}

// Mensagens de erro de autenticação/uso em português (Login e Gestão de Usuários)
export function translateAuthError(error: unknown, _context?: string): string {
  if (error instanceof ClientResponseError) {
    const status = error.status
    if (
      status === 400 &&
      /Failed to authenticate|invalid.*credentials|login/i.test(error.message)
    ) {
      return 'E-mail ou senha inválidos.'
    }
    if (status === 400 && /email/i.test(error.message)) {
      return 'E-mail inválido ou já cadastrado.'
    }
    if (status === 403) {
      return 'Você não tem permissão para esta ação.'
    }
    if (status === 404) {
      return 'Recurso não encontrado.'
    }
    const fieldMsgs = Object.values(extractFieldErrors(error))
    if (fieldMsgs.length > 0) return fieldMsgs.join(' ')
    if (error.response && typeof (error.response as any)?.message === 'string') {
      return (error.response as any).message
    }
  }
  if (error instanceof Error && error.message) return error.message
  return 'Ocorreu um erro inesperado. Tente novamente.'
}
