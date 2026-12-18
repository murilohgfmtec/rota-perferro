import pb from '@/lib/pocketbase/client'
import { empresaAtivaId } from '@/lib/empresaAtiva'
import { filtroEmpresa } from '@/lib/filtroEmpresa'
import type { Equipment } from '@/types/database'

export const equipmentsService = {
  /**
   * Equipamentos da EMPRESA ATIVA (dono, 18/12/2026).
   *
   * Mesmo critério das OS e dos clientes: a LISTA filtra, o documento não.
   * `getByClient`, `getByCode` e `getById` continuam sem filtro porque o
   * histórico do aparelho é lido pelo QR e pelo link direto — quem está na
   * frente do equipamento não escolheu empresa.
   */
  async getAll(empresaId?: string): Promise<Equipment[]> {
    const filtro = filtroEmpresa(empresaId)
    return await pb.collection('equipments').getFullList<Equipment>({
      ...(filtro ? { filter: filtro } : {}),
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
