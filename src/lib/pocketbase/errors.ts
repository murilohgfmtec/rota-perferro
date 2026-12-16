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
 * TRADUÇÃO DE ERRO DO SERVIDOR (16/12/2026).
 *
 * RELATO DO DONO: "apareceu um erro em inglês, todos os erros precisam estar em
 * português".
 *
 * O QUE ESTAVA ACONTECENDO: as mensagens que aparecem no `toast` vêm do
 * PocketBase, que responde em inglês — "Failed to delete record. Make sure that
 * the record is not part of a required relation reference.", "The record wasn't
 * found.", "You don't have permission to perform this action." A função antiga
 * (`getErrorMessage`) só repassava `error.message` quando não havia erro de
 * campo, então o inglês ia direto para a tela.
 *
 * POR QUE UMA TABELA DE PADRÕES e não um `if` por caso: as mensagens do
 * PocketBase variam de versão e de contexto, mas o COMEÇO delas é estável. Caso
 * a caso novo apareça, é uma linha aqui.
 *
 * POR QUE NÃO TRADUZIR PALAVRA POR PALAVRA: "Make sure that the record..." traduzido
 * ao pé da letra fica incompreensível. O importante é a pessoa saber o que
 * fazer. Cada padrão abaixo devolve uma frase que explica a AÇÃO, não o erro
 * técnico.
 *
 * O QUE NÃO É TRADUZIDO: erro de campo de formulário (ex.: "Cannot be blank")
 * é tratado por `extractFieldErrors`, que os forms já exibem. Aqui cuido da
 * mensagem genérica.
 */
const PADROES: Array<{ teste: RegExp; mensagem: string }> = [
  {
    // O erro que motivou esta função.
    teste: /required relation|relation reference/i,
    mensagem:
      'Este registro está ligado a outro e não pode ser apagado. Apague primeiro o que depende dele.',
  },
  {
    teste: /failed to delete/i,
    mensagem: 'Não foi possível apagar. Ele pode estar sendo usado em outro lugar.',
  },
  {
    teste: /record wasn't found|not found|404/i,
    mensagem: 'Este registro não existe mais. Atualize a lista.',
  },
  {
    teste: /only admins can access|you don't have permission|forbidden/i,
    mensagem: 'Seu perfil não tem permissão para esta ação.',
  },
  {
    teste: /failed to authenticate|invalid credentials|invalid login/i,
    mensagem: 'E-mail ou senha incorretos.',
  },
  {
    teste: /too many requests|429/i,
    mensagem: 'Muitas tentativas em sequência. Aguarde alguns instantes e tente de novo.',
  },
  {
    teste: /request entity too large|413/i,
    mensagem: 'O arquivo é grande demais para enviar.',
  },
  {
    teste: /timeout|timed out/i,
    mensagem: 'O servidor demorou para responder. Tente de novo.',
  },
  {
    teste: /already exists|must be unique|unique constraint/i,
    mensagem: 'Já existe um registro com este valor. Use outro.',
  },
  {
    teste: /cannot be blank|is required|required field/i,
    mensagem: 'Preencha os campos obrigatórios.',
  },
  {
    teste: /invalid value|validation/i,
    mensagem: 'Algum dado está inválido. Confira os campos e tente de novo.',
  },
  {
    teste: /network|failed to fetch|fetch failed/i,
    mensagem: 'Sem conexão com o servidor. Verifique a internet e tente de novo.',
  },
  {
    teste: /total file size|file size/i,
    mensagem: 'Os arquivos somam mais do que o limite permitido.',
  },
]

/**
 * A mensagem que a pessoa deve ver. NUNCA devolve inglês: o último recurso é uma
 * frase genérica em português. Uma mensagem genérica é melhor que um erro que a
 * pessoa não entende — e é melhor que prometer o que não sabemos.
 */
export function mensagemErro(error: unknown, padrao = 'Não foi possível concluir a ação.'): string {
  if (!error) return padrao

  // Erro de rede do `fetch`: não é ClientResponseError e não tem status.
  if (error instanceof TypeError && /fetch|network/i.test(error.message)) {
    return 'Sem conexão com o servidor. Verifique a internet e tente de novo.'
  }

  if (!(error instanceof ClientResponseError)) {
    const bruto = error instanceof Error ? error.message : ''
    if (bruto) {
      // Pode ser uma mensagem que o próprio app mandou (já em português).
      for (const p of PADROES) if (p.teste.test(bruto)) return p.mensagem
      // Texto sem cara de inglês técnico: usa como está.
      if (!/[a-z]+\s+[a-z]+\s+the\s/i.test(bruto) && !/failed|invalid|cannot/i.test(bruto)) {
        return bruto
      }
    }
    return padrao
  }

  // Erro de campo: o PocketBase manda um objeto por campo. Se houver, junta.
  const campos = extractFieldErrors(error)
  const valores = Object.values(campos)
  if (valores.length > 0) {
    const traduzidos = valores.map((v) => {
      for (const p of PADROES) if (p.teste.test(v)) return p.mensagem
      return ''
    })
    const util = traduzidos.filter(Boolean)[0]
    if (util) return util
    return 'Preencha os campos obrigatórios corretamente.'
  }

  const bruto = error.message || ''
  for (const p of PADROES) if (p.teste.test(bruto)) return p.mensagem

  // Status conhecido sem mensagem clara.
  if (error.status === 404) return 'Este registro não existe mais. Atualize a lista.'
  if (error.status === 403) return 'Seu perfil não tem permissão para esta ação.'
  if (error.status === 400) return 'O servidor recusou a alteração. Confira os dados.'
  if (error.status === 413) return 'O arquivo é grande demais para enviar.'
  if (error.status === 429) return 'Muitas tentativas em sequência. Aguarde e tente de novo.'
  if (error.status >= 500) return 'O servidor teve um problema. Tente de novo em instantes.'

  return padrao
}

export function getErrorMessage(error: unknown): string {
  return mensagemErro(error, 'Ocorreu um erro inesperado.')
}

// Contextos de uso possíveis (define o prefixo da mensagem amigável)
export type AuthErrorContext = 'login' | 'create_user' | 'update_user' | string

// Traduz erros de autenticação do PocketBase para mensagens amigáveis em português.
// Usada por Login.tsx e UserManagementSection.tsx — não remover (quebra o build).
export function translateAuthError(error: unknown, context: AuthErrorContext = ''): string {
  const rawMessage = (error instanceof ClientResponseError ? error.message : '').toLowerCase()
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
  if (rawMessage.includes('email') && rawMessage.includes('already')) {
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

  return mensagemErro(error, `${prefix}. Tente novamente.`)
}
