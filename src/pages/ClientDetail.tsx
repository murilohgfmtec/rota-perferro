import React, { useEffect, useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { clientsService } from '@/services/clients'
import { equipmentsService } from '@/services/equipments'
import { serviceOrdersService } from '@/services/serviceOrders'
import type { Client, Equipment, ServiceOrder } from '@/types/database'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  ArrowLeft,
  Plus,
  MapPin,
  Phone,
  Mail,
  QrCode,
  Wrench,
  ExternalLink,
  Calendar,
  Save,
  Trash2,
  Download,
} from 'lucide-react'
import { generateQRCodeSvg, getPublicEquipmentUrl, downloadQRCodePng } from '@/lib/qrcode'
import { getServiceStatusLabel } from '@/lib/labels'
import { useAuth } from '@/contexts/AuthContext'
import { toast } from 'sonner'

export default function ClientDetail() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { isAdmin, canCreate, canEdit } = useAuth()
  const canCreateEquipment = canCreate('equipments')
  const canEditClient = canEdit('clients')

  const [downloadingQrId, setDownloadingQrId] = useState<string | null>(null)
  const [client, setClient] = useState<Client | null>(null)
  const [equipments, setEquipments] = useState<Equipment[]>([])
  const [orders, setOrders] = useState<ServiceOrder[]>([])
  const [loading, setLoading] = useState(true)

  // New equipment modal
  const [showEqModal, setShowEqModal] = useState(false)
  const [eqCode, setEqCode] = useState('')
  const [eqName, setEqName] = useState('')
  const [eqType, setEqType] = useState('Split Hi-Wall')
  const [eqBrand, setEqBrand] = useState('')
  const [eqModel, setEqModel] = useState('')
  const [eqSerial, setEqSerial] = useState('')
  const [eqBtu, setEqBtu] = useState('12.000 BTU/h')
  const [eqArea, setEqArea] = useState('')
  const [eqDate, setEqDate] = useState('')
  const [savingEq, setSavingEq] = useState(false)

  const loadData = async () => {
    if (!id) return
    try {
      setLoading(true)
      const [c, eqList, allOrders] = await Promise.all([
        clientsService.getById(id),
        equipmentsService.getByClient(id),
        serviceOrdersService.getAll(),
      ])
      setClient(c)
      setEquipments(eqList)
      setOrders(allOrders.filter((o) => o.client_id === id))
    } catch (err) {
      toast.error('Erro ao carregar dados do cliente.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadData()
  }, [id])

  const handleCreateEquipment = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!canCreateEquipment) {
      toast.error(
        'Apenas administradores ou usuários autorizados podem cadastrar novos equipamentos.',
      )
      return
    }
    if (!id || !eqName.trim()) return
    setSavingEq(true)

    try {
      const generatedCode =
        eqCode.trim() || `EQ-${Math.random().toString(36).substring(2, 7).toUpperCase()}`

      await equipmentsService.create({
        client_id: id,
        code: generatedCode,
        name: eqName,
        type: eqType,
        brand: eqBrand,
        model: eqModel,
        serial_number: eqSerial,
        capacity_btu: eqBtu,
        location_area: eqArea,
        installation_date: eqDate,
      })

      toast.success('Equipamento cadastrado com sucesso!')
      setShowEqModal(false)
      setEqCode('')
      setEqName('')
      setEqBrand('')
      setEqModel('')
      setEqArea('')
      loadData()
    } catch (err) {
      toast.error('Erro ao salvar equipamento. O código de identificação deve ser único.')
    } finally {
      setSavingEq(false)
    }
  }

  if (loading || !client) {
    return (
      <div className="flex items-center justify-center min-h-[50vh] text-slate-400 text-sm">
        Carregando ficha do cliente...
      </div>
    )
  }

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      {/* Top back */}
      <div className="flex items-center justify-between">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => navigate('/clientes')}
          className="text-slate-300 hover:text-white"
        >
          <ArrowLeft className="w-4 h-4 mr-1.5" />
          Voltar para Clientes
        </Button>
      </div>

      {/* Client Summary Header */}
      <div className="bg-[#121926] border border-slate-800 rounded-2xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-white">{client.name}</h1>
            {client.company_name && (
              <p className="text-sm text-slate-400 mt-0.5">{client.company_name}</p>
            )}
            {client.document && (
              <p className="text-xs text-slate-500 mt-1">CNPJ / CPF: {client.document}</p>
            )}
          </div>
          {canCreateEquipment && (
            <Button
              onClick={() => setShowEqModal(true)}
              className="bg-[#81C64D] hover:bg-[#72b442] text-[#111827] font-semibold text-xs h-8 shadow-sm"
            >
              <Plus className="w-3.5 h-3.5 mr-1" />
              Novo Equipamento
            </Button>
          )}{' '}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-4 border-t border-slate-800 text-xs text-slate-300">
          <div>
            <strong className="text-slate-400 block mb-1">Endereço de Atendimento:</strong>
            <p>
              {client.address || 'Não cadastrado'}
              {client.neighborhood && ` - ${client.neighborhood}`}
            </p>
            <p>
              {client.city} / {client.state} {client.postal_code && `— CEP: ${client.postal_code}`}
            </p>
          </div>

          <div>
            <strong className="text-slate-400 block mb-1">Canais de Contato:</strong>
            <p>Telefone: {client.phone || '-'}</p>
            <p>E-mail: {client.email || '-'}</p>
          </div>

          <div>
            <strong className="text-slate-400 block mb-1">Observações de Acesso:</strong>
            <p className="text-slate-400">{client.notes || 'Nenhuma restrição cadastrada.'}</p>
          </div>
        </div>
      </div>

      {/* Add Equipment Modal */}
      {showEqModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-fade-in">
          <div className="bg-[#121926] border border-slate-800 rounded-2xl p-6 w-full max-w-lg shadow-2xl space-y-4">
            <h2 className="text-base font-bold text-white">Novo Equipamento para este Cliente</h2>

            <form onSubmit={handleCreateEquipment} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs text-slate-300">Tag / Código Único</Label>
                  <Input
                    placeholder="Ex: EQ-JARD-01"
                    value={eqCode}
                    onChange={(e) => setEqCode(e.target.value)}
                    className="bg-slate-900 border-slate-700 text-xs text-white uppercase font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs text-slate-300">Tipo de Equipamento</Label>
                  <select
                    value={eqType}
                    onChange={(e) => setEqType(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-700 text-xs rounded-lg px-3 py-2 text-slate-200 focus:outline-none focus:border-[#81C64D]"
                  >
                    <option value="Climatizador Portátil">Climatizador Portátil</option>
                    <option value="Climatizador Industrial">
                      Climatizador Industrial (CP600–CP1500)
                    </option>
                    <option value="Climatizador de Parede">Climatizador de Parede</option>
                    <option value="Climatizador de Duto">Climatizador de Duto</option>
                  </select>
                </div>
              </div>

              <div className="space-y-1">
                <Label className="text-xs text-slate-300">
                  Nome / Descrição <span className="text-[#81C64D]">*</span>
                </Label>
                <Input
                  required
                  placeholder="Ex: Climatizador Industrial Galpão 01"
                  value={eqName}
                  onChange={(e) => setEqName(e.target.value)}
                  className="bg-slate-900 border-slate-700 text-xs text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs text-slate-300">Marca / Fabricante</Label>
                  <Input
                    placeholder="Ex: Master / Vortice"
                    value={eqBrand}
                    onChange={(e) => setEqBrand(e.target.value)}
                    className="bg-slate-900 border-slate-700 text-xs text-white"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs text-slate-300">Vazão de Ar (m³/h)</Label>
                  <Input
                    placeholder="Ex: 6000"
                    value={eqBtu}
                    onChange={(e) => setEqBtu(e.target.value)}
                    className="bg-slate-900 border-slate-700 text-xs text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs text-slate-300">Modelo</Label>
                  <Input
                    placeholder="Ex: 42XQC18C5"
                    value={eqModel}
                    onChange={(e) => setEqModel(e.target.value)}
                    className="bg-slate-900 border-slate-700 text-xs text-white"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs text-slate-300">Localização / Cômodo</Label>
                  <Input
                    placeholder="Ex: 2º Andar - Sala TI"
                    value={eqArea}
                    onChange={(e) => setEqArea(e.target.value)}
                    className="bg-slate-900 border-slate-700 text-xs text-white"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-800">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setShowEqModal(false)}
                  className="text-slate-400 hover:text-white text-xs"
                >
                  Cancelar
                </Button>
                <Button
                  type="submit"
                  disabled={savingEq}
                  className="bg-[#81C64D] hover:bg-[#72b442] text-[#111827] font-semibold text-xs h-9 px-5"
                >
                  {savingEq ? 'Salvando...' : 'Salvar Equipamento'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Equipments Grid */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-white flex items-center gap-2">
            <span>Parque de Equipamentos</span>
            <span className="text-xs text-slate-400 font-normal">
              ({equipments.length} cadastrados)
            </span>
          </h2>
        </div>

        {equipments.length === 0 ? (
          <div className="bg-[#121926] border border-slate-800 rounded-2xl p-10 text-center space-y-2">
            <p className="text-xs text-slate-400">
              Nenhum equipamento cadastrado para este cliente ainda.
            </p>
            {isAdmin && (
              <Button
                onClick={() => setShowEqModal(true)}
                variant="outline"
                size="sm"
                className="text-xs border-slate-700 text-slate-300"
              >
                Cadastrar Primeiro Equipamento
              </Button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {equipments.map((eq) => {
              const qrUrl = generateQRCodeSvg(getPublicEquipmentUrl(eq.code || eq.id), 110)
              const eqOrders = orders.filter((o) => o.equipment_id === eq.id)

              return (
                <div
                  key={eq.id}
                  className="bg-[#121926] border border-slate-800 rounded-2xl p-5 flex items-start justify-between gap-4"
                >
                  <div className="space-y-1.5 flex-1 text-xs">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold text-[#81C64D] bg-[#81C64D]/10 px-2 py-0.5 rounded">
                        {eq.code}
                      </span>
                      <span className="text-slate-400">•</span>
                      <span className="text-slate-300 font-medium">{eq.type}</span>
                    </div>

                    <h3 className="text-sm font-bold text-white leading-tight">{eq.name}</h3>

                    <div className="text-slate-400">
                      Marca/Vazão: {eq.brand || '-'} (
                      {eq.capacity_btu ? `${eq.capacity_btu} m³/h` : '-'})
                    </div>
                    <div className="text-slate-400">
                      Local: <strong className="text-slate-200">{eq.location_area || '-'}</strong>
                    </div>

                    <div className="pt-2 flex items-center gap-2">
                      <a
                        href={getPublicEquipmentUrl(eq.code || eq.id)}
                        target="_blank"
                        rel="noreferrer"
                        className="text-[11px] text-[#81C64D] hover:underline flex items-center gap-1 font-medium"
                      >
                        Abrir QR Histórico Público <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  </div>

                  {/* QR Code thumbnail and Download for Admin */}
                  <div className="flex flex-col items-center gap-1.5 shrink-0">
                    <div className="bg-white p-2 rounded-xl text-center border border-slate-700 shadow-sm">
                      <img src={qrUrl} alt="QR Code" className="w-18 h-18" />
                      <span className="text-[9px] font-bold text-slate-800 block mt-0.5">
                        QR Tag
                      </span>
                    </div>
                    {isAdmin && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={downloadingQrId === eq.id}
                        onClick={async () => {
                          try {
                            setDownloadingQrId(eq.id)
                            const qrTarget = getPublicEquipmentUrl(eq.code || eq.id)
                            const sanitizedTag = (eq.code || eq.name || 'climatizador').replace(
                              /[^a-zA-Z0-9_-]/g,
                              '_',
                            )
                            await downloadQRCodePng(qrTarget, `qrcode-${sanitizedTag}.png`, 1024)
                            toast.success(
                              `QR Code de ${eq.code || eq.name} baixado em alta resolução!`,
                            )
                          } catch (err) {
                            console.error(err)
                            toast.error('Erro ao baixar QR Code.')
                          } finally {
                            setDownloadingQrId(null)
                          }
                        }}
                        className="h-7 text-[10px] px-2 bg-slate-900/90 border-slate-700 text-[#81C64D] hover:bg-[#81C64D]/10 hover:text-[#81C64D] hover:border-[#81C64D]/40 font-semibold w-full"
                        title="Baixar QRCode em alta resolução (PNG 1024px)"
                      >
                        <Download className="w-3 h-3 mr-1" />
                        {downloadingQrId === eq.id ? 'Baixando...' : 'PNG 512px+'}
                      </Button>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* Service Orders History for this client */}
      <div className="bg-[#121926] border border-slate-800 rounded-2xl p-6 space-y-4">
        <h2 className="text-sm font-bold text-white uppercase tracking-wider">
          Histórico de Ordens de Serviço do Cliente
        </h2>

        {orders.length === 0 ? (
          <div className="text-xs text-slate-500 py-4 text-center">
            Nenhuma ordem de serviço registrada para este cliente.
          </div>
        ) : (
          <div className="space-y-2">
            {orders.map((o) => (
              <div
                key={o.id}
                onClick={() => navigate(`/servicos/${o.id}`)}
                className="flex items-center justify-between p-3 rounded-xl bg-slate-900 border border-slate-800 hover:border-slate-700 cursor-pointer text-xs"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold text-[#81C64D]">{o.order_number}</span>
                    <span className="text-white font-medium">{o.title}</span>
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    Data: {o.scheduled_date} • Técnico:{' '}
                    {o.expand?.technician_id?.name || 'Não atribuído'}
                  </div>
                </div>
                <div className="text-right">
                  <span
                    className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                      o.status === 'finished'
                        ? 'bg-emerald-500/20 text-emerald-400'
                        : o.status === 'in_progress'
                          ? 'bg-amber-500/20 text-amber-400'
                          : o.status === 'paused'
                            ? 'bg-violet-500/20 text-violet-400'
                            : o.status === 'delayed'
                              ? 'bg-rose-500/20 text-rose-400'
                              : 'bg-sky-500/20 text-sky-400'
                    }`}
                  >
                    {getServiceStatusLabel(o.status).toUpperCase()}
                  </span>{' '}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
