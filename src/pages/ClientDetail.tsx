import React, { useEffect, useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { clientsService } from '@/services/clients'
import { equipmentsService } from '@/services/equipments'
import { serviceOrdersService } from '@/services/serviceOrders'
import type { Client, Equipment, ServiceOrder } from '@/types/database'
import { ALLOWED_EQUIPMENT_TYPES } from '@/types/database'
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
  Edit2,
  AlertTriangle,
} from 'lucide-react'
import { generateQRCodeSvg, getPublicEquipmentUrl, downloadQRCodePng } from '@/lib/qrcode'
import { getServiceStatusLabel } from '@/lib/labels'
import { useAuth } from '@/contexts/AuthContext'
import { toast } from 'sonner'
import { validarCpfCnpj } from '@/lib/documento'

export default function ClientDetail() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { isAdmin, canCreate, canEdit, canDelete } = useAuth()
  const canCreateEquipment = canCreate('equipments')
  const canEditEquipment = canEdit('equipments')
  const canDeleteEquipment = canDelete('equipments')
  const canEditClient = canEdit('clients')
  const canDeleteClient = canDelete('clients')

  const [downloadingQrId, setDownloadingQrId] = useState<string | null>(null)
  const [client, setClient] = useState<Client | null>(null)
  const [equipments, setEquipments] = useState<Equipment[]>([])
  const [orders, setOrders] = useState<ServiceOrder[]>([])
  const [loading, setLoading] = useState(true)

  // Edit Client Modal & Delete Client state
  const [showEditClientModal, setShowEditClientModal] = useState(false)
  const [clientForm, setClientForm] = useState<Partial<Client>>({})
  const [savingClient, setSavingClient] = useState(false)
  const [showDeleteClientDialog, setShowDeleteClientDialog] = useState(false)
  const [deletingClient, setDeletingClient] = useState(false)

  // Equipment Modal (create & edit) & Delete Equipment state
  const [showEqModal, setShowEqModal] = useState(false)
  const [editingEqId, setEditingEqId] = useState<string | null>(null)
  const [eqCode, setEqCode] = useState('')
  const [eqName, setEqName] = useState('')
  const [eqType, setEqType] = useState<string>(ALLOWED_EQUIPMENT_TYPES[0])
  const [eqBrand, setEqBrand] = useState('')
  const [eqModel, setEqModel] = useState('')
  const [eqSerial, setEqSerial] = useState('')
  const [eqBtu, setEqBtu] = useState('')
  const [eqArea, setEqArea] = useState('')
  const [eqDate, setEqDate] = useState('')
  const [savingEq, setSavingEq] = useState(false)
  const [equipmentToDelete, setEquipmentToDelete] = useState<Equipment | null>(null)
  const [deletingEq, setDeletingEq] = useState(false)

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
      if (editingEqId) {
        await equipmentsService.update(editingEqId, {
          code: eqCode.trim(),
          name: eqName.trim(),
          type: eqType,
          brand: eqBrand.trim(),
          model: eqModel.trim(),
          serial_number: eqSerial.trim(),
          capacity_btu: eqBtu.trim(),
          location_area: eqArea.trim(),
          installation_date: eqDate,
        })
        toast.success('Equipamento atualizado com sucesso!')
      } else {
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
      }
      setShowEqModal(false)
      setEditingEqId(null)
      setEqCode('')
      setEqName('')
      setEqBrand('')
      setEqModel('')
      setEqSerial('')
      setEqBtu('')
      setEqArea('')
      setEqDate('')
      loadData()
    } catch (err) {
      toast.error('Erro ao salvar equipamento. O código de identificação deve ser único.')
    } finally {
      setSavingEq(false)
    }
  }

  const handleOpenEditEquipment = (eq: Equipment) => {
    setEditingEqId(eq.id)
    setEqCode(eq.code || '')
    setEqName(eq.name || '')
    setEqType(eq.type || ALLOWED_EQUIPMENT_TYPES[0])
    setEqBrand(eq.brand || '')
    setEqModel(eq.model || '')
    setEqSerial(eq.serial_number || '')
    setEqBtu(eq.capacity_btu || '')
    setEqArea(eq.location_area || '')
    setEqDate(eq.installation_date || '')
    setShowEqModal(true)
  }

  const handleDeleteEquipment = async () => {
    if (!equipmentToDelete) return
    setDeletingEq(true)
    try {
      // Verifica se há OS vinculadas
      const linkedOrders = orders.filter(
        (o) =>
          o.equipment_id === equipmentToDelete.id ||
          (Array.isArray(o.equipment_ids) && o.equipment_ids.includes(equipmentToDelete.id)),
      )
      if (linkedOrders.length > 0) {
        toast.error(
          `Não é possível apagar: existem ${linkedOrders.length} ordens de serviço vinculadas a este equipamento.`,
        )
        setDeletingEq(false)
        setEquipmentToDelete(null)
        return
      }

      await equipmentsService.delete(equipmentToDelete.id)
      toast.success('Equipamento excluído com sucesso!')
      setEquipmentToDelete(null)
      loadData()
    } catch (err) {
      toast.error('Erro ao excluir equipamento.')
    } finally {
      setDeletingEq(false)
    }
  }

  const handleOpenEditClient = () => {
    if (!client) return
    setClientForm({
      name: client.name || '',
      company_name: client.company_name || '',
      document: client.document || '',
      phone: client.phone || '',
      email: client.email || '',
      address: client.address || '',
      neighborhood: client.neighborhood || '',
      city: client.city || '',
      state: client.state || '',
      postal_code: client.postal_code || '',
      notes: client.notes || '',
    })
    setShowEditClientModal(true)
  }

  const handleSaveClient = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!client || !clientForm.name?.trim()) return
    if ((clientForm.document || '').trim() !== (client.document || '').trim()) {
      const documento = validarCpfCnpj(clientForm.document)
      if (!documento.valido) {
        toast.error(documento.mensagem)
        return
      }
    }
    setSavingClient(true)
    try {
      const updated = await clientsService.update(client.id, clientForm)
      setClient(updated)
      toast.success('Dados do cliente atualizados!')
      setShowEditClientModal(false)
    } catch {
      toast.error('Erro ao salvar dados do cliente.')
    } finally {
      setSavingClient(false)
    }
  }

  const handleDeleteClient = async () => {
    if (!client) return
    setDeletingClient(true)
    try {
      if (orders.length > 0) {
        toast.error(
          `Não é possível excluir o cliente: existem ${orders.length} ordens de serviço com histórico vinculado a ele.`,
        )
        setDeletingClient(false)
        setShowDeleteClientDialog(false)
        return
      }

      // Se tiver equipamentos e nenhuma OS, remove os equipamentos primeiro
      if (equipments.length > 0) {
        for (const eq of equipments) {
          await equipmentsService.delete(eq.id)
        }
      }

      await clientsService.delete(client.id)
      toast.success('Cliente excluído com sucesso!')
      navigate('/clientes')
    } catch {
      toast.error('Erro ao excluir cliente.')
    } finally {
      setDeletingClient(false)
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
            {!client.document && (
              <p className="text-xs text-amber-300 mt-1 flex items-center gap-1">
                <AlertTriangle className="w-3.5 h-3.5" />
                Cadastro legado sem CPF/CNPJ. Complete o documento quando tiver a informação.
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canEditClient && (
              <Button
                variant="outline"
                size="sm"
                onClick={handleOpenEditClient}
                className="border-slate-700 bg-slate-900 text-slate-200 hover:text-white text-xs h-8"
              >
                <Edit2 className="w-3.5 h-3.5 mr-1 text-[#81C64D]" />
                Editar Cliente
              </Button>
            )}

            {canDeleteClient && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowDeleteClientDialog(true)}
                className="border-rose-900/40 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20 text-xs h-8"
              >
                <Trash2 className="w-3.5 h-3.5 mr-1" />
                Excluir Cliente
              </Button>
            )}

            {canCreateEquipment && (
              <Button
                onClick={() => {
                  setEditingEqId(null)
                  setEqCode('')
                  setEqName('')
                  setEqType(ALLOWED_EQUIPMENT_TYPES[0])
                  setEqBrand('')
                  setEqModel('')
                  setEqSerial('')
                  setEqBtu('')
                  setEqArea('')
                  setEqDate('')
                  setShowEqModal(true)
                }}
                className="bg-[#81C64D] hover:bg-[#72b442] text-[#111827] font-semibold text-xs h-8 shadow-sm"
              >
                <Plus className="w-3.5 h-3.5 mr-1" />
                Novo Equipamento
              </Button>
            )}
          </div>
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
            <h2 className="text-base font-bold text-white">
              {editingEqId ? 'Editar Equipamento' : 'Novo Equipamento para este Cliente'}
            </h2>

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
                    {/* Se estiver editando um equipamento com tipo legado, preserva para visualização */}
                    {editingEqId && eqType && !ALLOWED_EQUIPMENT_TYPES.includes(eqType as any) && (
                      <option value={eqType} disabled>
                        {eqType} (Legado)
                      </option>
                    )}
                    {ALLOWED_EQUIPMENT_TYPES.map((typeOption) => (
                      <option key={typeOption} value={typeOption}>
                        {typeOption}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-1">
                <Label className="text-xs text-slate-300">
                  Nome / Descrição <span className="text-[#81C64D]">*</span>
                </Label>
                <Input
                  required
                  placeholder="Ex: Climatizador de Parede Galpão 01"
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
                  <Label className="text-xs text-slate-300">Localização / Cômodo / Setor</Label>
                  <Input
                    placeholder="Ex: 2º Andar - Sala TI"
                    value={eqArea}
                    onChange={(e) => setEqArea(e.target.value)}
                    className="bg-slate-900 border-slate-700 text-xs text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs text-slate-300">Nº de Série</Label>
                  <Input
                    placeholder="Ex: SN-2024-001"
                    value={eqSerial}
                    onChange={(e) => setEqSerial(e.target.value)}
                    className="bg-slate-900 border-slate-700 text-xs text-white font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs text-slate-300">Data de Instalação</Label>
                  <Input
                    type="date"
                    value={eqDate}
                    onChange={(e) => setEqDate(e.target.value)}
                    className="bg-slate-900 border-slate-700 text-xs text-white"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-800">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    setShowEqModal(false)
                    setEditingEqId(null)
                  }}
                  className="text-slate-400 hover:text-white text-xs"
                >
                  Cancelar
                </Button>
                <Button
                  type="submit"
                  disabled={savingEq}
                  className="bg-[#81C64D] hover:bg-[#72b442] text-[#111827] font-semibold text-xs h-9 px-5"
                >
                  {savingEq
                    ? 'Salvando...'
                    : editingEqId
                      ? 'Atualizar Equipamento'
                      : 'Salvar Equipamento'}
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

                    <div className="pt-2 flex flex-wrap items-center gap-3">
                      <a
                        href={getPublicEquipmentUrl(eq.code || eq.id)}
                        target="_blank"
                        rel="noreferrer"
                        className="text-[11px] text-[#81C64D] hover:underline flex items-center gap-1 font-medium"
                      >
                        Abrir QR Histórico Público <ExternalLink className="w-3 h-3" />
                      </a>

                      {canEditEquipment && (
                        <button
                          type="button"
                          onClick={() => handleOpenEditEquipment(eq)}
                          className="text-[11px] text-slate-300 hover:text-white flex items-center gap-1 font-medium"
                        >
                          <Edit2 className="w-3 h-3 text-[#81C64D]" /> Editar
                        </button>
                      )}

                      {canDeleteEquipment && (
                        <button
                          type="button"
                          onClick={() => setEquipmentToDelete(eq)}
                          className="text-[11px] text-rose-400 hover:text-rose-300 flex items-center gap-1 font-medium"
                        >
                          <Trash2 className="w-3 h-3" /> Excluir
                        </button>
                      )}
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

      {/* Edit Client Modal */}
      {showEditClientModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-fade-in">
          <div className="bg-[#121926] border border-slate-800 rounded-2xl p-6 w-full max-w-lg shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto">
            <h2 className="text-base font-bold text-white">Editar Dados do Cliente</h2>

            <form onSubmit={handleSaveClient} className="space-y-3">
              <div className="space-y-1">
                <Label className="text-xs text-slate-300">
                  Nome do Cliente / Razão Social <span className="text-[#81C64D]">*</span>
                </Label>
                <Input
                  required
                  value={clientForm.name || ''}
                  onChange={(e) => setClientForm({ ...clientForm, name: e.target.value })}
                  className="bg-slate-900 border-slate-700 text-xs text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs text-slate-300">Nome Fantasia</Label>
                  <Input
                    value={clientForm.company_name || ''}
                    onChange={(e) => setClientForm({ ...clientForm, company_name: e.target.value })}
                    className="bg-slate-900 border-slate-700 text-xs text-white"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs text-slate-300">CNPJ / CPF</Label>
                  <Input
                    value={clientForm.document || ''}
                    onChange={(e) => setClientForm({ ...clientForm, document: e.target.value })}
                    className="bg-slate-900 border-slate-700 text-xs text-white"
                  />
                  {!client.document && !clientForm.document?.trim() && (
                    <p className="text-[10px] text-amber-300">
                      Este cadastro é legado. Você pode salvar os demais dados e completar o
                      documento depois.
                    </p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs text-slate-300">Telefone / WhatsApp</Label>
                  <Input
                    value={clientForm.phone || ''}
                    onChange={(e) => setClientForm({ ...clientForm, phone: e.target.value })}
                    className="bg-slate-900 border-slate-700 text-xs text-white"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs text-slate-300">E-mail</Label>
                  <Input
                    type="email"
                    value={clientForm.email || ''}
                    onChange={(e) => setClientForm({ ...clientForm, email: e.target.value })}
                    className="bg-slate-900 border-slate-700 text-xs text-white"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <Label className="text-xs text-slate-300">Endereço Completo</Label>
                <Input
                  value={clientForm.address || ''}
                  onChange={(e) => setClientForm({ ...clientForm, address: e.target.value })}
                  className="bg-slate-900 border-slate-700 text-xs text-white"
                />
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs text-slate-300">Bairro</Label>
                  <Input
                    value={clientForm.neighborhood || ''}
                    onChange={(e) => setClientForm({ ...clientForm, neighborhood: e.target.value })}
                    className="bg-slate-900 border-slate-700 text-xs text-white"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs text-slate-300">Cidade</Label>
                  <Input
                    value={clientForm.city || ''}
                    onChange={(e) => setClientForm({ ...clientForm, city: e.target.value })}
                    className="bg-slate-900 border-slate-700 text-xs text-white"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs text-slate-300">UF / Estado</Label>
                  <Input
                    value={clientForm.state || ''}
                    onChange={(e) => setClientForm({ ...clientForm, state: e.target.value })}
                    className="bg-slate-900 border-slate-700 text-xs text-white uppercase"
                    maxLength={2}
                  />
                </div>
              </div>

              <div className="space-y-1">
                <Label className="text-xs text-slate-300">CEP</Label>
                <Input
                  value={clientForm.postal_code || ''}
                  onChange={(e) => setClientForm({ ...clientForm, postal_code: e.target.value })}
                  className="bg-slate-900 border-slate-700 text-xs text-white"
                />
              </div>

              <div className="space-y-1">
                <Label className="text-xs text-slate-300">Observações de Acesso</Label>
                <Textarea
                  rows={2}
                  value={clientForm.notes || ''}
                  onChange={(e) => setClientForm({ ...clientForm, notes: e.target.value })}
                  className="bg-slate-900 border-slate-700 text-xs text-white resize-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-800">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setShowEditClientModal(false)}
                  className="text-slate-400 hover:text-white text-xs"
                >
                  Cancelar
                </Button>
                <Button
                  type="submit"
                  disabled={savingClient}
                  className="bg-[#81C64D] hover:bg-[#72b442] text-[#111827] font-semibold text-xs h-9 px-5"
                >
                  {savingClient ? 'Salvando...' : 'Salvar Alterações'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Client Confirmation Dialog */}
      {showDeleteClientDialog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-fade-in">
          <div className="bg-[#121926] border border-rose-900/50 rounded-2xl p-6 w-full max-w-md shadow-2xl space-y-4">
            <div className="flex items-center gap-3 text-rose-400">
              <AlertTriangle className="w-6 h-6 shrink-0" />
              <h3 className="text-base font-bold text-white">Excluir Cliente</h3>
            </div>

            <p className="text-xs text-slate-300">
              Tem certeza que deseja excluir o cliente{' '}
              <strong className="text-white">{client.name}</strong>?
            </p>

            {orders.length > 0 ? (
              <div className="p-3 bg-rose-500/10 border border-rose-500/30 rounded-xl text-xs text-rose-300">
                Atenção: Este cliente possui{' '}
                <strong>{orders.length} ordens de serviço vinculadas</strong>. Para preservar o
                histórico da empresa, clientes com ordens de serviço não podem ser apagados.
              </div>
            ) : equipments.length > 0 ? (
              <div className="p-3 bg-amber-500/10 border border-amber-500/30 rounded-xl text-xs text-amber-300">
                Aviso: Este cliente possui{' '}
                <strong>{equipments.length} equipamento(s) cadastrado(s)</strong> sem OS vinculadas.
                Eles serão removidos juntamente com o cliente.
              </div>
            ) : null}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
              <Button
                variant="ghost"
                onClick={() => setShowDeleteClientDialog(false)}
                className="text-slate-400 hover:text-white text-xs"
              >
                Cancelar
              </Button>
              <Button
                onClick={handleDeleteClient}
                disabled={deletingClient || orders.length > 0}
                className="bg-rose-600 hover:bg-rose-700 text-white font-semibold text-xs h-9 px-4 disabled:opacity-50"
              >
                {deletingClient ? 'Excluindo...' : 'Confirmar Exclusão'}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Equipment Confirmation Dialog */}
      {equipmentToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-fade-in">
          <div className="bg-[#121926] border border-rose-900/50 rounded-2xl p-6 w-full max-w-md shadow-2xl space-y-4">
            <div className="flex items-center gap-3 text-rose-400">
              <AlertTriangle className="w-6 h-6 shrink-0" />
              <h3 className="text-base font-bold text-white">Excluir Equipamento</h3>
            </div>

            <p className="text-xs text-slate-300">
              Tem certeza que deseja apagar o climatizador{' '}
              <strong className="text-white">
                {equipmentToDelete.name} ({equipmentToDelete.code})
              </strong>
              ?
            </p>

            <p className="text-xs text-slate-400">
              Esta ação removerá a tag QR e os dados cadastrais deste aparelho. Equipamentos com
              ordens de serviço vinculadas não poderão ser excluídos para resguardar o histórico.
            </p>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
              <Button
                variant="ghost"
                onClick={() => setEquipmentToDelete(null)}
                className="text-slate-400 hover:text-white text-xs"
              >
                Cancelar
              </Button>
              <Button
                onClick={handleDeleteEquipment}
                disabled={deletingEq}
                className="bg-rose-600 hover:bg-rose-700 text-white font-semibold text-xs h-9 px-4"
              >
                {deletingEq ? 'Excluindo...' : 'Confirmar Exclusão'}
              </Button>
            </div>
          </div>
        </div>
      )}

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
