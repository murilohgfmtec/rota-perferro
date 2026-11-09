import pb from '@/lib/pocketbase/client'
import type { Equipment } from '@/types/database'

export const equipmentsService = {
  async getAll(): Promise<Equipment[]> {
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

  async create(data: Partial<Equipment>): Promise<Equipment> {
    return await pb.collection('equipments').create<Equipment>(data)
  },

  async update(id: string, data: Partial<Equipment>): Promise<Equipment> {
    return await pb.collection('equipments').update<Equipment>(id, data)
  },

  async delete(id: string): Promise<boolean> {
    return await pb.collection('equipments').delete(id)
  },
}
