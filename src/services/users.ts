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

  /**
   * QUEM PODE RECEBER UMA OS — não é "quem tem papel de técnico".
   *
   * PEDIDO DO DONO (27/11/2026): "a OS deve aceitar qualquer usuário com técnico
   * e não criar um provisório".
   *
   * O PROBLEMA: a lista vinha de `role = "technician"`. Depois que o Adriano
   * virou PERSONALIZADO, ele sumiu do seletor da OS — não sobrou nenhum
   * `technician`, e a tela ficou sem opção. O sistema então "resolvia" com um
   * técnico provisório, que é pior que o erro: cria um cadastro fantasma para
   * uma pessoa que existe.
   *
   * REGRA NOVA, e é a correta: quem recebe OS é quem está ATIVO e tem
   * permissão de OS (`service_orders.view` ou `.edit` marcados). Isso cobre
   * técnico, personalizado com OS (o caso do Adriano) e administrador que
   * executa. Quem não tem nada de OS não aparece — como deve ser.
   *
   * Como a leitura de `users` é restrita (cada um vê a si, admin vê todos),
   * não dá para filtrar `permissions` no servidor por esse filtro: a rota
   * `/equipe/usuarios` já resolve isso e é o que usamos quando disponível.
   */
  async getTechnicians(): Promise<User[]> {
    // 1) tenta a rota de equipe (devolve todos os papéis, ativos).
    const baseUrl = import.meta.env.VITE_POCKETBASE_URL || ''
    try {
      const res = await fetch(`${baseUrl}/backend/v1/equipe/tecnicos`, {
        headers: { Authorization: pb.authStore.token },
      })
      if (res.ok) {
        const corpo = await res.json()
        const lista = (corpo.items || []) as User[]
        if (lista.length) return lista
      }
    } catch {
      /* sem rede ou rota indisponível: cai no filtro abaixo */
    }

    // 2) plano B: coleção direta, aceitando técnico E personalizado.
    // O filtro por perfil de permissão fica no cliente, porque o PocketBase não
    // consulta dentro do JSON `permissions` com segurança.
    const todos = await pb.collection('users').getFullList<User>({
      filter: 'active = true && (role = "technician" || role = "custom" || role = "admin")',
      sort: 'name',
    })
    /**
     * Mesma regra da rota: técnico entra sempre; personalizado entra com
     * permissão de OS; admin (escritório) e vendedor NÃO entram.
     * Ver a explicação completa em `hooks/equipe.js`.
     */
    return todos.filter((u) => {
      if (u.role === 'technician') return true
      if (u.role !== 'custom') return false
      const p = u.permissions?.service_orders
      return Boolean(p?.view || p?.edit || p?.create)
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
