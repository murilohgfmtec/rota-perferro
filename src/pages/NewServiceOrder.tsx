import React, { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { serviceOrdersService } from '@/services/serviceOrders'
import { clientsService } from '@/services/clients'
import { equipmentsService } from '@/services/equipments'
import { usersService } from '@/services/users'
import { useAuth } from '@/contexts/AuthContext'
import type { Client, Equipment, User, ServiceType, ServicePriority } from '@/types/database'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { ArrowLeft, Plus, Loader2 } from 'lucide-react'
import { toast } from 'sonner'

export default function NewServiceOrder() {
  const navigate = useNavigate()
  const location = useLocation()
  const { user, isAdmin } = useAuth()
  const prefill = (location.state ?? {}) as { prefillDate?: string; prefillTime?: string }
  const [clients, setClients] = useState<Client[]>([])
  const [equipments, setEquipments] = useState<Equipment[]>([])
  const [technicians, setTechnicians] = useState<User[]>([])
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)

  // Form states
  const [title, setTitle] = useState('')
  const [clientId, setClientId] = useState('')
  const [equipmentId, setEquipmentId] = useState('')
  const [technicianId, setTechnicianId] = useState(isAdmin ? '' : user?.id || '')
  const [serviceType, setServiceType] = useState<ServiceType>('preventive')
  const [priority, setPriority] = useState<ServicePriority>('medium')
  const [scheduledDate, setScheduledDate] = useState(
    prefill.prefillDate || new Date().toISOString().slice(0, 10),
  )
  const [scheduledTime, setScheduledTime] = useState(prefill.prefillTime || '09:00')
  const [description, setDescription] = useState('')

  useEffect(() => {
    async function init() {
      try {
        const [c, e, t] = await Promise.all([
          clientsService.getAll(),
          equipmentsService.getAll(),
          usersService.getTechnicians(),
        ])
        setClients(c)
        setEquipments(e)
        setTechnicians(t)
        if (c.length > 0) setClientId(c[0].id)
      } catch (err) {
        toast.error('Erro ao carregar dados auxiliares.')
      } finally {
        setLoading(false)
      }
    }
    init()
  }, [])

  // Filter equipments by selected client
  const clientEquipments = equipments.filter((eq) => !clientId || eq.client_id === clientId)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!title.trim() || !clientId || !scheduledDate) {
      toast.error('Preencha os campos obrigatórios.')
      return
    }

    setSubmitting(true)
    try {
      // Auto-generate OS order number
      const orderNumber = `OS-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`

      const newOrder = await serviceOrdersService.create({
        order_number: orderNumber,
        title,
        client_id: clientId,
        equipment_id: equipmentId || undefined,
        technician_id: technicianId || undefined,
        service_type: serviceType,
        status: 'open',
        priority,
        scheduled_date: scheduledDate,
        scheduled_time: scheduledTime,
        description,
      })

      toast.success(`Ordem ${orderNumber} criada com sucesso!`)
      navigate(`/servicos/${newOrder.id}`)
    } catch (err) {
      console.error(err)
      toast.error('Erro ao salvar a nova ordem de serviço.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <div className="flex items-center gap-3">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => navigate('/servicos')}
          className="text-slate-300 hover:text-white"
        >
          <ArrowLeft className="w-4 h-4 mr-1.5" />
          Voltar
        </Button>
        <h1 className="text-xl font-bold text-white">Criar Nova Ordem de Serviço</h1>
      </div>

      <div className="bg-[#121926] border border-slate-800 rounded-2xl p-6 shadow-xl">
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label className="text-xs text-slate-300">
              Título da Ordem / Atividade <span className="text-[#81C64D]">*</span>
            </Label>
            <Input
              required
              placeholder="Ex: Manutenção Preventiva e Higienização de Climatizador"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="bg-slate-900 border-slate-700 text-xs text-white"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label className="text-xs text-slate-300">
                Cliente <span className="text-[#81C64D]">*</span>
              </Label>
              <select
                required
                value={clientId}
                onChange={(e) => {
                  setClientId(e.target.value)
                  setEquipmentId('')
                }}
                className="w-full bg-slate-900 border border-slate-700 text-xs rounded-lg px-3 py-2 text-slate-200 focus:outline-none focus:border-[#81C64D]"
              >
                <option value="">Selecione um cliente...</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs text-slate-300">Equipamento (opcional)</Label>
              <select
                value={equipmentId}
                onChange={(e) => setEquipmentId(e.target.value)}
                className="w-full bg-slate-900 border border-slate-700 text-xs rounded-lg px-3 py-2 text-slate-200 focus:outline-none focus:border-[#81C64D]"
              >
                <option value="">Nenhum / Não vinculado</option>
                {clientEquipments.map((eq) => (
                  <option key={eq.id} value={eq.id}>
                    {eq.code} — {eq.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label className="text-xs text-slate-300">
                Técnico Responsável{' '}
                {!isAdmin && (
                  <span className="text-[10px] text-slate-500">(atribuído automaticamente)</span>
                )}
              </Label>
              {isAdmin ? (
                <select
                  value={technicianId}
                  onChange={(e) => setTechnicianId(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-700 text-xs rounded-lg px-3 py-2 text-slate-200 focus:outline-none focus:border-[#81C64D]"
                >
                  <option value="">Não atribuído</option>
                  {technicians.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} {t.vehicle ? `(${t.vehicle})` : ''}
                    </option>
                  ))}
                </select>
              ) : (
                <div className="flex items-center h-9 px-3 rounded-lg bg-slate-900 border border-slate-700 text-xs text-slate-300 opacity-90">
                  <span className="truncate">{user?.name || 'Técnico logado'}</span>
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs text-slate-300">Tipo de Serviço</Label>
              <select
                value={serviceType}
                onChange={(e) => setServiceType(e.target.value as ServiceType)}
                className="w-full bg-slate-900 border border-slate-700 text-xs rounded-lg px-3 py-2 text-slate-200 focus:outline-none focus:border-[#81C64D]"
              >
                <option value="preventive">Preventiva</option>
                <option value="corrective">Corretiva</option>
                <option value="installation">Instalação</option>
                <option value="inspection">Vistoria / Laudo</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <Label className="text-xs text-slate-300">
                Data Agendada <span className="text-[#81C64D]">*</span>
              </Label>
              <Input
                type="date"
                required
                value={scheduledDate}
                onChange={(e) => setScheduledDate(e.target.value)}
                className="bg-slate-900 border-slate-700 text-xs text-white"
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs text-slate-300">Horário</Label>
              <Input
                type="time"
                value={scheduledTime}
                onChange={(e) => setScheduledTime(e.target.value)}
                className="bg-slate-900 border-slate-700 text-xs text-white"
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs text-slate-300">Prioridade</Label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as ServicePriority)}
                className="w-full bg-slate-900 border border-slate-700 text-xs rounded-lg px-3 py-2 text-slate-200 focus:outline-none focus:border-[#81C64D]"
              >
                <option value="low">Baixa</option>
                <option value="medium">Média</option>
                <option value="high">Alta</option>
                <option value="urgent">Urgente</option>
              </select>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs text-slate-300">Descrição / Instruções do Serviço</Label>
            <Textarea
              rows={3}
              placeholder="Descreva detalhes do defeito, histórico do cliente ou instruções de acesso..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="bg-slate-900 border-slate-700 text-xs text-white resize-none"
            />
          </div>

          <div className="pt-4 flex items-center justify-end gap-3 border-t border-slate-800">
            <Button
              type="button"
              variant="ghost"
              onClick={() => navigate('/servicos')}
              className="text-slate-400 hover:text-white text-xs"
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              disabled={submitting}
              className="bg-[#81C64D] hover:bg-[#72b442] text-[#111827] font-semibold text-xs h-9 px-6"
            >
              {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Criar Ordem de Serviço'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  )
}
