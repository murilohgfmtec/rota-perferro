import pb from '@/lib/pocketbase/client'

/**
 * Consulta de CNPJ para preencher o cadastro de cliente — 10/12/2026.
 *
 * A chamada é ao backend do próprio projeto (`/backend/v1/cnpj/{cnpj}`), que
 * tenta BrasilAPI e, se falhar, CNPJ.ws. Fazer no servidor evita CORS e mantém
 * o fallback num lugar só.
 *
 * Aqui a função só transporta: não decide o que preencher. A tela é quem
 * escolhe quais campos vazios completar, porque ela conhece o formulário.
 */

export interface CnpjDados {
  cnpj: string
  razao_social: string
  nome_fantasia: string
  situacao: string
  telefone: string
  email: string
  cep: string
  logradouro: string
  numero: string
  complemento: string
  bairro: string
  cidade: string
  estado: string
}

export interface CnpjResposta {
  ok: boolean
  motivo?: string
  fonte?: string
  dados?: CnpjDados
  aviso?: string
}

export const cnpjService = {
  /**
   * Busca um CNPJ. Aceita com ou sem pontuação.
   * Nunca lança por erro de negócio: devolve { ok: false, motivo } para a tela
   * mostrar a mensagem certa em vez de "algo deu errado".
   */
  async buscar(cnpj: string): Promise<CnpjResposta> {
    const digitos = String(cnpj).replace(/[^0-9]/g, '')
    if (digitos.length !== 14) {
      return { ok: false, motivo: 'O CNPJ precisa ter 14 números.' }
    }
    try {
      const resp = await fetch(`${pb.baseURL}/backend/v1/cnpj/${digitos}`, {
        headers: { Authorization: pb.authStore.token },
      })
      const corpo = (await resp.json()) as CnpjResposta
      return corpo
    } catch {
      return {
        ok: false,
        motivo: 'Falha de conexão ao consultar o CNPJ. Preencha os dados à mão.',
      }
    }
  },
}
