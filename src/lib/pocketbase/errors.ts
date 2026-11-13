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

// Contextos de uso possíveis (define o prefixo da mensagem amigável)
export type AuthErrorContext = 'login' | 'create_user' | 'update_user' | string

// Traduz erros de autenticação do PocketBase para mensagens amigáveis em português.
// Usada por Login.tsx e UserManagementSection.tsx — não remover (quebra o build).
export function translateAuthError(error: unknown, context: AuthErrorContext = ''): string {
  const rawMessage = getErrorMessage(error).toLowerCase()
  const prefix =
    context === 'login'
      ? 'Não foi possível entrar'
      : context === 'create_user'
        ? 'Não foi possível criar o usuário'
        : context === 'update_user'
          ? 'Não foi possível atualizar o usuário'
          : 'Ocorreu um erro'

  if (
    rawMessage.includes('failed to authenticate') ||
    rawMessage.includes('invalid credentials') ||
    rawMessage.includes('invalid login')
  ) {
    return 'E-mail ou senha incorretos. Verifique e tente novamente.'
  }
  if (rawMessage.includes('email') && rawMessage.includes('required')) {
    return 'Informe um e-mail válido.'
  }
  if (rawMessage.includes('validation') && rawMessage.includes('email')) {
    return 'Formato de e-mail inválido.'
  }
  if (
    rawMessage.includes('email') &&
    rawMessage.includes('already') &&
    rawMessage.includes('use')
  ) {
    return 'Já existe um usuário cadastrado com este e-mail.'
  }
  if (rawMessage.includes('password') && rawMessage.includes('required')) {
    return 'Informe uma senha.'
  }
  if (rawMessage.includes('password') && rawMessage.includes('least')) {
    return 'A senha deve ter pelo menos 8 caracteres.'
  }
  if (rawMessage.includes('too many requests')) {
    return 'Muitas tentativas em sequência. Aguarde alguns instantes e tente novamente.'
  }
  if (rawMessage.includes('network') || rawMessage.includes('fetch')) {
    return 'Falha de conexão com o servidor. Verifique sua internet e tente novamente.'
  }

  const friendly = getErrorMessage(error)
  return friendly ? `${prefix}: ${friendly}` : `${prefix}. Tente novamente.`
}
