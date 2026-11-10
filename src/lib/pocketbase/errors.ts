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
    if (error instanceof Error) return error.message
    return 'Ocorreu um erro inesperado. Tente novamente.'
  }

  const status = error.status
  const data = error.response?.data

  if (context === 'login') {
    if (status === 400 || status === 404) {
      return 'E-mail ou senha incorretos. Verifique suas credenciais.'
    }
    if (status === 403) {
      return 'Acesso não autorizado ou conta desativada. Entre em contato com o administrador.'
    }
  }

  if (context === 'create_user' || context === 'update_user') {
    if (data?.email?.message) {
      const emailMsg = String(data.email.message).toLowerCase()
      if (
        emailMsg.includes('unique') ||
        emailMsg.includes('already') ||
        emailMsg.includes('exists')
      ) {
        return 'Este e-mail já está em uso por outro usuário.'
      }
      return `Erro no e-mail: ${data.email.message}`
    }
    if (data?.password?.message) {
      return `Erro na senha: ${data.password.message}`
    }
    if (data?.passwordConfirm?.message) {
      return 'A confirmação de senha não coincide com a senha digitada.'
    }
  }

  const fieldErrors = extractFieldErrors(error)
  const msgs = Object.values(fieldErrors)
  if (msgs.length > 0) {
    return msgs.join('. ')
  }

  return error.message || 'Ocorreu um erro ao processar a solicitação.'
}
