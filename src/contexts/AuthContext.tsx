import React, { createContext, useContext, useEffect, useState } from 'react'
import pb from '@/lib/pocketbase/client'
import { sessaoOffline } from '@/lib/sessaoOffline'
import type { User } from '@/types/database'

export type AreaName =
  | 'clients'
  | 'equipments'
  | 'catalog'
  | 'stock'
  | 'service_orders'
  | 'technicians'
  | 'settings'
  | 'crm'
  | 'relatorios'
  | 'questionnaires'

interface AuthContextType {
  user: User | null
  isLoading: boolean
  isAdmin: boolean
  isTechnician: boolean
  /** Papel de vendedor (`sales`). Precisa estar no contexto: a tela de OS usa
   *  para esconder iniciar/pausar/finalizar, e sem isso `isSales` vinha
   *  `undefined` — o vendedor via os botões que deveria perder. */
  isSales: boolean
  canView: (area: AreaName) => boolean
  canCreate: (area: AreaName) => boolean
  canEdit: (area: AreaName) => boolean
  canDelete: (area: AreaName) => boolean
  login: (email: string, pass: string) => Promise<User>
  logout: () => void
  /** true quando o app abriu sem internet usando o acesso guardado no aparelho. */
  modoOffline: boolean
  /** Dias restantes de acesso offline (0 quando não há). */
  diasOffline: number
}

/**
 * Diferencia "o servidor recusou o token" (401, sessão inválida de verdade) de
 * "não deu para falar com o servidor" (sem internet, rede caindo).
 * No primeiro caso a sessão cai; no segundo a pessoa continua logada.
 */
function ehFalhaDeRede(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true
  if (err instanceof TypeError) return true // fetch rejeitado por falta de conexão
  const status = (err as { status?: number })?.status
  if (status === 0 || status === undefined) return true
  // 401/403 = token recusado; 5xx = servidor com problema, não é a sessão
  // da pessoa que está errada.
  return status >= 500
}

const AuthContext = createContext<AuthContextType | undefined>(undefined)

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(() => {
    if (pb.authStore.isValid && pb.authStore.record) {
      return pb.authStore.record as unknown as User
    }
    return null
  })
  const [isLoading, setIsLoading] = useState(true)
  // Acesso sem rede: o app abriu com o perfil guardado no aparelho.
  const [modoOffline, setModoOffline] = useState(false)
  const [diasOffline, setDiasOffline] = useState(0)

  useEffect(() => {
    // Sessão persistida no authStore (sem credenciais embutidas no bundle).
    //
    // CONFERIR NO SERVIDOR É OBRIGATÓRIO, não só `pb.authStore.isValid`:
    // `isValid` só olha se o token ainda não venceu pelo relógio local. Quando a
    // senha é trocada (ou o token é revogado), o token continua "válido" para o
    // SDK e o PocketBase passa a responder **lista vazia** para as coleções, sem
    // erro. Foi assim que o sistema inteiro apareceu sem dados em 18/11/2026 e
    // pareceu que tudo tinha sido apagado. O authRefresh confirma no servidor:
    // se falhar, a sessão cai e a pessoa vai para o login sabendo o motivo.
    let cancelado = false

    async function conferirSessao() {
      if (!pb.authStore.isValid || !pb.authStore.record) {
        // Sem token válido: tenta o acesso offline guardado no aparelho.
        // Isso só vale quando NÃO há rede — com rede, a senha é conferida.
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          const guardado = sessaoOffline.ler()
          if (guardado) {
            setUser(guardado.record as unknown as User)
            setModoOffline(true)
            setDiasOffline(sessaoOffline.diasRestantes())
            setIsLoading(false)
            return
          }
        }
        setUser(null)
        setIsLoading(false)
        return
      }

      try {
        const res = await pb.collection('users').authRefresh()
        if (cancelado) return
        setUser(res.record as unknown as User)
      } catch (err: unknown) {
        if (cancelado) return

        // FALHA DE REDE NÃO É SESSÃO INVÁLIDA.
        // Sem internet o authRefresh não chega no servidor e lança erro de rede
        // (status 0 / TypeError), não 401. Derrubar a sessão nesse caso expulsaria
        // o técnico para o login justamente quando ele está sem sinal — e o login
        // também exige rede, então ele ficaria fora do app.
        if (ehFalhaDeRede(err)) {
          // Sem rede: mantém a sessão atual. Se o token estava vencido (o SDK
          // recusa antes de tentar), ainda dá para entrar pelo acesso guardado.
          const guardado = sessaoOffline.ler()
          if (guardado) {
            setUser(guardado.record as unknown as User)
            setModoOffline(true)
            setDiasOffline(sessaoOffline.diasRestantes())
          } else if (pb.authStore.record) {
            setUser(pb.authStore.record as unknown as User)
          }
          return
        }

        // Aqui sim: o servidor respondeu que o token não vale mais.
        pb.authStore.clear()
        setUser(null)
        if (!window.location.pathname.startsWith('/login')) {
          window.location.replace('/login?sessao=expirada')
        }
      } finally {
        if (!cancelado) setIsLoading(false)
      }
    }

    conferirSessao()

    const unsubscribe = pb.authStore.onChange((token, model) => {
      setUser((model as unknown as User) || null)
    })

    return () => {
      cancelado = true
      unsubscribe()
    }
  }, [])

  const login = async (email: string, pass: string): Promise<User> => {
    const res = await pb.collection('users').authWithPassword(email, pass)
    const loggedUser = res.record as unknown as User
    setUser(loggedUser)
    // Login confirmado pelo servidor: guarda o perfil para abrir sem rede depois.
    sessaoOffline.guardar(res.record as unknown as Record<string, unknown>)
    setModoOffline(false)
    setDiasOffline(sessaoOffline.diasRestantes())

    // Havia trabalho feito offline esperando envio? Agora que a sessão é válida
    // de novo, sobe. Sem isto a fila ficaria presa para sempre quando o token
    // vencesse enquanto o técnico estava sem sinal.
    try {
      const { offlineSync } = await import('@/lib/offlineSync')
      const pendentes = await offlineSync.resumo()
      if (pendentes.pendentes > 0) {
        void offlineSync.enviarPendentes()
      }
    } catch {
      /* IndexedDB indisponível: o app segue online normalmente */
    }

    return loggedUser
  }

  const logout = () => {
    pb.authStore.clear()
    // Aparelho compartilhado: sair apaga também o acesso offline.
    sessaoOffline.limpar()
    setUser(null)
    setModoOffline(false)
    setDiasOffline(0)
  }

  const isAdmin = user?.role === 'admin' || !user?.role
  const isTechnician = user?.role === 'technician'
  /**
   * Vendedor: papel próprio (`sales`), não é admin nem técnico.
   *
   * Enxerga a área comercial e o cadastro de clientes; NÃO enxerga OS de
   * campo, estoque, técnicos nem configurações. A agenda dele vem de uma rota
   * própria que devolve só horário — nunca a coleção de OS.
   */
  const isSales = user?.role === 'sales'

  // Permission helpers
  /**
   * Permissão efetiva de leitura.
   *
   * ANTES: técnico e vendedor tinham a lista escrita no código, ignorando o
   * que o administrador marcasse. Isso quebrava o ajuste por usuário — quem
   * recebia uma permissão extra não a via na tela, e quem perdia continuava
   * vendo.
   *
   * AGORA: papel dá o PADRÃO (as tabelas definidas pelo dono em 26/11/2026) e
   * `permissions` do usuário pode sobrescrever. Regra de leitura:
   *   - se o usuário tem a chave da área gravada, ela manda;
   *   - se não tem, vale o padrão do papel;
   *   - admin vê tudo, e `settings` (controle de acesso) é exclusivo do admin —
   *     é a única área que um não-admin nunca recebe por permissão, porque dá
   *     poder sobre todas as outras.
   */
  const podePelaPermissao = (area: AreaName): boolean | null => {
    const perms = user?.permissions?.[area]
    if (!perms) return null
    return Boolean(perms.view || perms.create || perms.edit || perms.delete)
  }

  const PADRAO_TECNICO: AreaName[] = [
    'service_orders',
    'clients',
    'equipments',
    'catalog',
    'stock',
    'technicians',
  ]
  const PADRAO_VENDEDOR: AreaName[] = [
    'service_orders',
    'clients',
    'equipments',
    'catalog',
    'stock',
    'technicians',
    'crm',
  ]

  const canView = (area: AreaName): boolean => {
    if (!user) return false
    if (isAdmin) return true
    // Controle de acesso nunca sai do administrador.
    if (area === 'settings') return false

    // A tela de Configurações serve DUAS coisas: questionário e controle de
    // acesso. Quem tem `questionnaires` entra na tela (e vê só a aba de
    // checklists); a aba de usuários continua exigindo `settings`.
    //
    // TÉCNICO NÃO ENTRA AQUI (pedido do dono em 26/11/2026).
    //
    // Eu tinha deixado `return isTechnician` como padrão, pensando "o técnico
    // precisa ler o checklist para executar a OS". Era confusão minha entre
    // duas coisas diferentes:
    //   - LER o checklist ao executar a OS  -> rota pública, sem permissão;
    //   - ADMINISTRAR checklists (criar, editar, excluir) -> esta permissão.
    // O técnico só precisa da primeira, e ela não depende daqui. Com o padrão
    // `true`, ele abria Configurações e podia editar questionário — o print do
    // dono mostra exatamente isso.
    if (area === 'questionnaires') {
      const daPerm = podePelaPermissao('questionnaires')
      if (daPerm !== null) return daPerm
      return false
    }

    const daPermissao = podePelaPermissao(area)
    if (daPermissao !== null) return daPermissao

    if (isTechnician) return PADRAO_TECNICO.includes(area)
    if (isSales) return PADRAO_VENDEDOR.includes(area)
    return false
  }

  const canCreate = (area: AreaName): boolean => {
    if (!user) return false
    if (isAdmin) return true
    if (area === 'settings') return false
    // Técnico executa, não cadastra — é o padrão do papel. A permissão
    // individual, se gravada, prevalece (o dono pode liberar um caso).
    const perms = user.permissions?.[area]
    if (perms) return Boolean(perms.create)
    return false
  }

  const canEdit = (area: AreaName): boolean => {
    if (!user) return false
    if (isAdmin) return true
    if (area === 'settings') return false
    const perms = user.permissions?.[area]
    if (perms) return Boolean(perms.edit)
    // Padrão do técnico: editar a OS é executar o serviço.
    if (isTechnician) return area === 'service_orders'
    return false
  }

  const canDelete = (area: AreaName): boolean => {
    if (!user) return false
    if (isAdmin) return true
    if (area === 'settings') return false
    const perms = user.permissions?.[area]
    if (perms) return Boolean(perms.delete)
    return false
  }

  return (
    <AuthContext.Provider
      value={{
        user,
        isLoading,
        isAdmin,
        isTechnician,
        isSales,
        canView,
        canCreate,
        canEdit,
        canDelete,
        login,
        logout,
        modoOffline,
        diasOffline,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export const useAuth = () => {
  const context = useContext(AuthContext)
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider')
  }
  return context
}
