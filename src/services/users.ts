import pb from '@/lib/pocketbase/client'
import type { User } from '@/types/database'

export const usersService = {
  async getAll(): Promise<User[]> {
    return await pb.collection('users').getFullList<User>({
      sort: 'name',
    })
  },

  async getTechnicians(): Promise<User[]> {
    return await pb.collection('users').getFullList<User>({
      filter: 'role = "technician"',
      sort: 'name',
    })
  },

  async getById(id: string): Promise<User> {
    return await pb.collection('users').getOne<User>(id)
  },

  async create(data: {
    email: string
    password: string
    passwordConfirm: string
    name: string
    role: 'admin' | 'technician' | 'custom'
    vehicle?: string
    phone?: string
    active?: boolean
    permissions?: User['permissions']
  }): Promise<User> {
    return await pb.collection('users').create<User>(data)
  },

  async update(id: string, data: Partial<User>): Promise<User> {
    return await pb.collection('users').update<User>(id, data)
  },

  async delete(id: string): Promise<boolean> {
    return await pb.collection('users').delete(id)
  },
}
