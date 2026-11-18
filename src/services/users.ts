import pb from '@/lib/pocketbase/client'
import type { User } from '@/types/database'

export const usersService = {
  /**
   * Redefine a senha de OUTRO usuário (só admin).
   *
   * O PocketBase nativo exige `oldPassword` em qualquer troca de senha —
   * inclusive quando o admin redefine a de outra pessoa. Isso impedia resetar
   * uma senha esquecida. A rota no backend faz a troca com `setPassword`.
   */
  async redefinirSenha(userId: string, password: string): Promise<void> {
    const baseUrl = import.meta.env.VITE_POCKETBASE_URL || ''
    const res = await fetch(`${baseUrl}/backend/v1/usuarios/senha`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: pb.authStore.token,
      },
      body: JSON.stringify({ user_id: userId, password, passwordConfirm: password }),
    })
    if (!res.ok) {
      let msg = 'Não foi possível redefinir a senha.'
      try {
        const body = await res.json()
        if (body?.message) msg = body.message
      } catch {
        /* mantém a mensagem padrão */
      }
      throw new Error(msg)
    }
  },

  /** Troca a PRÓPRIA senha, exigindo a senha atual. */
  async trocarMinhaSenha(oldPassword: string, password: string): Promise<void> {
    const baseUrl = import.meta.env.VITE_POCKETBASE_URL || ''
    const res = await fetch(`${baseUrl}/backend/v1/usuarios/minha-senha`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: pb.authStore.token,
      },
      body: JSON.stringify({ oldPassword, password, passwordConfirm: password }),
    })
    if (!res.ok) {
      let msg = 'Não foi possível trocar a senha.'
      try {
        const body = await res.json()
        if (body?.message) msg = body.message
      } catch {
        /* mantém a mensagem padrão */
      }
      throw new Error(msg)
    }
  },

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
