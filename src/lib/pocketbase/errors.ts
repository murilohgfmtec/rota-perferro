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

// Traduz erros de autenticação do PocketBase para mensagens amigáveis em pt-BR
// `context` indica a operação (login, create_user, update_user...) para mensagens específicas
export function translateAuthError(error: unknown, context?: string): string {
  if (error instanceof ClientResponseError) {
    const status = error.status
    const msg = (error.response?.message || error.message || '').toLowerCase()

    if (context === 'create_user' || context === 'update_user') {
      if (msg.includes('email') && msg.includes('already')) {
        return 'Este e-mail já está cadastrado.'
      }
      if (msg.includes('password')) {
        return 'A senha não atende aos requisitos mínimos.'
      }
      if (msg.includes('email')) {
        return 'E-mail inválido.'
      }
    }

    if (status === 400 && msg.includes('failed to authenticate')) {
      return 'E-mail ou senha incorretos.'
    }
    if (status === 400 && msg.includes('validation')) {
      return 'Dados inválidos. Verifique os campos e tente novamente.'
    }
    if (status === 403) {
      return 'Acesso negado.'
    }
    if (status === 404) {
      return 'Usuário não encontrado.'
    }
    if (status >= 500) {
      return 'Erro no servidor. Tente novamente em instantes.'
    }
    return error.response?.message || 'Erro de autenticação.'
  }
  return error instanceof Error ? error.message : 'Erro inesperado.'
}

export function getErrorMessage(error: unknown): string {
  if (!(error instanceof ClientResponseError)) {
    return error instanceof Error ? error.message : 'An unexpected error occurred.'
  }
  const msgs = Object.values(extractFieldErrors(error))
  return msgs.length > 0 ? msgs.join(' ') : error.message || 'An unexpected error occurred.'
}
