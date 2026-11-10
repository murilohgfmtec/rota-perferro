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

export function translateAuthError(
  error: unknown,
  context: 'login' | 'create_user' | 'update_user' = 'login',
): string {
  if (error instanceof ClientResponseError) {
    const status = error.status
    const fieldErrors = extractFieldErrors(error)

    if (context === 'login') {
      if (status === 400 || status === 404) {
        return 'E-mail ou senha incorretos. Verifique suas credenciais.'
      }
      if (status === 403) {
        return 'Acesso não autorizado para esta conta.'
      }
    }

    if (fieldErrors.email) {
      if (
        fieldErrors.email.toLowerCase().includes('unique') ||
        fieldErrors.email.toLowerCase().includes('exists')
      ) {
        return 'Este e-mail já está em uso por outro usuário.'
      }
      return `E-mail: ${fieldErrors.email}`
    }

    if (fieldErrors.password) {
      return `Senha: ${fieldErrors.password}`
    }

    const fieldMsgs = Object.values(fieldErrors)
    if (fieldMsgs.length > 0) {
      return fieldMsgs.join(' ')
    }

    if (error.message) {
      return error.message
    }
  }

  if (error instanceof Error) {
    return error.message
  }

  return 'Ocorreu um erro inesperado. Tente novamente.'
}
