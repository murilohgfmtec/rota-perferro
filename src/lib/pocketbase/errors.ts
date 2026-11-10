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
  context?: 'login' | 'create_user' | 'update_user' | string,
): string {
  if (error instanceof ClientResponseError) {
    const data = error.response?.data
    if (data && typeof data === 'object') {
      if (data.email?.message) {
        const emailMsg = String(data.email.message).toLowerCase()
        if (emailMsg.includes('unique') || emailMsg.includes('already exists')) {
          return 'Este e-mail já está em uso por outro usuário.'
        }
        if (emailMsg.includes('valid') || emailMsg.includes('invalid')) {
          return 'Informe um e-mail válido.'
        }
        return String(data.email.message)
      }
      if (data.password?.message) {
        return `Senha inválida: ${data.password.message}`
      }
    }

    if (error.status === 400 || error.status === 401) {
      if (context === 'login') {
        return 'E-mail ou senha incorretos. Verifique suas credenciais.'
      }
      return error.message || 'Dados inválidos. Verifique os campos informados.'
    }

    if (error.status === 403) {
      return 'Você não tem permissão para realizar esta operação.'
    }

    if (error.status === 404) {
      return 'Registro não encontrado.'
    }
  }

  if (error instanceof Error && error.message) {
    return error.message
  }

  return 'Ocorreu um erro inesperado ao processar a solicitação.'
}
