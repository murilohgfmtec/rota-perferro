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

export type TranslateAuthErrorContext = 'login' | 'create_user' | 'update_user'

/**
 * Traduz erros de autenticação / criação de usuário do PocketBase para
 * mensagens amigáveis em português (usado em Login e Gestão de Usuários).
 */
export function translateAuthError(
  error: unknown,
  context: TranslateAuthErrorContext = 'login',
): string {
  const fallbackByContext: Record<TranslateAuthErrorContext, string> = {
    login: 'Não foi possível entrar. Verifique seu e-mail e senha.',
    create_user: 'Erro ao cadastrar o usuário. Verifique os dados e tente novamente.',
    update_user: 'Erro ao atualizar o usuário. Verifique os dados e tente novamente.',
  }

  if (!(error instanceof ClientResponseError)) {
    return fallbackByContext[context]
  }

  const status = error.status
  const raw = (error.response || {}) as {
    message?: string
    data?: Record<string, { message?: string }>
  }

  // Erros de campo (ex.: e-mail inválido, senha curta)
  const fieldMsgs: string[] = []
  if (raw.data && typeof raw.data === 'object') {
    for (const [field, detail] of Object.entries(raw.data)) {
      const msg = detail?.message || ''
      if (!msg) continue
      if (field === 'email') {
        fieldMsgs.push(/invalid|inválido|format/i.test(msg) ? 'E-mail inválido.' : `E-mail: ${msg}`)
      } else if (field === 'password') {
        fieldMsgs.push(
          /short|curta|mínimo|minimum|length/i.test(msg)
            ? 'Senha muito curta: informe pelo menos 8 caracteres.'
            : `Senha: ${msg}`,
        )
      } else if (field === 'name') {
        fieldMsgs.push('Informe o nome do usuário.')
      } else {
        fieldMsgs.push(msg)
      }
    }
  }
  if (fieldMsgs.length > 0) return fieldMsgs.join(' ')

  // Erros de credenciais (status 400 na autenticação)
  const serverMsg = (raw.message || error.message || '').toLowerCase()
  if (
    status === 400 &&
    /failed to authenticate|invalid login|não foi possível autenticar|credentials/i.test(serverMsg)
  ) {
    return 'E-mail não cadastrado ou senha incorreta.'
  }
  if (/record not found|não encontrado/i.test(serverMsg)) {
    return 'E-mail não cadastrado no sistema.'
  }
  if (/password.*incorrect|senha incorreta/i.test(serverMsg)) {
    return 'Senha incorreta. Tente novamente.'
  }
  if (/token|auth/i.test(serverMsg) && status === 401) {
    return 'Sessão expirada. Faça login novamente.'
  }
  if (/already exists|já está em uso|duplicate|unique/i.test(serverMsg)) {
    return 'Já existe um cadastro com este e-mail.'
  }

  return (raw.message || '').trim() || fallbackByContext[context]
}

export function getErrorMessage(error: unknown): string {
  if (!(error instanceof ClientResponseError)) {
    return error instanceof Error ? error.message : 'An unexpected error occurred.'
  }
  const msgs = Object.values(extractFieldErrors(error))
  return msgs.length > 0 ? msgs.join(' ') : error.message || 'An unexpected error occurred.'
}
