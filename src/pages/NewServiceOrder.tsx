import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { serviceOrdersService } from '@/services/serviceOrders'
import { clientsService, type Client } from '@/services/clients'
import { equipmentsService } from '@/services/equipments'
import { usersService } from '@/services/users'
import { useAuth } from '@/contexts/AuthContext'
import pb from '@/lib/pocketbase/client'
import type { Equipment, User, ServiceType, ServicePriority } from '@/types/database'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Card } from '@/components/ui/card'
import {
  ArrowLeft,
  Calendar,
  Clock,
  User as UserIcon,
  Wrench,
  Search,
  Check,
  ChevronDown,
  X,
  AlertTriangle,
  Loader2,
} from 'lucide-react'
import { toast } from 'sonner'

/**
 * RASCUNHO DA OS (para não perder o que foi digitado).
 *
 * POR QUE SÓ OS EQUIPAMENTOS: é a única escolha que custa para refazer — abrir o
 * seletor, procurar entre dezenas, marcar vários. Texto e data a pessoa
 * redigita em segundos. Guardar tudo seria guardar lixo no navegador.
 */
const DRAFT_KEY = 'rota:os:equipamentos'

function readDraftSelection(): string[] {
  try {
    const bruto = localStorage.getItem(DRAFT_KEY)
    if (!bruto) return []
    const v = JSON.parse(bruto)
    return Array.isArray(v) ? (v as string[]) : []
  } catch {
    return []
  }
}

function saveDraftSelection(ids: string[]) {
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify(ids))
  } catch {
    /* navegador sem armazenamento: só não guarda */
  }
}

export default function NewServiceOrder() {
  const navigate = useNavigate()
  const location = useLocation()
  const { user, isAdmin, isTechnician, canCreate } = useAuth()
  const canCreateOS = canCreate('service_orders')

  useEffect(() => {
    if (!canCreateOS) {
      toast.error('Você não tem permissão para cadastrar ordens de serviço.')
      navigate('/servicos', { replace: true })
    }
  }, [canCreateOS, navigate])

  const prefill = (location.state ?? {}) as { prefillDate?: string; prefillTime?: string }
  const [clients, setClients] = useState<Client[]>([])
  const [equipments, setEquipments] = useState<Equipment[]>([])
  const [technicians, setTechnicians] = useState<User[]>([])
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)

  // Form states
  const [customOrderNumber, setCustomOrderNumber] = useState('')
  const [isCheckingNumber, setIsCheckingNumber] = useState(false)
  const [numberDuplicateError, setNumberDuplicateError] = useState<string | null>(null)
  const [title, setTitle] = useState('')
  const [clientId, setClientId] = useState('')
  const [selectedEquipmentIds, setSelectedEquipmentIds] = useState<string[]>(readDraftSelection)
  const [equipmentSearch, setEquipmentSearch] = useState('')
  const [isEquipmentDropdownOpen, setIsEquipmentDropdownOpen] = useState(false)
  /**
   * QUEM ESCOLHE O TÉCNICO (dono, 15/12/2026).
   *
   * Antes: `isAdmin ? '' : user?.id`. Todo mundo que não era admin caía no
   * próprio nome — inclusive o VENDEDOR, que não executa serviço. Era isso que
   * o print 2 mostrava.
   *
   * Agora: admin e vendedor escolhem da lista; só o técnico logado fica travado
   * no próprio nome (ele não escala colega).
   */
  const podeEscolherTecnico = !isTechnician || isAdmin
  const [technicianId, setTechnicianId] = useState(podeEscolherTecnico ? '' : user?.id || '')
  const [serviceType, setServiceType] = useState<ServiceType>('preventive')
  const [priority, setPriority] = useState<ServicePriority>('medium')
  const [scheduledDate, setScheduledDate] = useState(
    prefill.prefillDate || new Date().toISOString().slice(0, 10),
  )
  const [scheduledTime, setScheduledTime] = useState(prefill.prefillTime || '09:00')
  const [description, setDescription] = useState('')
  const [totalValueInput, setTotalValueInput] = useState('')

  useEffect(() => {
    async function init() {
      try {
        const [c, e, t] = await Promise.all([
          clientsService.getAll(),
          equipmentsService.getAll(),
          /**
           * COM ADMINISTRADORES (16/12/2026) — pedido do dono: "para o vendedor,
           * só aparece o técnico para colocar na OS, quero que apareça os admin
           * também".
           *
           * `true` aqui e não na tela Equipe: este é o SELETOR de responsável
           * pela OS, onde qualquer pessoa que possa executar serve. A tela
           * Equipe continua listando só quem é técnico de campo.
           */
          usersService.getTechnicians(true),
        ])
        setClients(c)
        setEquipments(e)
        setTechnicians(t)
        if (c.length > 0) setClientId(c[0].id)

        // Rascunho restaurado pode apontar para equipamento excluído ou de outro
        // cliente (o técnico trocou de cliente e saiu sem salvar). Descarta o que
        // não existe mais e realinha o cliente ao dono dos equipamentos marcados,
        // senão a OS sairia com equipamento de um cliente e cabeçalho de outro.
        const draft = readDraftSelection().filter((id) => e.some((eq) => eq.id === id))
        if (draft.length > 0) {
          const owner = e.find((eq) => eq.id === draft[0])?.client_id
          if (owner && c.some((cl) => cl.id === owner)) setClientId(owner)
          setSelectedEquipmentIds(draft)
        }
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

  // Filtered by search query
  const filteredEquipments = useMemo(() => {
    const termo = equipmentSearch.trim().toLowerCase()
    if (!termo) return clientEquipments
    return clientEquipments.filter(
      (eq) =>
        (eq.brand || '').toLowerCase().includes(termo) ||
        (eq.model || '').toLowerCase().includes(termo) ||
        (eq.serial_number || '').toLowerCase().includes(termo) ||
        (eq.location || '').toLowerCase().includes(termo),
    )
  }, [clientEquipments, equipmentSearch])

  const toggleEquipment = (id: string) => {
    setSelectedEquipmentIds((atual) => {
      const novo = atual.includes(id) ? atual.filter((x) => x !== id) : [...atual, id]
      saveDraftSelection(novo)
      return novo
    })
  }

  const selectedEquipmentLabel = useMemo(() => {
    if (selectedEquipmentIds.length === 0) return ''
    const nomes = selectedEquipmentIds
      .map((id) => {
        const eq = equipments.find((e) => e.id === id)
        if (!eq) return ''
        return [eq.brand, eq.model].filter(Boolean).join(' ')
      })
      .filter(Boolean)
    if (nomes.length === 1) return nomes[0]
    return `${nomes.length} equipamentos: ${nomes.join(', ')}`
  }, [selectedEquipmentIds, equipments])

  const checarNumero = async (valor: string) => {
    const limpo = valor.trim()
    setNumberDuplicateError(null)
    if (!limpo) return
    setIsCheckingNumber(true)
    try {
      const tomado = await serviceOrdersService.isOrderNumberTaken(limpo)
      if (tomado) setNumberDuplicateError(`O número ${limpo} já existe. Escolha outro.`)
    } catch {
      /* falha de rede: deixa o servidor decidir na gravação */
    } finally {
      setIsCheckingNumber(false)
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!clientId) return toast.error('Escolha o cliente.')
    if (!title.trim()) return toast.error('Dê um título à ordem de serviço.')
    if (numberDuplicateError) return toast.error(numberDuplicateError)

    setSubmitting(true)
    try {
      /**
       * NÚMERO: se a pessoa digitou, usa; se não, o servidor gera.
       *
       * O `|| undefined` importa: mandar string vazia faria o PocketBase gravar
       * vazio e o hook não geraria o número — a OS nasceria sem identidade.
       */
      const numero = customOrderNumber.trim() || undefined

      const payload = {
        order_number: numero,
        title: title.trim(),
        client_id: clientId,
        equipment_id: selectedEquipmentIds[0] || undefined,
        equipment_ids: selectedEquipmentIds,
        technician_id: technicianId || undefined,
        service_type: serviceType,
        priority: priority,
        scheduled_date: scheduledDate,
        scheduled_time: scheduledTime || undefined,
        description: description || undefined,
        status: 'open' as const,
        total_value: totalValueInput ? Number(totalValueInput.replace(',', '.')) : 0,
      }

      const criada = await serviceOrdersService.create(
        payload as unknown as Parameters<typeof serviceOrdersService.create>[0],
      )

      /**
       * A FILA PODE TER MOVIDO A DATA — avisar em vez de mentir.
       *
       * A regra é 1 serviço por dia por técnico (decisão do dono): se o dia
       * pedido já tinha serviço, o servidor joga a OS para a próxima vaga. Sem
       * este aviso a pessoa acha que gravou no dia errado por defeito do
       * sistema.
       */
      const gravada = (criada as unknown as { scheduled_date?: string })?.scheduled_date
      if (gravada && gravada !== scheduledDate) {
        toast.warning(
          `O dia ${scheduledDate.split('-').reverse().join('/')} já tinha serviço para esse técnico. A OS entrou na fila para ${gravada.split('-').reverse().join('/')}.`,
          { duration: 8000 },
        )
      } else {
        toast.success('Ordem de serviço criada.')
      }

      saveDraftSelection([])
      navigate('/servicos')
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Não foi possível criar a OS.'
      toast.error(msg)
    } finally {
      setSubmitting(false)
    }
  }

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-xs text-slate-400 p-6">
        <Loader2 className="w-4 h-4 animate-spin" /> Carregando...
      </div>
    )
  }

  return (
    <div className="space-y-4 max-w-3xl">
      <div className="flex items-center gap-2">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => navigate('/servicos')}
          className="text-slate-400 hover:text-white -ml-2"
        >
          <ArrowLeft className="w-4 h-4 mr-1" /> Voltar
        </Button>
      </div>

      <div>
        <h1 className="text-lg font-bold text-white flex items-center gap-2">
          <Wrench className="w-5 h-5 text-[#81C64D]" /> Nova ordem de serviço
        </h1>
        <p className="text-[11px] text-slate-400">
          O dia é conferido pela fila do técnico antes de gravar.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <Card className="bg-[#121926] border-slate-800 p-3 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs text-slate-300">Cliente</Label>
              <select
                value={clientId}
                onChange={(e) => {
                  setClientId(e.target.value)
                  setSelectedEquipmentIds([])
                  saveDraftSelection([])
                }}
                className="w-full bg-slate-900 border border-slate-700 text-xs rounded-lg px-3 py-2 text-slate-200 focus:outline-none focus:border-[#81C64D]"
              >
                <option value="">Escolha o cliente</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs text-slate-300">Número da OS (opcional)</Label>
              <Input
                value={customOrderNumber}
                onChange={(e) => setCustomOrderNumber(e.target.value)}
                onBlur={(e) => void checarNumero(e.target.value)}
                placeholder="Deixe vazio para gerar"
                className="bg-slate-900 border-slate-700 text-xs text-white h-9"
              />
              {isCheckingNumber && (
                <span className="text-[10px] text-slate-500 flex items-center gap-1">
                  <Loader2 className="w-3 h-3 animate-spin" /> Conferindo...
                </span>
              )}
              {numberDuplicateError && (
                <span className="text-[10px] text-rose-300 flex items-center gap-1">
                  <AlertTriangle className="w-3 h-3" /> {numberDuplicateError}
                </span>
              )}
            </div>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs text-slate-300">Título</Label>
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Preventiva CP1400 — Mercadão"
              className="bg-slate-900 border-slate-700 text-xs text-white h-9"
            />
          </div>

          {/* Equipamentos */}
          <div className="space-y-1.5">
            <Label className="text-xs text-slate-300">Equipamento(s)</Label>
            <div className="relative">
              <button
                type="button"
                onClick={() => setIsEquipmentDropdownOpen((v) => !v)}
                className="w-full bg-slate-900 border border-slate-700 text-xs rounded-lg px-3 py-2 text-left text-slate-200 min-h-[36px] flex items-center gap-2"
              >
                <span className="truncate flex-1">
                  {selectedEquipmentLabel || 'Escolher equipamento(s)'}
                </span>
                <ChevronDown className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              </button>

              {isEquipmentDropdownOpen && (
                <div className="absolute z-30 mt-1 w-full bg-[#121926] border border-slate-700 rounded-lg shadow-xl max-h-64 overflow-y-auto">
                  <div className="p-2 border-b border-slate-800 sticky top-0 bg-[#121926]">
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2 top-1/2 -translate-y-1/2" />
                      <Input
                        value={equipmentSearch}
                        onChange={(e) => setEquipmentSearch(e.target.value)}
                        placeholder="Buscar marca, modelo, série"
                        className="bg-slate-900 border-slate-700 text-xs text-white h-8 pl-7"
                      />
                    </div>
                  </div>
                  {filteredEquipments.length === 0 && (
                    <p className="text-[11px] text-slate-500 px-3 py-3 text-center">
                      Nenhum equipamento deste cliente.
                    </p>
                  )}
                  {filteredEquipments.map((eq) => {
                    const marcado = selectedEquipmentIds.includes(eq.id)
                    return (
                      <button
                        key={eq.id}
                        type="button"
                        onClick={() => toggleEquipment(eq.id)}
                        className="w-full text-left px-3 py-2 hover:bg-slate-800/60 flex items-center gap-2 min-h-[40px]"
                      >
                        <span
                          className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                            marcado
                              ? 'bg-[#81C64D] border-[#81C64D]'
                              : 'border-slate-600 bg-slate-900'
                          }`}
                        >
                          {marcado && <Check className="w-3 h-3 text-[#121926]" />}
                        </span>
                        <span className="min-w-0">
                          <span className="block text-[11px] text-white truncate">
                            {[eq.brand, eq.model].filter(Boolean).join(' ')}
                          </span>
                          {eq.serial_number && (
                            <span className="block text-[10px] text-slate-500 truncate">
                              Série {eq.serial_number}
                            </span>
                          )}
                        </span>
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
            {selectedEquipmentIds.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {selectedEquipmentIds.map((id) => {
                  const eq = equipments.find((x) => x.id === id)
                  if (!eq) return null
                  return (
                    <span
                      key={id}
                      className="inline-flex items-center gap-1 text-[10px] bg-slate-800 border border-slate-700 text-slate-200 rounded px-1.5 py-1"
                    >
                      {[eq.brand, eq.model].filter(Boolean).join(' ')}
                      <button type="button" onClick={() => toggleEquipment(id)}>
                        <X className="w-3 h-3 text-slate-400 hover:text-white" />
                      </button>
                    </span>
                  )
                })}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label className="text-xs text-slate-300">Técnico Responsável</Label>
              {podeEscolherTecnico || technicians.length > 0 ? (
                <select
                  value={technicianId}
                  onChange={(e) => setTechnicianId(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-700 text-xs rounded-lg px-3 py-2 text-slate-200 focus:outline-none focus:border-[#81C64D]"
                >
                  <option value="">Não atribuído</option>
                  {technicians.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                      {t.role === 'admin' ? ' (admin)' : ''}
                      {t.vehicle ? ` (${t.vehicle})` : ''}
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
                <option value="inspection">Inspeção / Laudo</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs text-slate-300 flex items-center gap-1">
                <Calendar className="w-3 h-3" /> Data
              </Label>
              <Input
                type="date"
                value={scheduledDate}
                onChange={(e) => setScheduledDate(e.target.value)}
                className="bg-slate-900 border-slate-700 text-xs text-white h-9"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs text-slate-300 flex items-center gap-1">
                <Clock className="w-3 h-3" /> Hora
              </Label>
              <Input
                type="time"
                value={scheduledTime}
                onChange={(e) => setScheduledTime(e.target.value)}
                className="bg-slate-900 border-slate-700 text-xs text-white h-9"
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
            <Label className="text-xs text-slate-300">Descrição do serviço</Label>
            <Textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={3}
              placeholder="O que precisa ser feito, o que o cliente relatou"
              className="bg-slate-900 border-slate-700 text-xs text-slate-200"
            />
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs text-slate-300">Valor total (opcional)</Label>
            <Input
              value={totalValueInput}
              onChange={(e) => setTotalValueInput(e.target.value)}
              placeholder="0,00"
              inputMode="decimal"
              className="bg-slate-900 border-slate-700 text-xs text-white h-9"
            />
          </div>
        </Card>

        <div className="flex items-center gap-2">
          <Button
            type="submit"
            disabled={submitting}
            className="bg-[#81C64D] hover:bg-[#72b442] text-[#121926] font-semibold text-xs h-10 px-5"
          >
            {submitting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <>
                <UserIcon className="w-4 h-4 mr-1.5" /> Criar OS
              </>
            )}
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => navigate('/servicos')}
            className="border-slate-700 text-slate-300 text-xs h-10"
          >
            Cancelar
          </Button>
        </div>
      </form>
    </div>
  )
}
