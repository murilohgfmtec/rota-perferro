import pb from '@/lib/pocketbase/client'
import { empresaAtivaId } from '@/lib/empresaAtiva'
import { filtroEmpresa } from '@/lib/filtroEmpresa'
import type { Client } from '@/types/database'

export const clientsService = {
  /**
   * Clientes da EMPRESA ATIVA (dono, 18/12/2026).
   *
   * PEDIDO: "ao selecionar a empresa... mostrando apenas as OS, OP, negociações
   * e vendas daquela empresa" e, depois, "aplique o filtro em todas as telas".
   *
   * A lista de clientes é a que mais mistura: as três empresas têm o mesmo nome
   * fantasia, então um cliente cadastrado na GF MT aparecia na Perferro sem
   * nada indicando de quem era. O recorte vale para a lista; abrir um cliente
   * por link direto ou pelo histórico do equipamento continua funcionando
   * (`getById` NÃO filtra) — mesmo critério da OS.
   */
  async getAll(empresaId?: string): Promise<Client[]> {
    const filtro = filtroEmpresa(empresaId)
    return await pb.collection('clients').getFullList<Client>({
      ...(filtro ? { filter: filtro } : {}),
      sort: 'name',
    })
  },

  async getById(id: string): Promise<Client> {
    return await pb.collection('clients').getOne<Client>(id)
  },

  /**
   * CRIA COM A EMPRESA ATIVA — e não confia só no `beforeSend` (18/12/2026).
   *
   * DEFEITO MEDIDO NA TELA: com a GF MT selecionada, cadastrei um cliente e ele
   * foi gravado com `empresa_id` VAZIO. Consequência: o cliente some da lista
   * (a lista filtra por empresa) e vira órfão — exatamente o problema que a
   * separação por empresa veio resolver.
   *
   * A causa é o `beforeSend` do cliente do PocketBase: ele existe, mas o corpo
   * nem sempre chega como string no ponto em que eu o lia, e o retorno antigo
   * não preserva as opções. Em vez de depender de um detalhe interno da
   * biblioteca, a empresa é resolvida aqui, explicitamente, e vai no payload.
   *
   * PRECEDÊNCIA: se a tela mandou `empresa_id`, ele manda (importação e
   * correção manual). Aqui só preencho o vazio.
   */
  async create(data: Partial<Client>): Promise<Client> {
    let empresaId = data.empresa_id || ''
    if (!empresaId) {
      empresaId = await empresaAtivaId()
    }
    const payload = empresaId ? { ...data, empresa_id: empresaId } : data
    return await pb.collection('clients').create<Client>(payload)
  },

  async update(id: string, data: Partial<Client>): Promise<Client> {
    return await pb.collection('clients').update<Client>(id, data)
  },

  async delete(id: string): Promise<boolean> {
    return await pb.collection('clients').delete(id)
  },
}
