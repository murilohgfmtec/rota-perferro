import pb from '@/lib/pocketbase/client'
import type { Client } from '@/types/database'

export const clientsService = {
  async getAll(): Promise<Client[]> {
    return await pb.collection('clients').getFullList<Client>({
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
