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
  context: 'login' | 'create_user' | 'update_user' = 'login',
): string {
  if (!(error instanceof ClientResponseError)) {
    return error instanceof Error ? error.message : 'Erro ao processar autenticação.'
  }

  const status = error.status
  const fieldErrors = extractFieldErrors(error)

  if (fieldErrors.email) {
    if (
      fieldErrors.email.toLowerCase().includes('unique') ||
      fieldErrors.email.toLowerCase().includes('already')
    ) {
      return 'Este e-mail já está em uso por outro usuário.'
    }
    return `E-mail inválido: ${fieldErrors.email}`
  }

  if (fieldErrors.password) {
    return `Senha inválida: ${fieldErrors.password}`
  }

  if (fieldErrors.passwordConfirm) {
    return 'A confirmação de senha não confere.'
  }

  if (context === 'login') {
    if (status === 400 || status === 404) {
      return 'E-mail ou senha incorretos. Verifique suas credenciais e tente novamente.'
    }
    if (status === 403) {
      return 'Acesso não autorizado ou usuário inativo.'
    }
  }

  if (error.message?.includes('Failed to authenticate')) {
    return 'E-mail ou senha incorretos.'
  }

  return getErrorMessage(error)
}
