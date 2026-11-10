import React, { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { serviceOrdersService } from '@/services/serviceOrders'
import { serviceReportsService } from '@/services/serviceReports'
import { clientsService } from '@/services/clients'
import { equipmentsService } from '@/services/equipments'
import { usersService } from '@/services/users'
import type {
  ServiceOrder,
  ServiceReport,
  Client,
  Equipment,
  User,
  ServiceOrderStatus,
} from '@/types/database'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import {
  ArrowLeft,
  Calendar,
  Clock,
  Printer,
  QrCode,
  PlayCircle,
  PauseCircle,
  CheckCircle2,
  User as UserIcon,
  MapPin,
  ExternalLink,
  Save,
  Camera,
  ZoomIn,
} from 'lucide-react'
import { generateReportPrintWindow } from '@/lib/pdfReport'
import { generateQRCodeSvg, getPublicEquipmentUrl } from '@/lib/qrcode'
import {
  getServiceTypeLabel,
  getServiceStatusLabel,
  getServiceStatusBadgeClass,
} from '@/lib/labels'
import { useAuth } from '@/contexts/AuthContext'
import { toast } from 'sonner'

export default function ServiceDetail() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { isAdmin } = useAuth()

  const [order, setOrder] = useState<ServiceOrder | null>(null)
  const [report, setReport] = useState<ServiceReport | null>(null)
  const [technicians, setTechnicians] = useState<User[]>([])
  const [orderEquipments, setOrderEquipments] = useState<Equipment[]>([])
  const [loading, setLoading] = useState(true)

  // Editable fields
  const [status, setStatus] = useState<ServiceOrderStatus>('open')
  const [technicianId, setTechnicianId] = useState<string>('')
  const [scheduledDate, setScheduledDate] = useState<string>('')
  const [scheduledTime, setScheduledTime] = useState<string>('')
  const [notes, setNotes] = useState<string>('')
  const [saving, setSaving] = useState(false)
  const [previewPhotoModal, setPreviewPhotoModal] = useState<string | null>(null)

  useEffect(() => {
    async function load() {
      if (!id) return
      try {
        setLoading(true)
        const [ord, allTechs] = await Promise.all([
          serviceOrdersService.getById(id),
          usersService.getTechnicians(),
        ])
        setOrder(ord)
        setStatus(ord.status)
        setTechnicianId(ord.technician_id || '')
        setScheduledDate(ord.scheduled_date || '')
        setScheduledTime(ord.scheduled_time || '')
        setNotes(ord.notes || '')
        setTechnicians(allTechs)

        // Resolve all equipments (via expand or explicit fetch)
        let resolvedEquips: Equipment[] = []
        if (Array.isArray(ord.expand?.equipment_ids) && ord.expand.equipment_ids.length > 0) {
          resolvedEquips = ord.expand.equipment_ids
        } else if (Array.isArray(ord.equipment_ids) && ord.equipment_ids.length > 0) {
          // If expand wasn't populated as array, fetch them
          const fetched = await Promise.all(
            ord.equipment_ids.map((eqId) => equipmentsService.getById(eqId).catch(() => null)),
          )
          resolvedEquips = fetched.filter(Boolean) as Equipment[]
        } else if (ord.expand?.equipment_id) {
          resolvedEquips = [ord.expand.equipment_id]
        } else if (ord.equipment_id) {
          try {
            const single = await equipmentsService.getById(ord.equipment_id)
            if (single) resolvedEquips = [single]
          } catch {
            /* ignore */
          }
        }
        setOrderEquipments(resolvedEquips)

        // Fetch execution report if exists
        const rep = await serviceReportsService.getByServiceOrder(id)
        setReport(rep)
      } catch (err) {
        toast.error('Erro ao carregar os dados da ordem de serviço.')
      } finally {
        setLoading(false)
      }
    }
    load()
  }, [id])

  // Serviço finalizado é imutável para técnicos: só o administrador pode alterar
  const finishedLocked = order?.status === 'finished' && !isAdmin

  // Pausar / Retomar: técnico pausa quando não consegue terminar no dia
  const handlePauseResume = async () => {
    if (!order) return
    const pausing = order.status !== 'paused'
    try {
      const updated = await serviceOrdersService.update(order.id, {
        status: pausing ? 'paused' : 'in_progress',
      })
      setOrder(updated)
      setStatus(updated.status)
      toast.success(pausing ? 'Serviço pausado. Pode ser retomado outro dia.' : 'Serviço retomado!')
    } catch (err) {
      toast.error('Erro ao atualizar o estado do serviço.')
    }
  }

  const handleSave = async () => {
    if (!id || !order) return
    if (finishedLocked) {
      toast.error(
        'Este serviço está Finalizado: somente o administrador pode alterar o estado ou o relatório.',
      )
      return
    }
    setSaving(true)
    try {
      const updated = await serviceOrdersService.update(id, {
        status,
        technician_id: technicianId || undefined,
        // Somente administradores podem alterar o agendamento (data/hora)
        ...(isAdmin
          ? { scheduled_date: scheduledDate, scheduled_time: scheduledTime }
          : { scheduled_date: order.scheduled_date, scheduled_time: order.scheduled_time }),
        notes,
      })
      setOrder(updated)
      toast.success('Ordem de serviço atualizada com sucesso!')
    } catch (err) {
      toast.error('Erro ao atualizar a ordem de serviço.')
    } finally {
      setSaving(false)
    }
  }

  const handlePrintPdf = () => {
    if (!order) return
    generateReportPrintWindow({
      order,
      report,
      equipments:
        orderEquipments.length > 0
          ? orderEquipments
          : order.expand?.equipment_id
            ? [order.expand.equipment_id]
            : [],
      cliente: order.expand?.client_id,
    })
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[50vh] text-slate-400 text-sm">
        Carregando detalhes da OS...
      </div>
    )
  }

  if (!order) {
    return (
      <div className="bg-[#121926] border border-slate-800 rounded-xl p-12 text-center text-slate-400">
        Ordem de serviço não encontrada.
      </div>
    )
  }

  const qrUrl = order.expand?.equipment_id
    ? generateQRCodeSvg(
        getPublicEquipmentUrl(order.expand.equipment_id.code || order.expand.equipment_id.id),
        130,
      )
    : ''

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      {/* Top action bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => navigate('/servicos')}
          className="text-slate-300 hover:text-white w-fit"
        >
          <ArrowLeft className="w-4 h-4 mr-1.5" />
          Voltar para Serviços
        </Button>

        <div className="flex flex-wrap items-center gap-2">
          {/* Button to run execution questionnaire */}
          <Button
            onClick={() => navigate(`/servicos/${order.id}/executar`)}
            className="bg-[#81C64D] hover:bg-[#72b442] text-[#111827] font-semibold text-xs h-9 shadow-md shadow-[#81C64D]/20"
          >
            <PlayCircle className="w-4 h-4 mr-1.5" />
            {report ? 'Editar Relatório de Execução' : 'Executar Serviço (Checklist & Fotos)'}
          </Button>

          {/* PDF Report Print */}
          <Button
            variant="outline"
            onClick={handlePrintPdf}
            className="border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs h-9"
          >
            <Printer className="w-4 h-4 mr-1.5" />
            Imprimir / Gerar PDF
          </Button>
        </div>
      </div>

      {/* Main OS Header Card */}
      <div className="bg-[#121926] border border-slate-800 rounded-2xl p-6 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-800">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="font-mono text-base font-extrabold text-[#81C64D]">
                {order.order_number}
              </span>
              <Badge className="bg-[#314366] text-white border-0 text-xs uppercase font-semibold">
                {getServiceTypeLabel(order.service_type)}
              </Badge>
              <Badge className={getServiceStatusBadgeClass(status)}>
                {getServiceStatusLabel(status).toUpperCase()}
              </Badge>
              {report?.items_used && report.items_used.length > 0 && (
                <div className="flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-[#81C64D]/15 border border-[#81C64D]/30">
                  <span className="text-[10px] text-slate-300">Total da OS:</span>
                  <span className="font-mono text-xs font-bold text-[#81C64D]">
                    R${' '}
                    {report.items_used
                      .reduce((acc, it) => acc + (it.price || 0) * (it.quantity || 0), 0)
                      .toLocaleString('pt-BR', {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}
                  </span>
                </div>
              )}
            </div>
            <h1 className="text-xl font-bold text-white">{order.title}</h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Ações por botão para o técnico / atalhos rápidos */}
            {(order.status === 'open' || order.status === 'delayed') && (
              <Button
                onClick={async () => {
                  try {
                    const updated = await serviceOrdersService.update(order.id, {
                      status: 'in_progress',
                    })
                    setOrder(updated)
                    setStatus(updated.status)
                    toast.success('Serviço iniciado!')
                  } catch {
                    toast.error('Erro ao iniciar o serviço.')
                  }
                }}
                disabled={saving || finishedLocked}
                className="bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs h-9 shadow-md"
              >
                <PlayCircle className="w-3.5 h-3.5 mr-1.5" />
                Iniciar
              </Button>
            )}

            {order.status === 'in_progress' && (
              <Button
                onClick={handlePauseResume}
                disabled={saving || finishedLocked}
                className="border-amber-500/40 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20 text-xs h-9"
              >
                <PauseCircle className="w-3.5 h-3.5 mr-1.5" />
                Pausar
              </Button>
            )}

            {order.status === 'paused' && (
              <Button
                onClick={handlePauseResume}
                disabled={saving || finishedLocked}
                className="border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20 text-xs h-9"
              >
                <PlayCircle className="w-3.5 h-3.5 mr-1.5" />
                Retomar
              </Button>
            )}

            {(order.status === 'in_progress' || order.status === 'paused') && (
              <Button
                onClick={async () => {
                  if (finishedLocked) return
                  // Redireciona para tela de execução para conferir checklist/assinatura
                  navigate(`/servicos/${order.id}/executar`)
                }}
                disabled={saving || finishedLocked}
                className="bg-[#81C64D] hover:bg-[#72b442] text-[#111827] font-semibold text-xs h-9 shadow-md"
              >
                <CheckCircle2 className="w-3.5 h-3.5 mr-1.5" />
                Finalizar
              </Button>
            )}

            {/* Administrador pode salvar alterações gerais */}
            {isAdmin && (
              <Button
                onClick={handleSave}
                disabled={saving || finishedLocked}
                className="bg-[#314366] hover:bg-[#25344f] text-white text-xs h-9 border border-slate-700"
              >
                <Save className="w-3.5 h-3.5 mr-1.5" />
                {saving ? 'Salvando...' : 'Salvar Alterações'}
              </Button>
            )}
          </div>
        </div>

        {/* Quick editable status & assignment grid */}
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 pt-2">
          <div className="space-y-1.5">
            <Label className="text-xs text-slate-400">
              Estado da OS{' '}
              {!isAdmin && (
                <span className="text-[10px] text-slate-500">(controle por botões)</span>
              )}
            </Label>
            {isAdmin ? (
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as ServiceOrderStatus)}
                className="w-full bg-slate-900 border border-slate-700 text-xs rounded-lg px-3 py-2 text-slate-200 focus:outline-none focus:border-[#81C64D]"
              >
                <option value="open">Aberto</option>
                <option value="in_progress">Executando</option>
                <option value="paused">Pausado</option>
                <option value="finished">Finalizado</option>
                <option value="delayed">Atrasado</option>
                <option value="canceled">Cancelado</option>
              </select>
            ) : (
              <div className="flex items-center h-9 px-3 rounded-lg bg-slate-900/60 border border-slate-800 text-xs text-slate-200 font-semibold">
                <Badge className={`${getServiceStatusBadgeClass(status)} text-[10px] px-2 py-0.5`}>
                  {getServiceStatusLabel(status).toUpperCase()}
                </Badge>
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs text-slate-400">
              Técnico Responsável{' '}
              {!isAdmin && <span className="text-[10px] text-slate-500">(somente admin)</span>}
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
              <div className="flex items-center h-9 px-3 rounded-lg bg-slate-900/60 border border-slate-800 text-xs text-slate-300 opacity-80">
                <span className="truncate">
                  {technicians.find((t) => t.id === technicianId)?.name ||
                    order.expand?.technician_id?.name ||
                    'Não atribuído'}
                </span>
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs text-slate-400">
              Data Agendada{' '}
              {!isAdmin && <span className="text-[10px] text-slate-500">(somente admin)</span>}
            </Label>
            {isAdmin ? (
              <Input
                type="date"
                value={scheduledDate}
                onChange={(e) => setScheduledDate(e.target.value)}
                className="bg-slate-900 border-slate-700 text-xs text-slate-200 h-9"
              />
            ) : (
              <div className="flex items-center h-9 px-3 rounded-lg bg-slate-900/60 border border-slate-800 text-xs text-slate-300 opacity-80">
                <Calendar className="w-3.5 h-3.5 mr-1.5 text-slate-500" />
                {scheduledDate ? scheduledDate.split('-').reverse().join('/') : '—'}
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs text-slate-400">
              Horário Previsto{' '}
              {!isAdmin && <span className="text-[10px] text-slate-500">(somente admin)</span>}
            </Label>
            {isAdmin ? (
              <Input
                type="time"
                value={scheduledTime}
                onChange={(e) => setScheduledTime(e.target.value)}
                className="bg-slate-900 border-slate-700 text-xs text-slate-200 h-9"
              />
            ) : (
              <div className="flex items-center h-9 px-3 rounded-lg bg-slate-900/60 border border-slate-800 text-xs text-slate-300 opacity-80">
                <Clock className="w-3.5 h-3.5 mr-1.5 text-slate-500" />
                {scheduledTime || '—'}
              </div>
            )}
          </div>
        </div>

        {order.description && (
          <div className="mt-4 p-3 bg-slate-900/60 rounded-xl border border-slate-800 text-xs text-slate-300">
            <strong className="text-slate-200 block mb-1">
              Instruções / Descrição do Chamado:
            </strong>
            {order.description}
          </div>
        )}
      </div>

      {/* Grid: Cliente + Equipamento e QR Code */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Cliente Card */}
        <div className="bg-[#121926] border border-slate-800 rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between border-b border-slate-800 pb-2">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Dados do Cliente
            </span>
            {order.expand?.client_id && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => navigate(`/clientes/${order.expand?.client_id?.id}`)}
                className="text-xs text-[#81C64D] hover:underline h-7 p-0"
              >
                Ficha Completa
              </Button>
            )}
          </div>

          <div className="space-y-1.5 text-xs">
            <div className="text-sm font-bold text-white">
              {order.expand?.client_id?.name || 'Cliente não vinculado'}
            </div>
            {order.expand?.client_id?.company_name && (
              <div className="text-slate-400">{order.expand.client_id.company_name}</div>
            )}
            <div className="text-slate-400">
              📍 {order.expand?.client_id?.address || 'Endereço não cadastrado'},{' '}
              {order.expand?.client_id?.neighborhood} ({order.expand?.client_id?.city}/
              {order.expand?.client_id?.state})
            </div>
            <div className="text-slate-400">
              📞 {order.expand?.client_id?.phone || '-'} • ✉️{' '}
              {order.expand?.client_id?.email || '-'}
            </div>
          </div>
        </div>

        {/* Equipamento(s) & QR Code Card */}
        <div className="bg-[#121926] border border-slate-800 rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between border-b border-slate-800 pb-2">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                {orderEquipments.length > 1
                  ? `Equipamentos da OS (${orderEquipments.length})`
                  : 'Equipamento & QR Code'}
              </span>
              {orderEquipments.length > 1 && (
                <Badge
                  variant="outline"
                  className="text-[10px] bg-[#81C64D]/15 text-[#81C64D] border-[#81C64D]/40"
                >
                  {orderEquipments.length} aparelhos
                </Badge>
              )}
            </div>
            {orderEquipments.length === 1 && (
              <a
                href={getPublicEquipmentUrl(orderEquipments[0].code || orderEquipments[0].id)}
                target="_blank"
                rel="noreferrer"
                className="text-xs text-[#81C64D] hover:underline flex items-center gap-1"
              >
                Página Pública <ExternalLink className="w-3 h-3" />
              </a>
            )}
          </div>

          {orderEquipments.length > 0 ? (
            <div className="space-y-3">
              {orderEquipments.map((eq, idx) => {
                const eqQr = generateQRCodeSvg(getPublicEquipmentUrl(eq.code || eq.id), 90)
                return (
                  <div
                    key={eq.id || idx}
                    className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-900/60 border border-slate-800/80"
                  >
                    <div className="space-y-1 text-xs flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono font-bold text-[#81C64D] text-xs">
                          {eq.code}
                        </span>
                        <a
                          href={getPublicEquipmentUrl(eq.code || eq.id)}
                          target="_blank"
                          rel="noreferrer"
                          className="text-slate-400 hover:text-[#81C64D] inline-flex items-center gap-0.5 text-[10px]"
                          title="Abrir página pública"
                        >
                          Histórico <ExternalLink className="w-2.5 h-2.5" />
                        </a>
                      </div>
                      <div className="text-sm font-bold text-white truncate">{eq.name}</div>
                      <div className="text-slate-400 text-[11px]">
                        Tipo: {eq.type || '-'} {eq.brand ? `(${eq.brand})` : ''}
                        {eq.capacity_btu ? ` • ${eq.capacity_btu}` : ''}
                      </div>
                      {eq.location_area && (
                        <div className="text-slate-400 text-[11px]">
                          📍 Local: <span className="text-slate-300">{eq.location_area}</span>
                        </div>
                      )}
                    </div>

                    {eqQr && (
                      <div className="bg-white p-1.5 rounded-lg text-center shrink-0 border border-slate-700">
                        <img src={eqQr} alt="QR Code" className="w-16 h-16" />
                        <div className="text-[8px] text-slate-800 font-bold mt-0.5">Escaneie</div>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          ) : (
            <div className="text-xs text-slate-500 py-4 text-center">
              Nenhum equipamento específico vinculado a esta ordem.
            </div>
          )}
        </div>
      </div>

      {/* Relatório de Execução Resumo (se houver) */}
      {report && (
        <div className="bg-[#121926] border border-slate-800 rounded-2xl p-6 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              Relatório de Execução Preenchido
            </h3>
            <span className="text-xs text-slate-400">
              Concluído em: {report.completed_at || '-'}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div className="space-y-2">
              <strong className="text-slate-300 block">Checklist Realizado:</strong>
              <div className="space-y-1.5">
                {report.checklist_data?.map((c, i) => (
                  <div
                    key={i}
                    className="flex items-center justify-between p-2 rounded bg-slate-900 border border-slate-800"
                  >
                    <span className="text-slate-200">{c.question}</span>
                    <Badge
                      className={`text-[10px] ${
                        c.isOk !== false
                          ? 'bg-emerald-500/20 text-emerald-400'
                          : 'bg-rose-500/20 text-rose-400'
                      }`}
                    >
                      {c.isOk !== false ? 'OK' : 'NÃO CONFORME'}
                    </Badge>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <strong className="text-slate-300 block">Peças Utilizadas do Estoque:</strong>
                {report.items_used && report.items_used.length > 0 && (
                  <span className="text-[11px] font-mono text-[#81C64D] font-bold">
                    Total: R${' '}
                    {report.items_used
                      .reduce((acc, it) => acc + (it.price || 0) * (it.quantity || 0), 0)
                      .toLocaleString('pt-BR', {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}
                  </span>
                )}
              </div>
              {report.items_used && report.items_used.length > 0 ? (
                <div className="space-y-1.5">
                  {report.items_used.map((item, idx) => {
                    const equipTag = item.equipment_code
                      ? `${item.equipment_code} — ${item.equipment_name || ''}`
                      : item.equipment_name || ''
                    const itemTotal = (item.price || 0) * (item.quantity || 0)
                    return (
                      <div
                        key={idx}
                        className="flex items-center justify-between p-2 rounded bg-slate-900 border border-slate-800 text-xs"
                      >
                        <div>
                          <div className="text-slate-200 font-medium">{item.name}</div>
                          <div className="flex items-center gap-2 mt-0.5">
                            {equipTag && (
                              <span className="text-[10px] text-[#81C64D] font-semibold">
                                No aparelho: {equipTag}
                              </span>
                            )}
                            <span className="text-[10px] text-slate-400 font-mono">
                              Unit.: R$ {(item.price || 0).toFixed(2)}
                            </span>
                          </div>
                        </div>
                        <div className="text-right">
                          <span className="text-slate-300 font-mono block">
                            {item.quantity} {item.unit || 'un'}
                          </span>
                          <span className="text-[#81C64D] font-mono font-semibold text-[11px]">
                            R$ {itemTotal.toFixed(2)}
                          </span>
                        </div>
                      </div>
                    )
                  })}
                </div>
              ) : (
                <div className="text-slate-500 text-xs">Nenhuma peça utilizada.</div>
              )}

              {report.customer_signature && (
                <div className="pt-2">
                  <strong className="text-slate-300 block mb-1">Assinatura do Cliente:</strong>
                  <div className="bg-white rounded-lg p-2 max-w-xs">
                    <img
                      src={report.customer_signature}
                      alt="Assinatura"
                      className="max-h-16 mx-auto"
                    />
                  </div>
                  <div className="text-[11px] text-slate-400 mt-1">
                    {report.customer_name} ({report.customer_document})
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Fotos do Relatório com indicação do equipamento vinculado */}
          {report.photos &&
            (Array.isArray(report.photos) ? report.photos.length > 0 : Boolean(report.photos)) && (
              <div className="pt-3 border-t border-slate-800 space-y-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-300">
                  <Camera className="w-4 h-4 text-[#81C64D]" />
                  <span>
                    Registro Fotográfico do Serviço (
                    {Array.isArray(report.photos) ? report.photos.length : 1} foto(s)):
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
                  {(Array.isArray(report.photos) ? report.photos : [report.photos]).map(
                    (photoName, idx) => {
                      const photoUrl = serviceReportsService.getFileUrl(report, photoName)

                      // Acha se esta foto pertence a alguma seção de equipamento
                      let eqLabel = ''
                      if (Array.isArray(report.equipment_sections)) {
                        for (const sec of report.equipment_sections) {
                          if (Array.isArray(sec.photos) && sec.photos.includes(photoName)) {
                            eqLabel = sec.equipment_code
                              ? `${sec.equipment_code} (${sec.equipment_name || 'Climatizador'})`
                              : sec.equipment_name || ''
                            break
                          }
                        }
                      }
                      if (!eqLabel && orderEquipments.length === 1) {
                        eqLabel =
                          `${orderEquipments[0].code || ''} ${orderEquipments[0].name}`.trim()
                      }

                      return (
                        <div
                          key={idx}
                          className="group relative rounded-xl overflow-hidden bg-slate-950 border border-slate-800 hover:border-[#81C64D] transition-colors flex flex-col"
                        >
                          <div
                            onClick={() => setPreviewPhotoModal(photoUrl)}
                            className="aspect-video w-full overflow-hidden bg-slate-950 cursor-pointer relative"
                          >
                            <img
                              src={photoUrl}
                              alt={`Foto do relatório ${idx + 1}`}
                              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                            />
                            <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                              <ZoomIn className="w-4 h-4 text-white" />
                            </div>
                          </div>
                          <div className="p-2 bg-slate-900 border-t border-slate-800 text-[11px]">
                            {eqLabel ? (
                              <div
                                className="text-[#81C64D] font-semibold truncate"
                                title={eqLabel}
                              >
                                {eqLabel}
                              </div>
                            ) : (
                              <div className="text-slate-400">Registro Geral</div>
                            )}
                          </div>
                        </div>
                      )
                    },
                  )}
                </div>
              </div>
            )}
        </div>
      )}

      {/* Modal de ampliação de foto da ficha */}
      {previewPhotoModal && (
        <div
          className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4"
          onClick={() => setPreviewPhotoModal(null)}
        >
          <div className="relative max-w-4xl max-h-[90vh] flex flex-col items-center">
            <button
              type="button"
              onClick={() => setPreviewPhotoModal(null)}
              className="absolute -top-10 right-0 text-white hover:text-slate-300 text-xs px-2 py-1 rounded bg-slate-800"
            >
              Fechar (ESC)
            </button>
            <img
              src={previewPhotoModal}
              alt="Ampliação da foto"
              className="max-h-[85vh] max-w-full rounded-lg object-contain shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            />
          </div>
        </div>
      )}
    </div>
  )
}
