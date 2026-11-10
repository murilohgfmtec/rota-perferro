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

/**
 * Traduz erros de autenticação do PocketBase para mensagens amigáveis em
 * português, conforme o contexto da operação (login, criar/editar usuário).
 */
export function translateAuthError(
  error: unknown,
  context: 'login' | 'create_user' | 'update_user',
): string {
  if (error instanceof ClientResponseError) {
    const status = error.status
    const raw = (error.response?.message as string | undefined) || ''

    if (status === 400 && /failed to authenticate|invalid.*credentials|login/i.test(raw)) {
      return 'E-mail ou senha incorretos.'
    }
    if (status === 400 && /email|username/i.test(raw) && context !== 'login') {
      const fieldErrors = extractFieldErrors(error)
      if (fieldErrors.email) return `E-mail: ${fieldErrors.email}`
      if (fieldErrors.username) return `Usuário: ${fieldErrors.username}`
      return 'Verifique os dados informados (e-mail já pode estar em uso).'
    }
    if (status === 403) {
      return 'Você não tem permissão para executar esta operação.'
    }
    if (status === 404 && context === 'login') {
      return 'E-mail ou senha incorretos.'
    }

    const fieldErrors = extractFieldErrors(error)
    const firstField = Object.values(fieldErrors)[0]
    if (firstField) return firstField
    if (raw) return raw
  }
  if (error instanceof Error && error.message) return error.message

  if (context === 'login') return 'Não foi possível entrar. Tente novamente.'
  if (context === 'create_user') return 'Erro ao cadastrar o usuário.'
  return 'Erro ao atualizar o usuário.'
}

export function getErrorMessage(error: unknown): string {
  if (!(error instanceof ClientResponseError)) {
    return error instanceof Error ? error.message : 'An unexpected error occurred.'
  }
  const msgs = Object.values(extractFieldErrors(error))
  return msgs.length > 0 ? msgs.join(' ') : error.message || 'An unexpected error occurred.'
}
