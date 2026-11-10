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

type AuthErrorContext = 'login' | 'create_user' | 'update_user' | string

/** Traduz erros comuns de autenticação / gestão de usuários para mensagens amigáveis em português */
export function translateAuthError(error: unknown, context: AuthErrorContext = 'login'): string {
  if (!(error instanceof ClientResponseError)) {
    return error instanceof Error ? error.message : 'Ocorreu um erro inesperado.'
  }

  const status = error.status
  const fieldErrors = extractFieldErrors(error)
  const firstFieldMsg = Object.values(fieldErrors)[0]

  // Erros de campo vindo do PocketBase (ex.: e-mail inválido, senha curta)
  if (firstFieldMsg) {
    const msg = firstFieldMsg.toLowerCase()
    if (msg.includes('email') && msg.includes('invalid')) return 'E-mail inválido.'
    if (msg.includes('password') && (msg.includes('short') || msg.includes('least'))) {
      return 'A senha é muito curta (mínimo de 8 caracteres).'
    }
    if (msg.includes('required')) return 'Preencha todos os campos obrigatórios.'
    return firstFieldMsg
  }

  if (status === 400) {
    if (context === 'login') return 'E-mail ou senha incorretos.'
    if (msg400Duplicate(error)) return 'Já existe um usuário com este e-mail.'
    return 'Dados inválidos. Verifique os campos e tente novamente.'
  }
  if (status === 401) return 'Sessão expirada. Faça login novamente.'
  if (status === 403) return 'Você não tem permissão para esta ação.'
  if (status === 404) return 'Usuário não encontrado.'
  return error.message || 'Ocorreu um erro inesperado.'
}

function msg400Duplicate(error: ClientResponseError): boolean {
  const raw = JSON.stringify(error.response?.data || {}).toLowerCase()
  return raw.includes('already') || raw.includes('exists') || raw.includes('duplicat')
}
