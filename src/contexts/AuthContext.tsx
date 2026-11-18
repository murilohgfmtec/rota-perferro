import React, { createContext, useContext, useEffect, useState } from 'react'
import pb from '@/lib/pocketbase/client'
import type { User } from '@/types/database'

export type AreaName =
  | 'clients'
  | 'equipments'
  | 'catalog'
  | 'stock'
  | 'service_orders'
  | 'technicians'
  | 'settings'

interface AuthContextType {
  user: User | null
  isLoading: boolean
  isAdmin: boolean
  isTechnician: boolean
  canView: (area: AreaName) => boolean
  canCreate: (area: AreaName) => boolean
  canEdit: (area: AreaName) => boolean
  canDelete: (area: AreaName) => boolean
  login: (email: string, pass: string) => Promise<User>
  logout: () => void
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
        setUser(null)
        setIsLoading(false)
        return
      }

      try {
        const res = await pb.collection('users').authRefresh()
        if (cancelado) return
        setUser(res.record as unknown as User)
      } catch {
        if (cancelado) return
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
    return loggedUser
  }

  const logout = () => {
    pb.authStore.clear()
    setUser(null)
  }

  const isAdmin = user?.role === 'admin' || !user?.role
  const isTechnician = user?.role === 'technician'

  // Permission helpers
  const canView = (area: AreaName): boolean => {
    if (!user) return false
    if (isAdmin) return true
    if (isTechnician) {
      // Technicians can view their dashboard, service orders, clients & equipments list, catalog, stock
      if (area === 'technicians' || area === 'settings') return false
      return true
    }
    // Custom user permissions
    const perms = user.permissions?.[area]
    return Boolean(perms?.view || perms?.create || perms?.edit)
  }

  const canCreate = (area: AreaName): boolean => {
    if (!user) return false
    if (isAdmin) return true
    if (isTechnician) {
      // Technicians cannot create clients, equipments, catalog, stock, or new service orders
      return false
    }
    const perms = user.permissions?.[area]
    return Boolean(perms?.create)
  }

  const canEdit = (area: AreaName): boolean => {
    if (!user) return false
    if (isAdmin) return true
    if (isTechnician) {
      // Technicians can execute assigned service orders (their status & report), but not edit clients, catalog, etc.
      if (area === 'service_orders') return true
      return false
    }
    const perms = user.permissions?.[area]
    return Boolean(perms?.edit)
  }

  const canDelete = (area: AreaName): boolean => {
    if (!user) return false
    if (isAdmin) return true
    if (isTechnician) return false
    const perms = user.permissions?.[area]
    return Boolean(perms?.delete)
  }

  return (
    <AuthContext.Provider
      value={{
        user,
        isLoading,
        isAdmin,
        isTechnician,
        canView,
        canCreate,
        canEdit,
        canDelete,
        login,
        logout,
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
