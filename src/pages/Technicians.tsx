import React, { useEffect, useState } from 'react'
import { usersService } from '@/services/users'
import { useAuth } from '@/contexts/AuthContext'
import pb from '@/lib/pocketbase/client'
import { stockService } from '@/services/stock'
import { serviceOrdersService } from '@/services/serviceOrders'
import type { User, StockItem, ServiceOrder } from '@/types/database'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import {
  Plus,
  Wrench,
  Truck,
  Phone,
  Mail,
  Layers,
  ClipboardList,
  ShieldCheck,
  CheckCircle2,
} from 'lucide-react'
import { toast } from 'sonner'

export default function Technicians() {
  // O VENDEDOR VÊ A EQUIPE, MAS NÃO CADASTRA.
  //
  // Pedido do dono (26/11/2026): "na aba de equipe de técnicos os técnicos não
  // aparecem, mas o botão de cadastrar um novo sim. Isso é errado: o vendedor
  // precisa ver os técnicos já cadastrados, mas não pode cadastrar, editar ou
  // apagar".
  //
  // Causa da lista vazia: a tela usava `usersService.getTechnicians()`, e a
  // regra da coleção `users` só deixa um vendedor ler o PRÓPRIO registro — o
  // filtro por `role = technician` voltava vazio. A rota `/backend/v1/equipe/
  // tecnicos` devolve só nome, e-mail, telefone e veículo, que é o que a tela
  // mostra e o que ele precisa para agendar.
  const { isAdmin, canCreate } = useAuth()
  const podeCadastrar = canCreate('technicians')
  const [technicians, setTechnicians] = useState<User[]>([])
  const [stockList, setStockList] = useState<StockItem[]>([])
  const [orders, setOrders] = useState<ServiceOrder[]>([])
  const [loading, setLoading] = useState(true)

  // New tech modal
  const [showModal, setShowModal] = useState(false)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [vehicle, setVehicle] = useState('')
  // Antes vinha preenchido com uma senha fixa ("Skip@Pass"), que ficava escrita
  // no arquivo publicado: todo técnico nascia com a mesma senha e qualquer
  // pessoa que lesse o app sabia qual era. Agora o admin digita, com no mínimo
  // 8 caracteres, e a senha não existe em lugar nenhum do código.
  const [password, setPassword] = useState('')
  const [saving, setSaving] = useState(false)

  const loadData = async () => {
    try {
      setLoading(true)
      // Admin lê a coleção direto; quem não é admin usa a rota da equipe, que
      // devolve só o necessário (nome, contato, veículo) e respeita a regra do
      // servidor.
      const techs = isAdmin
        ? await usersService.getTechnicians()
        : (
            (await fetch(
              `${import.meta.env.VITE_POCKETBASE_URL || ''}/backend/v1/equipe/tecnicos`,
              {
                headers: { Authorization: pb.authStore.token },
              },
            ).then((r) => (r.ok ? r.json() : { items: [] }))) as { items: User[] }
          ).items || []
      const [allStock, allOrders] = await Promise.all([
        stockService.getAll().catch(() => [] as StockItem[]),
        serviceOrdersService.getAll().catch(() => [] as ServiceOrder[]),
      ])
      setTechnicians(techs)
      setStockList(allStock)
      setOrders(allOrders)
    } catch (err) {
      toast.error('Erro ao carregar lista de técnicos.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadData()
  }, [])

  const handleCreateTech = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim() || !email.trim()) return
    if (password.trim().length < 8) {
      toast.error('A senha precisa ter pelo menos 8 caracteres.')
      return
    }
    setSaving(true)
    try {
      await usersService.create({
        name,
        email,
        password,
        passwordConfirm: password,
        role: 'technician',
        vehicle,
        phone,
      })
      toast.success('Técnico cadastrado com sucesso! Login liberado.')
      setShowModal(false)
      setName('')
      setEmail('')
      setPhone('')
      setVehicle('')
      setPassword('')
      loadData()
    } catch (err) {
      toast.error('Erro ao cadastrar técnico. Verifique se o e-mail já existe.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">Equipe de Técnicos</h1>
        </div>

        {/* O botão de cadastrar só existe para quem PODE cadastrar.
            Antes ele aparecia para o vendedor, que então via um botão levando a
            um formulário que o servidor recusaria. */}
        {podeCadastrar && (
          <Button
            onClick={() => setShowModal(true)}
            className="bg-[#81C64D] hover:bg-[#72b442] text-[#111827] font-semibold text-xs h-9"
          >
            <Plus className="w-4 h-4 mr-1.5" />
            Cadastrar Novo Técnico
          </Button>
        )}
      </div>

      {/* Modal New Tech */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-fade-in">
          <div className="bg-[#121926] border border-slate-800 rounded-2xl p-6 w-full max-w-md shadow-2xl space-y-4">
            <h2 className="text-base font-bold text-white">Cadastrar Técnico de Campo</h2>

            <form onSubmit={handleCreateTech} className="space-y-3">
              <div className="space-y-1">
                <Label className="text-xs text-slate-300">
                  Nome Completo <span className="text-[#81C64D]">*</span>
                </Label>
                <Input
                  required
                  placeholder="Ex: Carlos Mendes"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="bg-slate-900 border-slate-700 text-xs text-white"
                />
              </div>

              <div className="space-y-1">
                <Label className="text-xs text-slate-300">
                  E-mail de Login <span className="text-[#81C64D]">*</span>
                </Label>
                <Input
                  required
                  type="email"
                  placeholder="carlos@empresa.com.br"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="bg-slate-900 border-slate-700 text-xs text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs text-slate-300">Telefone / WhatsApp</Label>
                  <Input
                    placeholder="(11) 98888-8888"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="bg-slate-900 border-slate-700 text-xs text-white"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs text-slate-300">
                    Senha de Acesso <span className="text-[#81C64D]">*</span>
                  </Label>
                  <Input
                    required
                    type="password"
                    minLength={8}
                    autoComplete="new-password"
                    placeholder="Mín. 8 caracteres"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="bg-slate-900 border-slate-700 text-xs text-white"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <Label className="text-xs text-slate-300">Veículo / Furgão Atribuído</Label>
                <Input
                  placeholder="Ex: Fiat Strada - Placa BRA-2E19 (Furgão 01)"
                  value={vehicle}
                  onChange={(e) => setVehicle(e.target.value)}
                  className="bg-slate-900 border-slate-700 text-xs text-white"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-800">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setShowModal(false)}
                  className="text-slate-400 hover:text-white text-xs"
                >
                  Cancelar
                </Button>
                <Button
                  type="submit"
                  disabled={saving}
                  className="bg-[#81C64D] hover:bg-[#72b442] text-[#111827] font-semibold text-xs h-9 px-5"
                >
                  {saving ? 'Salvando...' : 'Cadastrar Técnico'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Grid of technicians */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {loading ? (
          <div className="col-span-3 bg-[#121926] border border-slate-800 rounded-xl p-8 text-center text-slate-400 text-sm">
            Carregando equipe de técnicos...
          </div>
        ) : technicians.length === 0 ? (
          <div className="col-span-3 bg-[#121926] border border-slate-800 rounded-xl p-12 text-center text-slate-500 text-sm">
            Nenhum técnico cadastrado ainda.
          </div>
        ) : (
          technicians.map((tech) => {
            const techStockItems = stockList.filter((s) => s.technician_id === tech.id)
            const techOrders = orders.filter((o) => o.technician_id === tech.id)
            const activeOrders = techOrders.filter(
              (o) => o.status === 'in_progress' || o.status === 'open',
            )

            return (
              <div
                key={tech.id}
                className="bg-[#121926] border border-slate-800 rounded-2xl p-5 flex flex-col justify-between space-y-4"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-full bg-[#314366] border border-slate-700 flex items-center justify-center font-bold text-white text-sm">
                        {tech.name.slice(0, 2).toUpperCase()}
                      </div>
                      <div>
                        <h3 className="text-sm font-bold text-white">{tech.name}</h3>
                        <span className="text-[11px] text-emerald-400 font-medium">
                          Técnico de Campo Ativo
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2 mt-4 text-xs text-slate-300">
                    <div className="flex items-center gap-2 text-slate-400">
                      <Mail className="w-3.5 h-3.5 text-slate-500" />
                      <span>{tech.email}</span>
                    </div>
                    {tech.phone && (
                      <div className="flex items-center gap-2 text-slate-400">
                        <Phone className="w-3.5 h-3.5 text-slate-500" />
                        <span>{tech.phone}</span>
                      </div>
                    )}
                    {tech.vehicle && (
                      <div className="flex items-center gap-2 text-slate-300 bg-slate-900/60 p-2 rounded-lg border border-slate-800">
                        <Truck className="w-4 h-4 text-[#81C64D] shrink-0" />
                        <span className="truncate">{tech.vehicle}</span>
                      </div>
                    )}
                  </div>

                  {/* Stock preview */}
                  <div className="mt-4 pt-3 border-t border-slate-800/80 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-400 font-semibold uppercase tracking-wider text-[10px]">
                        Itens no Veículo:
                      </span>
                      <span className="text-[#81C64D] font-bold">
                        {techStockItems.reduce((acc, curr) => acc + (curr.quantity || 0), 0)} un
                      </span>
                    </div>

                    <div className="space-y-1">
                      {techStockItems.slice(0, 3).map((item) => (
                        <div
                          key={item.id}
                          className="flex items-center justify-between text-[11px] p-1.5 bg-slate-900/40 rounded border border-slate-800 text-slate-300"
                        >
                          <span className="truncate mr-2">
                            {item.expand?.catalog_item_id?.name}
                          </span>
                          <span className="font-mono font-bold text-slate-200 shrink-0">
                            {item.quantity} {item.expand?.catalog_item_id?.unit || 'un'}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-800 flex items-center justify-between text-xs">
                  <span className="text-slate-400">
                    Ordens Ativas: <strong className="text-white">{activeOrders.length}</strong>
                  </span>
                  <span className="text-slate-400">
                    Total Atendidas: <strong className="text-white">{techOrders.length}</strong>
                  </span>
                </div>
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}
