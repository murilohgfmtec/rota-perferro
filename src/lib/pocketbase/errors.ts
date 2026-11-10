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

export function translateAuthError(error: unknown, context?: string): string {
  if (!(error instanceof ClientResponseError)) {
    return error instanceof Error ? error.message : 'Ocorreu um erro inesperado.'
  }
  const status = error.status
  if (context === 'login') {
    if (status === 400) {
      return 'E-mail ou senha incorretos. Verifique suas credenciais.'
    }
  }
  if (context === 'create_user' || context === 'update_user') {
    const fieldErrs = extractFieldErrors(error)
    if (fieldErrs.email) {
      return `Erro no e-mail: ${fieldErrs.email}`
    }
    if (fieldErrs.password) {
      return `Erro na senha: ${fieldErrs.password}`
    }
  }
  if (status === 400) {
    return 'Dados inválidos. Verifique os campos e tente novamente.'
  }
  if (status === 403) {
    return 'Acesso negado ou conta inativa.'
  }
  if (status === 404) {
    return 'Registro ou usuário não encontrado.'
  }
  return error.message || 'Falha na operação. Tente novamente.'
}
