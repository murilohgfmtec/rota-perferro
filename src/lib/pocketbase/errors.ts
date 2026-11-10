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

const AUTH_ERROR_TRANSLATIONS: Record<string, string> = {
  'failed to authenticate.': 'E-mail ou senha incorretos.',
  'invalid login credentials.': 'E-mail ou senha incorretos.',
  'The request is valid, but the record could not be created.':
    'Não foi possível criar o registro.',
  'validation not null constraint failure': 'Preencha todos os campos obrigatórios.',
  'validation unique constraint failure': 'Já existe um registro com esses dados.',
  'user already exists': 'Já existe um usuário com este e-mail.',
  'password must be at least 8 character(s)': 'A senha deve ter pelo menos 8 caracteres.',
}

/**
 * Traduz erros comuns de autenticação/gestão de usuários para mensagens amigáveis
 * em português, conforme a ação realizada ('login', 'create_user', 'update_user').
 */
export function translateAuthError(error: unknown, action?: string): string {
  const raw = error instanceof Error ? error.message : ''
  const normalized = raw.toLowerCase()
  for (const [needle, friendly] of Object.entries(AUTH_ERROR_TRANSLATIONS)) {
    if (normalized.includes(needle)) return friendly
  }
  return raw || 'Ocorreu um erro inesperado. Tente novamente.'
}

export function getErrorMessage(error: unknown): string {
  if (!(error instanceof ClientResponseError)) {
    return error instanceof Error ? error.message : 'An unexpected error occurred.'
  }
  const msgs = Object.values(extractFieldErrors(error))
  return msgs.length > 0 ? msgs.join(' ') : error.message || 'An unexpected error occurred.'
}
