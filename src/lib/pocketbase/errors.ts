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

const AUTH_ERROR_MESSAGES: Record<string, string> = {
  login: 'E-mail ou senha incorretos. Verifique suas credenciais e tente novamente.',
  create_user: 'Não foi possível criar o usuário. Verifique os dados informados.',
  update_user: 'Não foi possível atualizar o usuário. Verifique os dados informados.',
}

// Traduz erros comuns de autenticação do PocketBase para mensagens amigáveis
export function translateAuthError(
  error: unknown,
  context: 'login' | 'create_user' | 'update_user',
): string {
  if (!(error instanceof ClientResponseError)) {
    return error instanceof Error ? error.message : 'Ocorreu um erro inesperado.'
  }
  if (error.status === 400 && /invalid|credential|auth/i.test(error.message || '')) {
    return AUTH_ERROR_MESSAGES[context]
  }
  const fieldMsgs = Object.values(extractFieldErrors(error))
  if (fieldMsgs.length > 0) return fieldMsgs.join(' ')
  if (error.status === 400) return AUTH_ERROR_MESSAGES[context]
  return error.message || AUTH_ERROR_MESSAGES[context]
}

export function getErrorMessage(error: unknown): string {
  if (!(error instanceof ClientResponseError)) {
    return error instanceof Error ? error.message : 'An unexpected error occurred.'
  }
  const msgs = Object.values(extractFieldErrors(error))
  return msgs.length > 0 ? msgs.join(' ') : error.message || 'An unexpected error occurred.'
}
