export type TipoDocumento = 'cpf' | 'cnpj' | null

export interface ResultadoDocumento {
  valido: boolean
  tipo: TipoDocumento
  digitos: string
  mensagem: string
}

export function somenteDigitosDocumento(valor: string | null | undefined): string {
  return String(valor || '').replace(/[^0-9]/g, '')
}

function todosIguais(digitos: string): boolean {
  return /^(\d)\1+$/.test(digitos)
}

export function cpfValido(valor: string | null | undefined): boolean {
  const digitos = somenteDigitosDocumento(valor)
  if (digitos.length !== 11 || todosIguais(digitos)) return false

  const calcular = (tamanho: number): number => {
    let soma = 0
    for (let i = 0; i < tamanho; i += 1) soma += Number(digitos[i]) * (tamanho + 1 - i)
    const resto = (soma * 10) % 11
    return resto === 10 ? 0 : resto
  }

  return Number(digitos[9]) === calcular(9) && Number(digitos[10]) === calcular(10)
}

/** Mesma conta usada pela rota de consulta de CNPJ do backend. */
export function cnpjValido(valor: string | null | undefined): boolean {
  const digitos = somenteDigitosDocumento(valor)
  if (digitos.length !== 14 || todosIguais(digitos)) return false

  const calcular = (base: string): number => {
    let peso = base.length - 7
    let soma = 0
    for (let i = 0; i < base.length; i += 1) {
      soma += Number(base[i]) * peso
      peso -= 1
      if (peso < 2) peso = 9
    }
    const resto = soma % 11
    return resto < 2 ? 0 : 11 - resto
  }

  return (
    digitos[12] === String(calcular(digitos.slice(0, 12))) &&
    digitos[13] === String(calcular(digitos.slice(0, 13)))
  )
}

export function validarCpfCnpj(valor: string | null | undefined): ResultadoDocumento {
  const digitos = somenteDigitosDocumento(valor)
  if (!digitos) {
    return { valido: false, tipo: null, digitos, mensagem: 'Informe o CPF ou CNPJ do cliente.' }
  }
  if (digitos.length === 11) {
    const valido = cpfValido(digitos)
    return {
      valido,
      tipo: 'cpf',
      digitos,
      mensagem: valido ? '' : 'CPF inválido: confira os números e os dígitos verificadores.',
    }
  }
  if (digitos.length === 14) {
    const valido = cnpjValido(digitos)
    return {
      valido,
      tipo: 'cnpj',
      digitos,
      mensagem: valido ? '' : 'CNPJ inválido: confira os números e os dígitos verificadores.',
    }
  }
  return {
    valido: false,
    tipo: null,
    digitos,
    mensagem: 'Informe um CPF com 11 números ou um CNPJ com 14 números.',
  }
}
