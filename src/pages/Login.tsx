import React, { useState } from 'react'
import { useAuth } from '@/contexts/AuthContext'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import logoPerferro from '@/assets/logos-da-perferro-silmples-verd-azul-1-ea0cb.png'
import { translateAuthError } from '@/lib/pocketbase/errors'

export default function Login() {
  const { login } = useAuth()
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  // Quando a sessão cai (senha trocada em outro dispositivo, token vencido), o
  // cliente do PocketBase manda para cá com ?sessao=expirada. Sem isso a pessoa
  // vê a tela de login sem entender e, pior, antes via o sistema "vazio".
  const [searchParams] = useSearchParams()
  const sessaoExpirada = searchParams.get('sessao') === 'expirada'

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setFormError(null)

    const trimmedEmail = email.trim()
    // Validação de formato de e-mail no cliente
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
    if (!trimmedEmail) {
      const msg = 'Informe seu e-mail de acesso.'
      setFormError(msg)
      toast.error(msg)
      return
    }
    if (!emailRegex.test(trimmedEmail)) {
      const msg = 'Formato de e-mail inválido. Exemplo: usuario@empresa.com.br'
      setFormError(msg)
      toast.error(msg)
      return
    }
    if (!password) {
      const msg = 'Informe sua senha.'
      setFormError(msg)
      toast.error(msg)
      return
    }

    setLoading(true)
    try {
      const usuario = await login(trimmedEmail, password)
      toast.success('Login realizado com sucesso!')
      // PARA ONDE CADA PERFIL VAI AO ENTRAR.
      //
      // BUG (relatado pelo dono em 26/11/2026): "ao abrir pela primeira vez uma
      // conta de vendedor, a página de atividades é aberta ao invés da agenda
      // comercial. A página de atividades não está mais disponível na aba
      // lateral, logo não é possível entrar novamente."
      //
      // Causa: o login mandava TODO mundo para `/` (Painel & Calendário).
      // Tirei o Painel do menu do vendedor — mas ele continuava sendo o destino
      // do login, e aí o vendedor caía numa tela sem item de menu que levasse
      // de volta. Tela alcançável só pelo login é tela perdida.
      //
      // Regra: o vendedor entra na Agenda Comercial, que é a casa dele.
      const vendedor = usuario?.role === 'sales'
      navigate(vendedor ? '/comercial' : '/', { replace: true })
    } catch (err: unknown) {
      const friendlyMsg = translateAuthError(err, 'login')
      setFormError(friendlyMsg)
      toast.error(friendlyMsg)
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
          <h1 className="text-xl font-bold tracking-tight text-white font-display">Rota</h1>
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
              {sessaoExpirada && !formError && (
                <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs">
                  Sua sessão expirou. Isso acontece quando a senha é trocada em outro aparelho ou
                  depois de muito tempo sem uso. Nenhum dado foi perdido — entre novamente com a
                  senha nova.
                </div>
              )}
              {formError && (
                <div className="p-3 rounded-lg bg-red-950/70 border border-red-800 text-red-200 text-xs">
                  {formError}
                </div>
              )}

              <div className="space-y-2">
                <Label htmlFor="email" className="text-slate-300">
                  E-mail
                </Label>
                <Input
                  id="email"
                  type="text"
                  placeholder="seu.email@empresa.com.br"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value)
                    if (formError) setFormError(null)
                  }}
                  required
                  autoComplete="email"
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
                  onChange={(e) => {
                    setPassword(e.target.value)
                    if (formError) setFormError(null)
                  }}
                  required
                  autoComplete="current-password"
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
          </CardContent>
        </Card>

        <p className="text-center text-xs text-slate-400">
          Perferro Climatizadores • Sistema Operacional de Campo
        </p>
      </div>
    </div>
  )
}
