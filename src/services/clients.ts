import pb from '@/lib/pocketbase/client'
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

  async create(data: Partial<Client>): Promise<Client> {
    return await pb.collection('clients').create<Client>(data)
  },

  async update(id: string, data: Partial<Client>): Promise<Client> {
    return await pb.collection('clients').update<Client>(id, data)
  },

  async delete(id: string): Promise<boolean> {
    return await pb.collection('clients').delete(id)
  },
}
