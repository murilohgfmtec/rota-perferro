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
    return error instanceof Error ? error.message : 'Ocorreu um erro inesperado.'
  }

  const fieldErrors = extractFieldErrors(error)
  if (fieldErrors.email) {
    if (
      fieldErrors.email.toLowerCase().includes('unique') ||
      fieldErrors.email.toLowerCase().includes('already')
    ) {
      return 'Este e-mail já está cadastrado no sistema.'
    }
    return `E-mail: ${fieldErrors.email}`
  }
  if (fieldErrors.password) {
    return `Senha: ${fieldErrors.password}`
  }

  if (context === 'login') {
    if (error.status === 400 || error.status === 404) {
      return 'E-mail ou senha incorretos.'
    }
    return 'Erro ao autenticar. Verifique seus dados e tente novamente.'
  }

  if (context === 'create_user') {
    return 'Erro ao cadastrar usuário. Verifique os dados preenchidos.'
  }

  if (context === 'update_user') {
    return 'Erro ao atualizar dados do usuário.'
  }

  return getErrorMessage(error)
}
