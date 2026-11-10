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
    return error instanceof Error ? error.message : 'Ocorreu um erro inesperado.'
  }
  const msgs = Object.values(extractFieldErrors(error))
  return msgs.length > 0 ? msgs.join(' ') : error.message || 'Ocorreu um erro inesperado.'
}

export function translateAuthError(
  error: unknown,
  context?: 'login' | 'create_user' | 'update_user' | string,
): string {
  if (!(error instanceof ClientResponseError)) {
    return error instanceof Error ? error.message : 'Ocorreu um erro inesperado.'
  }

  const status = error.status
  const rawMsg = (error.message || '').toLowerCase()

  if (context === 'login') {
    if (
      status === 400 ||
      status === 404 ||
      rawMsg.includes('failed to authenticate') ||
      rawMsg.includes('invalid credentials')
    ) {
      return 'E-mail ou senha inválidos. Verifique seus dados e tente novamente.'
    }
  }

  const fieldErrors = extractFieldErrors(error)
  if (fieldErrors.email) {
    if (
      fieldErrors.email.toLowerCase().includes('unique') ||
      fieldErrors.email.toLowerCase().includes('already')
    ) {
      return 'Este e-mail já está cadastrado no sistema.'
    }
    return `E-mail inválido: ${fieldErrors.email}`
  }
  if (fieldErrors.password) {
    return `Senha inválida: ${fieldErrors.password}`
  }

  const msgs = Object.values(fieldErrors)
  if (msgs.length > 0) {
    return msgs.join(' ')
  }

  if (status === 403) {
    return 'Você não tem permissão para realizar esta operação.'
  }

  return error.message || 'Ocorreu um erro inesperado ao processar a solicitação.'
}
