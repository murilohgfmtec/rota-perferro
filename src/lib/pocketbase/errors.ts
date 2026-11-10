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
  context?: 'login' | 'create_user' | 'update_user' | string,
): string {
  if (!(error instanceof ClientResponseError)) {
    return error instanceof Error ? error.message : 'Ocorreu um erro inesperado.'
  }

  const status = error.status
  const data = error.response?.data

  if (context === 'login') {
    if (status === 400 || status === 404) {
      return 'E-mail ou senha incorretos. Verifique suas credenciais.'
    }
    if (status === 403) {
      return 'Acesso não autorizado. Sua conta pode estar inativa.'
    }
  }

  // Erros de campos específicos
  if (data && typeof data === 'object') {
    if (data.email) {
      return 'O e-mail informado é inválido ou já está cadastrado no sistema.'
    }
    if (data.password) {
      return 'A senha não atende aos requisitos mínimos de segurança.'
    }
    if (data.passwordConfirm) {
      return 'A confirmação de senha não confere.'
    }
  }

  if (status === 400) {
    return 'Dados inválidos. Verifique as informações preenchidas.'
  }

  return getErrorMessage(error)
}
