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
    return error instanceof Error ? error.message : 'Ocorreu um erro inesperado.'
  }
  const msgs = Object.values(extractFieldErrors(error))
  return msgs.length > 0 ? msgs.join(' ') : error.message || 'Ocorreu um erro inesperado.'
}

/**
 * Traduz e especializa erros de autenticação e validação de usuários
 * retornando mensagens claras em português.
 */
export function translateAuthError(
  error: unknown,
  context: 'login' | 'create_user' | 'update_user' = 'login',
): string {
  if (!(error instanceof ClientResponseError)) {
    if (error instanceof Error && error.message) return error.message
    return 'Erro de conexão ou falha inesperada.'
  }

  const status = error.status
  const data = (error.response?.data || {}) as Record<string, { code?: string; message?: string }>
  const msg = (error.message || '').toLowerCase()

  if (context === 'login') {
    // PocketBase retorna status 400 em authWithPassword quando falha.
    // Se há erro específico no campo identity
    if (
      data.identity?.code === 'validation_is_email' ||
      data.identity?.code === 'validation_invalid_email'
    ) {
      return 'Formato de e-mail inválido. Verifique o endereço digitado.'
    }
    // Quando PocketBase falha autenticação, a mensagem padrão é "Failed to authenticate."
    // e os campos retornados em data podem conter identity/password inválidos
    if (
      data.identity ||
      data.password ||
      msg.includes('failed to authenticate') ||
      status === 400
    ) {
      // Como o PocketBase não expõe diretamente por segurança se o e-mail existe na rota de auth,
      // a mensagem contextual detalha a conferência de e-mail e senha
      return 'E-mail não cadastrado ou senha incorreta. Verifique os dados digitados.'
    }
    if (status === 0) {
      return 'Sem conexão com o servidor. Verifique sua internet.'
    }
    return 'Não foi possível realizar o login. Verifique seus dados de acesso.'
  }

  // context === 'create_user' ou 'update_user'
  const errors: string[] = []

  if (data.email) {
    const code = data.email.code || ''
    const emailMsg = data.email.message || ''
    if (
      code === 'validation_not_unique' ||
      emailMsg.toLowerCase().includes('unique') ||
      emailMsg.toLowerCase().includes('already')
    ) {
      errors.push('Este e-mail já está cadastrado para outro usuário.')
    } else if (
      code === 'validation_is_email' ||
      code === 'validation_invalid_email' ||
      emailMsg.toLowerCase().includes('valid email')
    ) {
      errors.push('Formato de e-mail inválido. Exemplo correto: nome@empresa.com.br')
    } else if (code === 'validation_required') {
      errors.push('O e-mail é obrigatório.')
    } else {
      errors.push(`E-mail inválido: ${emailMsg}`)
    }
  }

  if (data.password) {
    const code = data.password.code || ''
    const passMsg = data.password.message || ''
    if (
      code === 'validation_min_length' ||
      passMsg.toLowerCase().includes('must be at least') ||
      passMsg.toLowerCase().includes('length')
    ) {
      errors.push('A senha é muito curta. Informe no mínimo 8 caracteres.')
    } else if (code === 'validation_required') {
      errors.push('A senha é obrigatória.')
    } else {
      errors.push(`Senha inválida: ${passMsg}`)
    }
  }

  if (data.passwordConfirm) {
    errors.push('A confirmação da senha não confere com a senha digitada.')
  }

  if (data.name) {
    errors.push('O nome do usuário é obrigatório.')
  }

  if (errors.length > 0) {
    return errors.join(' ')
  }

  if (status === 403) {
    return 'Permissão negada para gerenciar usuários.'
  }

  return error.message || 'Erro ao processar dados do usuário.'
}
