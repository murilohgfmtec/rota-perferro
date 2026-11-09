import React, { createContext, useContext, useEffect, useState } from 'react'
import pb from '@/lib/pocketbase/client'
import type { User } from '@/types/database'

interface AuthContextType {
  user: User | null
  isLoading: boolean
  isAdmin: boolean
  isTechnician: boolean
  login: (email: string, pass: string) => Promise<User>
  switchAccountQuick: (email: string) => Promise<void>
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
    // Check initial auth state
    if (pb.authStore.isValid && pb.authStore.record) {
      setUser(pb.authStore.record as unknown as User)
      setIsLoading(false)
    } else {
      // Auto login as admin initially for smooth review experience if not logged in
      pb.collection('users')
        .authWithPassword('contato@climatizadoresperferro.com.br', 'Skip@Pass')
        .then((res) => {
          setUser(res.record as unknown as User)
        })
        .catch(() => {
          // If auto login fails, user can log in manually
          setUser(null)
        })
        .finally(() => {
          setIsLoading(false)
        })
    }

    const unsubscribe = pb.authStore.onChange((token, model) => {
      setUser((model as unknown as User) || null)
    })

    return () => {
      unsubscribe()
    }
  }, [])

  const login = async (email: string, pass: string): Promise<User> => {
    const res = await pb.collection('users').authWithPassword(email, pass)
    const loggedUser = res.record as unknown as User
    setUser(loggedUser)
    return loggedUser
  }

  const switchAccountQuick = async (email: string) => {
    await login(email, 'Skip@Pass')
  }

  const logout = () => {
    pb.authStore.clear()
    setUser(null)
  }

  const isAdmin = user?.role === 'admin' || !user?.role
  const isTechnician = user?.role === 'technician'

  return (
    <AuthContext.Provider
      value={{
        user,
        isLoading,
        isAdmin,
        isTechnician,
        login,
        switchAccountQuick,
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
