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
  if (!(error instanceof ClientResponseError)) {
    return error instanceof Error ? error.message : 'Ocorreu um erro inesperado. Tente novamente.'
  }

  const status = error.status
  const rawMsg = (error.message || '').toLowerCase()
  const data = error.response?.data || {}

  if (context === 'login') {
    if (status === 400 || rawMsg.includes('failed to authenticate')) {
      return 'E-mail ou senha incorretos. Verifique suas credenciais.'
    }
    if (status === 403) {
      return 'Sua conta está desativada ou você não tem permissão para acessar.'
    }
  }

  // Verifica campos específicos
  if (data.email) {
    const emailMsg = typeof data.email === 'string' ? data.email : data.email.message || ''
    if (emailMsg.toLowerCase().includes('unique') || emailMsg.toLowerCase().includes('already')) {
      return 'Este e-mail já está cadastrado no sistema.'
    }
    if (emailMsg.toLowerCase().includes('valid')) {
      return 'Informe um e-mail válido.'
    }
  }

  if (data.password) {
    return 'A senha não atende aos requisitos mínimos de segurança.'
  }

  return getErrorMessage(error) || 'Ocorreu um erro de autenticação.'
}
