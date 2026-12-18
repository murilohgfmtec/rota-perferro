import pb from '@/lib/pocketbase/client'
import { empresaAtivaId } from '@/lib/empresaAtiva'
import type { Equipment } from '@/types/database'

export const equipmentsService = {
  /**
   * EQUIPAMENTO É COMPARTILHADO PELAS TRÊS EMPRESAS (dono, 18/12/2026).
   *
   * PEDIDO: "clientes, equipamentos, catálogo de preços, estoque e equipe
   * técnica seja o mesmo para as três, com filtro apenas por serviço e
   * negociações".
   *
   * O aparelho instalado no cliente é físico: o CP1400 da Prefeitura de Peabiru
   * não deixa de existir porque a OS saiu pela GF. Filtrar a lista por empresa
   * escondia equipamento do próprio cliente — e o histórico dele no QR já não
   * filtrava (ficava incoerente: a tela do equipamento mostrava histórico de OS
   * de outra empresa, mas o equipamento não aparecia na lista).
   *
   * `empresaId` continua na assinatura para não quebrar as telas que passam o
   * parâmetro; ele é IGNORADO de propósito.
   */
  async getAll(_empresaId?: string): Promise<Equipment[]> {
    return await pb.collection('equipments').getFullList<Equipment>({
      expand: 'client_id',
      sort: 'code',
    })
  },

  async getByClient(clientId: string): Promise<Equipment[]> {
    return await pb.collection('equipments').getFullList<Equipment>({
      filter: `client_id = "${clientId}"`,
      sort: 'name',
    })
  },

  async getById(id: string): Promise<Equipment> {
    return await pb.collection('equipments').getOne<Equipment>(id, {
      expand: 'client_id',
    })
  },

  async getByCode(code: string): Promise<Equipment | null> {
    try {
      return await pb.collection('equipments').getFirstListItem<Equipment>(`code = "${code}"`, {
        expand: 'client_id',
      })
    } catch (_) {
      return null
    }
  },

  /**
   * Cria já com a empresa ativa (18/12/2026).
   *
   * Mesmo defeito e mesma correção do serviço de clientes: o `beforeSend` do
   * PocketBase não estava aplicando o `empresa_id`, e o registro nascia sem
   * empresa — sumindo das listas filtradas. A empresa vai explícita no payload.
   */
  async create(data: Partial<Equipment>): Promise<Equipment> {
    let empresaId = data.empresa_id || ''
    if (!empresaId) {
      empresaId = await empresaAtivaId()
    }
    const payload = empresaId ? { ...data, empresa_id: empresaId } : data
    return await pb.collection('equipments').create<Equipment>(payload)
  },

  async update(id: string, data: Partial<Equipment>): Promise<Equipment> {
    return await pb.collection('equipments').update<Equipment>(id, data)
  },

  async delete(id: string): Promise<boolean> {
    return await pb.collection('equipments').delete(id)
  },
}
