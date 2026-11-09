import React, { useState } from 'react'
import { useAuth } from '@/contexts/AuthContext'
import { useNavigate } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { ShieldCheck, Wrench, ArrowRight, Loader2, KeyRound } from 'lucide-react'
import { toast } from 'sonner'
import logoPerferro from '@/assets/logos-da-perferro-silmples-verd-azul-1-ea0cb.png'

export default function Login() {
  const { login, switchAccountQuick } = useAuth()
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    try {
      await login(email, password)
      toast.success('Login realizado com sucesso!')
      navigate('/')
    } catch (err: unknown) {
      toast.error('Credenciais inválidas. Verifique seu e-mail e senha.')
    } finally {
      setLoading(false)
    }
  }

  const handleQuickLogin = async (targetEmail: string, roleName: string) => {
    setLoading(true)
    try {
      await switchAccountQuick(targetEmail)
      toast.success(`Conectado como ${roleName}!`)
      navigate('/')
    } catch (_) {
      toast.error('Erro ao alternar de conta.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-[#1b263b] via-[#314366] to-[#0d1b2a] p-4 text-white">
      <div className="w-full max-w-md space-y-6">
        {/* Brand Header */}
        <div className="text-center space-y-2">
          <img
            src={logoPerferro}
            alt="Perferro Climatizadores"
            className="h-24 mx-auto object-contain drop-shadow-xl"
          />
          <h1 className="text-xl font-bold tracking-tight text-white font-display">
            Perferro Climatizadores
          </h1>
          <p className="text-sm text-slate-300">Sistema de Gestão de Campo & Ordens de Serviço</p>
        </div>

        {/* Login Form Card */}
        <Card className="border-slate-700/50 bg-[#1e293b]/90 backdrop-blur shadow-2xl text-slate-100">
          <CardHeader>
            <CardTitle className="text-lg text-white">Acessar o Sistema</CardTitle>
            <CardDescription className="text-slate-400">
              Entre com suas credenciais de administrador ou técnico
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="email" className="text-slate-300">
                  E-mail
                </Label>
                <Input
                  id="email"
                  type="email"
                  placeholder="seu.email@empresa.com.br"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  className="bg-slate-900/60 border-slate-700 text-white placeholder:text-slate-500"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="password" className="text-slate-300">
                  Senha
                </Label>
                <Input
                  id="password"
                  type="password"
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  className="bg-slate-900/60 border-slate-700 text-white placeholder:text-slate-500"
                />
              </div>

              <Button
                type="submit"
                disabled={loading}
                className="w-full bg-[#81C64D] hover:bg-[#72b442] text-[#111827] font-semibold h-11"
              >
                {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Entrar no Sistema'}
              </Button>
            </form>

            {/* Quick Demo Access Bar */}
            <div className="mt-6 pt-6 border-t border-slate-700/70 space-y-3">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
                <KeyRound className="w-3.5 h-3.5 text-[#81C64D]" />
                Acesso Rápido de Demonstração
              </div>

              <div className="grid grid-cols-1 gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() =>
                    handleQuickLogin('contato@climatizadoresperferro.com.br', 'Administrador')
                  }
                  className="justify-between border-slate-700 bg-slate-800/70 hover:bg-slate-800 text-slate-200 h-10 text-xs"
                >
                  <span className="flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-[#81C64D]" />
                    <span>
                      Entrar como <strong>Administrador</strong>
                    </span>
                  </span>
                  <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
                </Button>

                <Button
                  type="button"
                  variant="outline"
                  onClick={() =>
                    handleQuickLogin(
                      'carlos.tecnico@climatizadoresperferro.com.br',
                      'Técnico Carlos',
                    )
                  }
                  className="justify-between border-slate-700 bg-slate-800/70 hover:bg-slate-800 text-slate-200 h-10 text-xs"
                >
                  <span className="flex items-center gap-2">
                    <Wrench className="w-4 h-4 text-[#81C64D]" />
                    <span>
                      Entrar como <strong>Técnico Carlos</strong> (Furgão 01)
                    </span>
                  </span>
                  <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
                </Button>

                <Button
                  type="button"
                  variant="outline"
                  onClick={() =>
                    handleQuickLogin('lucas.silva@climatizadoresperferro.com.br', 'Técnico Lucas')
                  }
                  className="justify-between border-slate-700 bg-slate-800/70 hover:bg-slate-800 text-slate-200 h-10 text-xs"
                >
                  <span className="flex items-center gap-2">
                    <Wrench className="w-4 h-4 text-[#81C64D]" />
                    <span>
                      Entrar como <strong>Técnico Lucas</strong> (Furgão 02)
                    </span>
                  </span>
                  <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>

        <p className="text-center text-xs text-slate-400">
          Perferro Climatizadores • Sistema Operacional de Campo
        </p>
      </div>
    </div>
  )
}
