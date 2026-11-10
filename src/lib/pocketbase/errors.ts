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

/** Traduz erros de autenticação do PocketBase para mensagens amigáveis em português.
 *  context: 'login' | 'create_user' | 'update_user' */
export function translateAuthError(
  error: unknown,
  context: 'login' | 'create_user' | 'update_user',
): string {
  if (!(error instanceof ClientResponseError)) {
    return error instanceof Error
      ? error.message
      : context === 'login'
        ? 'Não foi possível entrar. Verifique seu e-mail e senha.'
        : 'Erro ao salvar o usuário. Tente novamente.'
  }
  const status = error.status
  const fieldMsgs = Object.values(extractFieldErrors(error))
  const fieldText = fieldMsgs.length > 0 ? fieldMsgs.join(' ') : ''

  if (context === 'login') {
    if (status === 400 || status === 401 || status === 404) {
      return 'E-mail ou senha inválidos. Verifique suas credenciais e tente novamente.'
    }
    if (status === 429) {
      return 'Muitas tentativas de login. Aguarde alguns instantes e tente novamente.'
    }
    return fieldText || 'Não foi possível entrar. Tente novamente em instantes.'
  }

  if (status === 400) {
    if (/email/i.test(fieldText)) {
      return 'E-mail já cadastrado ou inválido. Verifique e tente novamente.'
    }
    if (/password/i.test(fieldText)) {
      return 'Senha inválida. Ela deve ter no mínimo 8 caracteres e atender às regras de segurança.'
    }
    if (fieldText) return fieldText
    return 'Dados do usuário inválidos. Verifique os campos e tente novamente.'
  }
  if (status === 403) return 'Você não tem permissão para realizar esta operação.'
  if (status === 404) return 'Usuário não encontrado.'
  return fieldText || 'Erro ao salvar o usuário. Tente novamente.'
}

export function getErrorMessage(error: unknown): string {
  if (!(error instanceof ClientResponseError)) {
    return error instanceof Error ? error.message : 'An unexpected error occurred.'
  }
  const msgs = Object.values(extractFieldErrors(error))
  return msgs.length > 0 ? msgs.join(' ') : error.message || 'An unexpected error occurred.'
}
