import React, { useEffect, useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { serviceOrdersService } from '@/services/serviceOrders'
import { serviceReportsService } from '@/services/serviceReports'
import { stockService } from '@/services/stock'
import { catalogService } from '@/services/catalog'
import { useAuth } from '@/contexts/AuthContext'
import type {
  ServiceOrder,
  ServiceReport,
  StockItem,
  CatalogItem,
  ChecklistItem,
  UsedItem,
  Equipment,
} from '@/types/database'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { SignaturePad } from '@/components/SignaturePad'
import { questionnaireService } from '@/services/questionnaire'
import { equipmentsService } from '@/services/equipments'
import { getServiceTypeLabel, getServiceStatusLabel } from '@/lib/labels'
import { validateImageFile, compressImage, type ProcessedImage } from '@/lib/imageCompressor'
import { EquipmentExecutionCard } from '@/components/EquipmentExecutionCard'
import {
  ArrowLeft,
  CheckCircle2,
  XCircle,
  Plus,
  Trash2,
  Camera,
  Save,
  PackageCheck,
  AlertCircle,
  Loader2,
  PauseCircle,
  PlayCircle,
  Image as ImageIcon,
  ZoomIn,
  Wrench,
} from 'lucide-react'
import { toast } from 'sonner'

// Checklist padrão de manutenção de climatizador evaporativo (usado quando
// não há questionário personalizado criado no painel de Configurações)
const DEFAULT_CHECKLIST: ChecklistItem[] = [
  {
    question: 'Inspeção e higienização do painel evaporativo / colméia',
    isOk: true,
    answer: 'Painel limpo e saturado uniformemente',
  },
  {
    question: 'Verificação da bomba d\u2019água e da circulação de água',
    isOk: true,
    answer: 'Bomba operando com vazão nominal',
  },
  {
    question: 'Limpeza do distribuidor de água sobre o painel',
    isOk: true,
    answer: 'Distribuidor limpo e sem obstrução',
  },
  {
    question: 'Limpeza do tanque e do filtro de água (drenagem e reenchimento)',
    isOk: true,
    answer: 'Tanque higienizado e água limpa',
  },
  {
    question: 'Verificação do ventilador, correias e rotação do motor',
    isOk: true,
    answer: 'Rotação nominal e sem vibração',
  },
  {
    question: 'Verificação do dreno e da válvula de sangria (purga)',
    isOk: true,
    answer: 'Dreno livre, purga regulada',
  },
  {
    question: 'Nivelamento do equipamento e aperto dos bornes elétricos',
    isOk: true,
    answer: 'Nivelado, conexões firmes e sem oxidação',
  },
]

export default function ExecuteService() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { user, isAdmin } = useAuth()

  const [order, setOrder] = useState<ServiceOrder | null>(null)
  const [orderEquipments, setOrderEquipments] = useState<Equipment[]>([])
  const [existingReport, setExistingReport] = useState<ServiceReport | null>(null)
  const [techStock, setTechStock] = useState<StockItem[]>([])
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)

  // Form execution state
  const [startedAt, setStartedAt] = useState('')
  const [completedAt, setCompletedAt] = useState('')
  const [questionnaireName, setQuestionnaireName] = useState<string | null>(null)
  const [checklist, setChecklist] = useState<ChecklistItem[]>(DEFAULT_CHECKLIST)
  const [usedItems, setUsedItems] = useState<UsedItem[]>([])
  const [technicalSummary, setTechnicalSummary] = useState('')
  const [customerName, setCustomerName] = useState('')
  const [customerDocument, setCustomerDocument] = useState('')
  const [customerSignature, setCustomerSignature] = useState('')

  // Fotos do relatório: fotos já salvas no PocketBase e novas fotos preparadas para envio
  const [existingPhotos, setExistingPhotos] = useState<string[]>([])
  const [deletedPhotos, setDeletedPhotos] = useState<string[]>([])
  const [newPhotos, setNewPhotos] = useState<ProcessedImage[]>([])
  const [processingPhoto, setProcessingPhoto] = useState(false)
  const [previewModalUrl, setPreviewModalUrl] = useState<string | null>(null)

  // Selected piece to add from technician stock (usado quando não há equipamentos vinculados)
  const [selectedStockId, setSelectedStockId] = useState('')
  const [stockQuantityToAdd, setStockQuantityToAdd] = useState(1)

  // Notas e fotos por equipamento em equipment_sections
  const [equipmentNotes, setEquipmentNotes] = useState<Record<string, string>>({})
  const [equipmentPhotoMapping, setEquipmentPhotoMapping] = useState<Record<string, string[]>>({})

  // Load order, report and technician stock
  useEffect(() => {
    async function load() {
      if (!id) return
      try {
        setLoading(true)
        const ord = await serviceOrdersService.getById(id)
        setOrder(ord)

        // Resolve equipments
        let resolvedEquips: Equipment[] = []
        if (Array.isArray(ord.expand?.equipment_ids) && ord.expand.equipment_ids.length > 0) {
          resolvedEquips = ord.expand.equipment_ids
        } else if (Array.isArray(ord.equipment_ids) && ord.equipment_ids.length > 0) {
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

        // Questionário personalizado do painel de Configurações (se houver
        // um ativo para o tipo de serviço, ou o padrão geral '*'):
        // passa a substituir o checklist padrão evaporativo.
        const tpl = await questionnaireService.resolveForServiceType(ord.service_type)
        if (tpl && tpl.questions && tpl.questions.length > 0) {
          setQuestionnaireName(tpl.name)
          setChecklist(
            tpl.questions.map((q) => ({
              question: q.question,
              type: q.type,
              options: q.options,
              required: q.required,
              isOk: q.type === 'check' ? true : undefined,
            })),
          )
        }

        // Find existing report
        const rep = await serviceReportsService.getByServiceOrder(id)
        if (rep) {
          setExistingReport(rep)
          setStartedAt(rep.started_at || '')
          setCompletedAt(rep.completed_at || '')
          if (rep.checklist_data && rep.checklist_data.length > 0) {
            setChecklist(rep.checklist_data)
          }
          if (rep.items_used) {
            setUsedItems(rep.items_used)
          }
          setTechnicalSummary(rep.technical_summary || '')
          setCustomerName(rep.customer_name || '')
          setCustomerDocument(rep.customer_document || '')
          setCustomerSignature(rep.customer_signature || '')

          // Carrega fotos já salvas
          let loadedPhotos: string[] = []
          if (Array.isArray(rep.photos) && rep.photos.length > 0) {
            loadedPhotos = rep.photos
          } else if (typeof rep.photos === 'string' && rep.photos) {
            loadedPhotos = [rep.photos]
          }
          setExistingPhotos(loadedPhotos)

          // Reconstrói seções por equipamento e mapeamento de fotos/notas
          const initialNotes: Record<string, string> = {}
          const initialPhotoMap: Record<string, string[]> = {}

          if (Array.isArray(rep.equipment_sections) && rep.equipment_sections.length > 0) {
            rep.equipment_sections.forEach((sec: any) => {
              if (sec?.equipment_id) {
                if (sec.technical_summary) {
                  initialNotes[sec.equipment_id] = sec.technical_summary
                }
                if (Array.isArray(sec.photos)) {
                  initialPhotoMap[sec.equipment_id] = sec.photos
                }
              }
            })
          } else if (resolvedEquips.length === 1 && loadedPhotos.length > 0) {
            // Se tinha apenas 1 equipamento legado, atribui fotos a ele
            initialPhotoMap[resolvedEquips[0].id] = loadedPhotos
          }

          setEquipmentNotes(initialNotes)
          setEquipmentPhotoMapping(initialPhotoMap)
        } else {
          // Initialize start time
          const nowStr = new Date().toISOString().slice(0, 16).replace('T', ' ')
          setStartedAt(nowStr)
        }

        // Fetch technician's current inventory
        const techIdToQuery = ord.technician_id || user?.id
        if (techIdToQuery) {
          const items = await stockService.getByTechnician(techIdToQuery)
          setTechStock(items)
        }
      } catch (err) {
        toast.error('Erro ao carregar dados de execução.')
      } finally {
        setLoading(false)
      }
    }
    load()
  }, [id, user])

  const handleToggleChecklistOk = (index: number) => {
    setChecklist((prev) =>
      prev.map((item, idx) => (idx === index ? { ...item, isOk: !item.isOk } : item)),
    )
  }

  const handleChecklistAnswerChange = (index: number, answer: string) => {
    setChecklist((prev) => prev.map((item, idx) => (idx === index ? { ...item, answer } : item)))
  }

  // Add piece from technician stock to service
  const handleAddStockItem = () => {
    if (!selectedStockId) return
    const stockRec = techStock.find((s) => s.id === selectedStockId)
    if (!stockRec || !stockRec.expand?.catalog_item_id) return

    const catalogItem = stockRec.expand.catalog_item_id

    if (stockQuantityToAdd > (stockRec.quantity || 0)) {
      toast.warning(
        `Atenção: Estoque atual do técnico é de apenas ${stockRec.quantity} ${catalogItem.unit || 'un'}.`,
      )
    }

    const newItem: UsedItem = {
      catalogItemId: catalogItem.id,
      name: catalogItem.name,
      quantity: stockQuantityToAdd,
      unit: catalogItem.unit || 'un',
      price: catalogItem.price || 0,
      deductedFromStock: true,
    }

    setUsedItems((prev) => [...prev, newItem])
    setSelectedStockId('')
    setStockQuantityToAdd(1)
    toast.success(`${catalogItem.name} adicionado ao serviço!`)
  }

  const handleRemoveUsedItem = (index: number) => {
    setUsedItems((prev) => prev.filter((_, idx) => idx !== index))
  }

  const handleUpdateItemPrice = (index: number, newPrice: number) => {
    setUsedItems((prev) =>
      prev.map((item, idx) => (idx === index ? { ...item, price: newPrice } : item)),
    )
  }

  const handleAddEquipmentItem = (item: UsedItem) => {
    setUsedItems((prev) => [...prev, item])
  }

  // Manipulação de fotos do relatório (captura, compressão e exclusão) vinculando ao equipamento
  const handlePhotoSelect = async (
    e: React.ChangeEvent<HTMLInputElement>,
    equipmentId?: string,
  ) => {
    const files = e.target.files
    if (!files || files.length === 0) return

    const totalCurrentPhotos = existingPhotos.length - deletedPhotos.length + newPhotos.length

    if (totalCurrentPhotos >= 10) {
      toast.error('Limite máximo de 10 fotos por ordem de serviço atingido.')
      e.target.value = ''
      return
    }

    setProcessingPhoto(true)
    let addedCount = 0

    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i]
        const currentCount =
          existingPhotos.length - deletedPhotos.length + newPhotos.length + addedCount

        if (currentCount >= 10) {
          toast.warning('Limite de 10 fotos atingido. Algumas imagens adicionais foram ignoradas.')
          break
        }

        // Validação inicial de extensão e tamanho
        const validation = validateImageFile(file)
        if (!validation.valid) {
          toast.error(validation.error || `Arquivo "${file.name}" inválido.`)
          continue
        }

        try {
          // Otimiza e comprime para JPEG web-ready (~200-400KB)
          const processed = await compressImage(file)
          // Atribui ao equipamento indicado
          processed.equipmentId =
            equipmentId || (orderEquipments.length === 1 ? orderEquipments[0].id : undefined)
          setNewPhotos((prev) => [...prev, processed])
          addedCount++
        } catch (compressErr) {
          const msg =
            compressErr instanceof Error
              ? compressErr.message
              : `Não foi possível processar a imagem "${file.name}".`
          toast.error(msg)
        }
      }

      if (addedCount > 0) {
        const targetEquip = orderEquipments.find((eq) => eq.id === equipmentId)
        const equipLabel = targetEquip ? ` ao aparelho ${targetEquip.code || targetEquip.name}` : ''
        toast.success(
          addedCount === 1
            ? `Foto anexada${equipLabel} e otimizada!`
            : `${addedCount} fotos anexadas${equipLabel} e otimizadas!`,
        )
      }
    } finally {
      setProcessingPhoto(false)
      e.target.value = ''
    }
  }

  const handleRemoveExistingPhoto = (filename: string) => {
    setDeletedPhotos((prev) => [...prev, filename])
    toast.info('Foto marcada para remoção. Salve o relatório para confirmar.')
  }

  const handleUndoRemoveExistingPhoto = (filename: string) => {
    setDeletedPhotos((prev) => prev.filter((f) => f !== filename))
  }

  const handleRemoveNewPhoto = (index: number) => {
    setNewPhotos((prev) => {
      const target = prev[index]
      if (target?.previewUrl) {
        try {
          URL.revokeObjectURL(target.previewUrl)
        } catch {
          /* ignore */
        }
      }
      return prev.filter((_, idx) => idx !== index)
    })
  }

  // Submit and finalize report
  const handleFinalizeReport = async (markFinished: boolean = true) => {
    if (!order || !id) return
    // Serviço finalizado é imutável para técnicos: só o administrador pode alterar
    if (order.status === 'finished' && !isAdmin) {
      toast.error(
        'Este serviço está Finalizado: somente o administrador pode alterar o estado ou o relatório.',
      )
      return
    }
    setSubmitting(true)

    try {
      const nowStr = new Date().toISOString().slice(0, 16).replace('T', ' ')
      const compTime = completedAt || nowStr

      // 1. Constrói seções de equipamentos (equipment_sections)
      // Fotos existentes filtradas pelas que não foram excluídas
      const activeExisting = existingPhotos.filter((p) => !deletedPhotos.includes(p))

      // Prepara seções prévias
      let equipmentSections: any[] = []
      if (orderEquipments.length > 0) {
        equipmentSections = orderEquipments.map((eq) => {
          // Itens usados vinculados a este equipamento
          const eqItems = usedItems.filter(
            (it) => it.equipment_id === eq.id || (!it.equipment_id && orderEquipments.length === 1),
          )
          // Fotos já existentes associadas a este equipamento
          const eqExistingPhotos = (equipmentPhotoMapping[eq.id] || []).filter((p) =>
            activeExisting.includes(p),
          )
          // Para retrocompatibilidade de OS de 1 equipamento sem mapping
          if (eqExistingPhotos.length === 0 && orderEquipments.length === 1) {
            eqExistingPhotos.push(...activeExisting)
          }

          return {
            equipment_id: eq.id,
            equipment_code: eq.code,
            equipment_name: eq.name,
            technical_summary: equipmentNotes[eq.id] || '',
            items_used: eqItems,
            photos: Array.from(new Set(eqExistingPhotos)),
          }
        })
      }

      const reportPayload: Partial<ServiceReport> = {
        service_order_id: id,
        technician_id: order.technician_id || user?.id,
        started_at: startedAt || nowStr,
        completed_at: compTime,
        checklist_data: checklist,
        items_used: usedItems,
        equipment_sections: equipmentSections,
        technical_summary: technicalSummary,
        customer_name: customerName,
        customer_document: customerDocument,
        customer_signature: customerSignature,
      }

      let savedReport: ServiceReport
      const saveOptions = {
        newPhotos: newPhotos.map((p) => p.file),
        deletedPhotos: deletedPhotos,
      }

      if (existingReport) {
        savedReport = await serviceReportsService.update(
          existingReport.id,
          reportPayload,
          saveOptions,
        )
      } else {
        savedReport = await serviceReportsService.create(reportPayload, saveOptions)
        setExistingReport(savedReport)
      }

      // 2. Se houver novas fotos enviadas, o PocketBase gerou nomes de arquivo aleatórios para elas.
      // Vinculamos cada novo arquivo de savedReport.photos à seção do equipamento correspondente.
      if (
        newPhotos.length > 0 &&
        Array.isArray(savedReport.photos) &&
        savedReport.photos.length > 0
      ) {
        // As fotos recém adicionadas no PocketBase são aquelas que estão em savedReport.photos e não estavam em activeExisting
        const newlyUploadedPbPhotos = savedReport.photos.filter((p) => !activeExisting.includes(p))

        if (newlyUploadedPbPhotos.length > 0 && orderEquipments.length > 0) {
          const updatedPhotoMap: Record<string, string[]> = { ...equipmentPhotoMapping }

          // Associa cada novo arquivo na ordem do newPhotos
          newlyUploadedPbPhotos.forEach((pbFilename, idx) => {
            const correspondingNewPhoto = newPhotos[idx]
            const targetEquipId =
              correspondingNewPhoto?.equipmentId ||
              (orderEquipments.length === 1 ? orderEquipments[0].id : orderEquipments[0]?.id)
            if (targetEquipId) {
              if (!updatedPhotoMap[targetEquipId]) {
                updatedPhotoMap[targetEquipId] = []
              }
              if (!updatedPhotoMap[targetEquipId].includes(pbFilename)) {
                updatedPhotoMap[targetEquipId].push(pbFilename)
              }
            }
          })

          // Atualiza as seções com esses arquivos vinculados
          const updatedSections = orderEquipments.map((eq) => {
            const eqItems = usedItems.filter(
              (it) =>
                it.equipment_id === eq.id || (!it.equipment_id && orderEquipments.length === 1),
            )
            const photosForEq = (updatedPhotoMap[eq.id] || []).filter((p) =>
              (savedReport.photos as string[]).includes(p),
            )
            return {
              equipment_id: eq.id,
              equipment_code: eq.code,
              equipment_name: eq.name,
              technical_summary: equipmentNotes[eq.id] || '',
              items_used: eqItems,
              photos: photosForEq,
            }
          })

          // Persiste o mapeamento atualizado no relatório
          savedReport = await serviceReportsService.update(savedReport.id, {
            equipment_sections: updatedSections,
          })
          setEquipmentPhotoMapping(updatedPhotoMap)
        }
      }

      // Atualiza estado local de fotos
      if (Array.isArray(savedReport.photos)) {
        setExistingPhotos(savedReport.photos)
      } else if (typeof savedReport.photos === 'string' && savedReport.photos) {
        setExistingPhotos([savedReport.photos])
      } else {
        setExistingPhotos([])
      }
      setDeletedPhotos([])
      setNewPhotos([])

      // Deduct items from technician stock automatically
      if (order.technician_id) {
        for (const item of usedItems) {
          if (item.catalogItemId && item.deductedFromStock) {
            await stockService.deductTechnicianStock(
              order.technician_id,
              item.catalogItemId,
              item.quantity,
            )
          }
        }
      }

      // If finishing, mark OS status as 'finished'
      if (markFinished) {
        await serviceOrdersService.update(order.id, {
          status: 'finished',
        })
        toast.success('Ordem de serviço finalizada e peças baixadas do estoque com sucesso!')
      } else {
        await serviceOrdersService.update(order.id, {
          status: 'in_progress',
        })
        toast.success('Relatório de execução salvo com sucesso!')
      }

      navigate(`/servicos/${order.id}`)
    } catch (err) {
      console.error('Erro detalhado ao salvar relatório:', err)
      let detailedMsg = 'Erro ao salvar relatório de execução.'
      if (err && typeof err === 'object') {
        const errorObj = err as {
          response?: { data?: Record<string, { message?: string }> }
          data?: { data?: Record<string, { message?: string }> }
          message?: string
        }
        const dataObj = errorObj.response?.data || errorObj.data?.data
        if (dataObj && typeof dataObj === 'object') {
          const parts = Object.entries(dataObj).map(
            ([field, val]) => `${field}: ${val?.message || JSON.stringify(val)}`,
          )
          if (parts.length > 0) {
            detailedMsg = `Erro ao salvar: ${parts.join(' | ')}`
          }
        } else if (errorObj.message) {
          detailedMsg = `Erro ao salvar: ${errorObj.message}`
        }
      }
      toast.error(detailedMsg)
    } finally {
      setSubmitting(false)
    }
  }

  if (loading || !order) {
    return (
      <div className="flex items-center justify-center min-h-[50vh] text-slate-400 text-sm">
        Carregando formulário de execução...
      </div>
    )
  }

  // Valor total da OS somando todos os itens utilizados com seus preços e quantidades atuais
  const totalOrderValue = (usedItems || []).reduce(
    (acc, it) => acc + (Number(it.price) || 0) * (Number(it.quantity) || 0),
    0,
  )

  // Serviço finalizado: apenas administrador pode alterar estado ou relatório
  const finishedLocked = order.status === 'finished' && !isAdmin

  // Pausar / Retomar: técnico pausa quando não consegue terminar no dia
  const handlePauseResume = async () => {
    if (!order) return
    const pausing = order.status !== 'paused'
    try {
      const updated = await serviceOrdersService.update(order.id, {
        status: pausing ? 'paused' : 'in_progress',
      })
      setOrder(updated)
      toast.success(pausing ? 'Serviço pausado. Você pode retomar outro dia.' : 'Serviço retomado!')
    } catch (err) {
      toast.error('Erro ao atualizar o estado do serviço.')
    }
  }

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => navigate(`/servicos/${order.id}`)}
          className="text-slate-300 hover:text-white w-fit"
        >
          <ArrowLeft className="w-4 h-4 mr-1.5" />
          Voltar para a Ordem
        </Button>

        <div className="flex flex-wrap items-center gap-2">
          {/* Botão Iniciar: visível quando Aberto (ou atrasado) */}
          {(order.status === 'open' || order.status === 'delayed') && (
            <Button
              type="button"
              onClick={async () => {
                try {
                  const updated = await serviceOrdersService.update(order.id, {
                    status: 'in_progress',
                  })
                  setOrder(updated)
                  toast.success('Serviço iniciado!')
                } catch {
                  toast.error('Erro ao iniciar serviço.')
                }
              }}
              disabled={submitting || finishedLocked}
              className="bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs h-9 shadow-md"
            >
              <PlayCircle className="w-4 h-4 mr-1.5" />
              Iniciar
            </Button>
          )}

          {/* Botão Pausar: visível quando Executando */}
          {order.status === 'in_progress' && (
            <Button
              type="button"
              variant="outline"
              onClick={handlePauseResume}
              disabled={submitting || finishedLocked}
              className="border-amber-500/40 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20 text-xs h-9"
            >
              <PauseCircle className="w-4 h-4 mr-1.5" />
              Pausar
            </Button>
          )}

          {/* Botão Retomar: visível quando Pausado */}
          {order.status === 'paused' && (
            <Button
              type="button"
              variant="outline"
              onClick={handlePauseResume}
              disabled={submitting || finishedLocked}
              className="border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20 text-xs h-9"
            >
              <PlayCircle className="w-4 h-4 mr-1.5" />
              Retomar
            </Button>
          )}

          <Button
            type="button"
            variant="outline"
            onClick={() => handleFinalizeReport(false)}
            disabled={submitting || finishedLocked}
            className="border-slate-700 bg-slate-800 text-slate-200 text-xs h-9"
          >
            <Save className="w-4 h-4 mr-1.5" />
            Salvar Rascunho
          </Button>

          {/* Finalizar serviço: permitido quando em andamento ou pausado (ou para admin em qualquer momento não finalizado) */}
          {(order.status === 'in_progress' || order.status === 'paused' || isAdmin) && (
            <Button
              type="button"
              onClick={() => handleFinalizeReport(true)}
              disabled={submitting || finishedLocked}
              className="bg-[#81C64D] hover:bg-[#72b442] text-[#111827] font-semibold text-xs h-9 shadow-md shadow-[#81C64D]/20"
            >
              {submitting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4 mr-1.5" />
                  Finalizar
                </>
              )}
            </Button>
          )}
        </div>
      </div>

      {finishedLocked && (
        <div className="bg-rose-950/30 border border-rose-900/50 rounded-2xl p-4 flex items-center gap-3 text-xs text-rose-300">
          <AlertCircle className="w-4 h-4 shrink-0" />
          Este serviço está <strong>Finalizado</strong>: somente o administrador pode alterar o
          estado ou o relatório.
        </div>
      )}

      {order.status === 'paused' && !finishedLocked && (
        <div className="bg-amber-500/10 border border-amber-500/30 rounded-2xl p-4 flex items-center gap-3 text-xs text-amber-300">
          <PauseCircle className="w-4 h-4 shrink-0" />
          Serviço <strong>Pausado</strong>: o trabalho pode ser retomado outro dia sem perder o
          relatório preenchido.
        </div>
      )}

      {/* Service Order Banner */}
      <div className="bg-[#121926] border border-slate-800 rounded-2xl p-5 space-y-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="font-mono text-xs font-extrabold text-[#81C64D]">
                {order.order_number}
              </span>
              <span className="text-xs text-slate-400">•</span>
              <span className="text-xs text-slate-300 font-medium">
                {order.expand?.client_id?.name}
              </span>
              <span className="text-slate-400">•</span>
              <span className="text-[10px] uppercase font-semibold text-[#81C64D] bg-[#81C64D]/10 px-2 py-0.5 rounded">
                {getServiceTypeLabel(order.service_type)}
              </span>
              <span className="text-[10px] uppercase font-semibold text-slate-300 bg-slate-800 px-2 py-0.5 rounded">
                {getServiceStatusLabel(order.status)}
              </span>
            </div>
            <h1 className="text-lg font-bold text-white mt-1">{order.title}</h1>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
            <div className="px-3.5 py-2 rounded-xl bg-slate-900 border border-[#81C64D]/40 text-left sm:text-right">
              <span className="text-[11px] text-slate-400 block">Valor Total da OS:</span>
              <span className="text-base font-extrabold text-[#81C64D] font-mono">
                R${' '}
                {totalOrderValue.toLocaleString('pt-BR', {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}
              </span>
            </div>
            <div className="text-left md:text-right text-xs text-slate-400">
              <div>
                Técnico:{' '}
                <strong className="text-white">
                  {order.expand?.technician_id?.name || 'Técnico'}
                </strong>
              </div>
              <div>Data Agendada: {order.scheduled_date}</div>
            </div>
          </div>
        </div>

        {/* Equipamentos Vinculados */}
        {orderEquipments.length > 0 && (
          <div className="pt-2 border-t border-slate-800">
            <div className="flex items-center gap-2 mb-2">
              <Wrench className="w-3.5 h-3.5 text-[#81C64D]" />
              <span className="text-xs font-semibold text-slate-300">
                {orderEquipments.length > 1
                  ? `Equipamentos atendidos nesta OS (${orderEquipments.length}):`
                  : 'Equipamento atendido:'}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
              {orderEquipments.map((eq) => (
                <div
                  key={eq.id}
                  className="p-2.5 rounded-xl bg-slate-900/80 border border-slate-800 flex flex-col justify-between"
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-mono font-bold text-[#81C64D] text-xs">{eq.code}</span>
                    {eq.type && (
                      <span className="text-[10px] text-slate-400 truncate">{eq.type}</span>
                    )}
                  </div>
                  <div className="text-xs font-semibold text-white truncate mt-0.5">{eq.name}</div>
                  {eq.location_area && (
                    <div className="text-[11px] text-slate-400 truncate mt-0.5">
                      📍 {eq.location_area}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* 1. Checklist Técnico */}
      <div className="bg-[#121926] border border-slate-800 rounded-2xl p-6 space-y-4">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div>
            <h2 className="text-sm font-bold text-white uppercase tracking-wider flex items-center gap-2">
              <span className="flex items-center justify-center w-5 h-5 rounded-full bg-[#81C64D] text-[#121926] text-xs font-extrabold">
                1
              </span>
              Questionário & Checklist de Manutenção
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Marque o status de cada item inspecionado e adicione notas de leitura
            </p>
          </div>
        </div>

        {questionnaireName && (
          <div className="text-[11px] text-[#81C64D] bg-[#81C64D]/10 border border-[#81C64D]/30 rounded-lg px-3 py-2">
            Questionário personalizado aplicado: <strong>{questionnaireName}</strong> (criado no
            painel de Configurações do administrador)
          </div>
        )}
        <div className="space-y-3">
          {checklist.map((item, index) => {
            const isCheck = (item.type || 'check') === 'check'
            return (
              <div
                key={index}
                className={`p-3.5 rounded-xl border transition-colors flex flex-col sm:flex-row sm:items-start justify-between gap-3 ${
                  isCheck && item.isOk === false
                    ? 'bg-rose-950/20 border-rose-900/50'
                    : 'bg-slate-900/60 border-slate-800'
                }`}
              >
                <div className="flex-1 space-y-1">
                  <div className="text-xs font-semibold text-slate-100 flex items-center gap-2">
                    <span>
                      {index + 1}. {item.question}
                      {item.required && <span className="text-rose-400 ml-0.5">*</span>}
                    </span>
                  </div>

                  {isCheck ? (
                    <Input
                      placeholder="Ex: Vazão de 6.000 m³/h / Colméia trocada e higienizada..."
                      value={item.answer || ''}
                      onChange={(e) => handleChecklistAnswerChange(index, e.target.value)}
                      className="bg-slate-950 border-slate-700 text-xs text-slate-200 h-8 mt-1"
                    />
                  ) : item.type === 'single' || item.type === 'multiple' ? (
                    <div className="flex flex-wrap gap-1.5 mt-1.5">
                      {(item.options || []).filter(Boolean).map((opt) => {
                        const selected =
                          item.type === 'single'
                            ? item.answer === opt
                            : (item.answer || '').split('|').filter(Boolean).includes(opt)
                        return (
                          <button
                            key={opt}
                            type="button"
                            onClick={() => {
                              if (item.type === 'single') {
                                handleChecklistAnswerChange(index, selected ? '' : opt)
                              } else {
                                const cur = (item.answer || '').split('|').filter(Boolean)
                                const next = selected ? cur.filter((v) => v !== opt) : [...cur, opt]
                                handleChecklistAnswerChange(index, next.join('|'))
                              }
                            }}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors ${
                              selected
                                ? 'bg-[#81C64D] text-[#121926] border-[#81C64D]'
                                : 'bg-slate-950 text-slate-300 border-slate-700 hover:border-slate-500'
                            }`}
                          >
                            {opt}
                          </button>
                        )
                      })}
                    </div>
                  ) : item.type === 'number' ? (
                    <Input
                      type="number"
                      inputMode="decimal"
                      placeholder="Informe o valor / leitura"
                      value={item.answer || ''}
                      onChange={(e) => handleChecklistAnswerChange(index, e.target.value)}
                      className="bg-slate-950 border-slate-700 text-xs text-slate-200 h-8 mt-1"
                    />
                  ) : (
                    <Textarea
                      rows={2}
                      placeholder="Escreva a resposta..."
                      value={item.answer || ''}
                      onChange={(e) => handleChecklistAnswerChange(index, e.target.value)}
                      className="bg-slate-950 border-slate-700 text-xs text-slate-200 resize-none mt-1"
                    />
                  )}
                </div>

                {isCheck && (
                  <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
                    <Button
                      type="button"
                      size="sm"
                      variant={item.isOk !== false ? 'default' : 'outline'}
                      onClick={() => handleToggleChecklistOk(index)}
                      className={
                        item.isOk !== false
                          ? 'bg-emerald-600 hover:bg-emerald-700 text-white text-xs h-8'
                          : 'border-slate-700 text-slate-400 text-xs h-8'
                      }
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 mr-1" />
                      Conforme
                    </Button>

                    <Button
                      type="button"
                      size="sm"
                      variant={item.isOk === false ? 'destructive' : 'outline'}
                      onClick={() => handleToggleChecklistOk(index)}
                      className={
                        item.isOk === false
                          ? 'bg-rose-600 hover:bg-rose-700 text-white text-xs h-8'
                          : 'border-slate-700 text-slate-400 text-xs h-8'
                      }
                    >
                      <XCircle className="w-3.5 h-3.5 mr-1" />
                      Irregular
                    </Button>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>

      {/* 2. Execução por Aparelho / Climatizador (Peças e Fotos atribuídas diretamente a cada equipamento) */}
      {orderEquipments.length > 0 ? (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-1">
            <div>
              <h2 className="text-sm font-bold text-white uppercase tracking-wider flex items-center gap-2">
                <span className="flex items-center justify-center w-5 h-5 rounded-full bg-[#81C64D] text-[#121926] text-xs font-extrabold">
                  2
                </span>
                Execução por Climatizador ({orderEquipments.length} aparelho
                {orderEquipments.length > 1 ? 's' : ''})
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Vincule peças do estoque e registre fotos diretamente no cartão de cada equipamento
                da OS
              </p>
            </div>
            <div className="flex items-center gap-2 text-xs text-slate-400">
              <span className="px-2.5 py-1 rounded-lg bg-[#121926] border border-slate-800 text-[#81C64D] font-medium">
                {usedItems.length} peça(s) no total
              </span>
              <span className="px-2.5 py-1 rounded-lg bg-[#121926] border border-slate-800 text-[#81C64D] font-medium">
                {existingPhotos.length - deletedPhotos.length + newPhotos.length}/10 fotos
              </span>
            </div>
          </div>

          {/* Cartões individuais por climatizador */}
          <div className="space-y-4">
            {orderEquipments.map((eq, eqIdx) => {
              // Fotos salvas pertencentes a este equipamento
              const eqSavedPhotos = (equipmentPhotoMapping[eq.id] || []).filter((p) =>
                existingPhotos.includes(p),
              )
              // Se tiver só 1 equipamento e ainda não houver mapping salvo, exibe as fotos gerais salvas
              const resolvedSavedPhotos =
                eqSavedPhotos.length > 0 || orderEquipments.length > 1
                  ? eqSavedPhotos
                  : existingPhotos

              // Novas fotos atribuídas a este equipamento
              const eqNewPhotos = newPhotos.filter((p) =>
                p.equipmentId ? p.equipmentId === eq.id : orderEquipments.length === 1,
              )

              return (
                <EquipmentExecutionCard
                  key={eq.id}
                  equipment={eq}
                  index={eqIdx}
                  totalEquipments={orderEquipments.length}
                  techStock={techStock}
                  itemsUsed={usedItems}
                  onAddItem={handleAddEquipmentItem}
                  onRemoveItem={handleRemoveUsedItem}
                  onUpdateItemPrice={handleUpdateItemPrice}
                  technicalNotes={equipmentNotes[eq.id] || ''}
                  onChangeNotes={(notes) =>
                    setEquipmentNotes((prev) => ({ ...prev, [eq.id]: notes }))
                  }
                  existingPhotos={resolvedSavedPhotos}
                  deletedPhotos={deletedPhotos}
                  newPhotos={eqNewPhotos}
                  onSelectPhotos={handlePhotoSelect}
                  onRemoveExistingPhoto={handleRemoveExistingPhoto}
                  onUndoRemoveExistingPhoto={handleUndoRemoveExistingPhoto}
                  onRemoveNewPhoto={handleRemoveNewPhoto}
                  allNewPhotos={newPhotos}
                  existingReport={existingReport}
                  onPreviewPhoto={(url) => setPreviewModalUrl(url)}
                  processingPhoto={processingPhoto}
                  totalGlobalPhotos={
                    existingPhotos.length - deletedPhotos.length + newPhotos.length
                  }
                  maxPhotos={10}
                  disabled={order.status === 'finished' && !isAdmin}
                />
              )
            })}
          </div>
        </div>
      ) : (
        /* Fallback para OS legada sem equipamento cadastrado */
        <div className="bg-[#121926] border border-slate-800 rounded-2xl p-6 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <div>
              <h2 className="text-sm font-bold text-white uppercase tracking-wider flex items-center gap-2">
                <span className="flex items-center justify-center w-5 h-5 rounded-full bg-[#81C64D] text-[#121926] text-xs font-extrabold">
                  2
                </span>
                Peças e Insumos do Estoque do Técnico
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Itens adicionados aqui serão baixados automaticamente do estoque individual do
                técnico
              </p>
            </div>
            <PackageCheck className="w-5 h-5 text-[#81C64D]" />
          </div>

          <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-3 flex flex-col sm:flex-row items-end gap-3">
            <div className="flex-1 w-full space-y-1">
              <Label className="text-xs text-slate-300">Item no Veículo do Técnico</Label>
              <select
                value={selectedStockId}
                onChange={(e) => setSelectedStockId(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 text-xs rounded-lg px-3 py-2 text-slate-200 focus:outline-none focus:border-[#81C64D]"
              >
                <option value="">Selecione uma peça do seu estoque...</option>
                {techStock.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.expand?.catalog_item_id?.name} — Saldo: {s.quantity}{' '}
                    {s.expand?.catalog_item_id?.unit || 'un'}
                  </option>
                ))}
              </select>
            </div>

            <div className="w-24 space-y-1">
              <Label className="text-xs text-slate-300">Qtd.</Label>
              <Input
                type="number"
                min="1"
                value={stockQuantityToAdd}
                onChange={(e) => setStockQuantityToAdd(Math.max(1, parseInt(e.target.value) || 1))}
                className="bg-slate-950 border-slate-700 text-xs text-white h-9"
              />
            </div>

            <Button
              type="button"
              onClick={handleAddStockItem}
              disabled={!selectedStockId}
              className="bg-[#81C64D] hover:bg-[#72b442] text-[#111827] text-xs font-semibold h-9 shrink-0"
            >
              <Plus className="w-4 h-4 mr-1" />
              Adicionar à OS
            </Button>
          </div>

          {usedItems.length === 0 ? (
            <div className="text-center py-6 text-slate-500 text-xs border border-dashed border-slate-800 rounded-xl">
              Nenhuma peça registrada nesta ordem até o momento.
            </div>
          ) : (
            <div className="space-y-2">
              {usedItems.map((item, idx) => (
                <div
                  key={idx}
                  className="flex items-center justify-between p-3 rounded-xl bg-slate-900 border border-slate-800 text-xs"
                >
                  <div>
                    <div className="font-semibold text-white">{item.name}</div>
                    <div className="text-[11px] text-slate-400">
                      {item.quantity} {item.unit || 'un'}
                    </div>
                  </div>

                  <div className="flex items-center gap-3">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] text-slate-400">Unit.: R$</span>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={item.price ?? 0}
                        onChange={(e) => {
                          const val = parseFloat(e.target.value)
                          handleUpdateItemPrice(idx, isNaN(val) ? 0 : Math.max(0, val))
                        }}
                        className="w-20 px-2 py-1 text-xs bg-slate-950 border border-slate-700 rounded text-white font-mono text-right focus:border-[#81C64D] focus:outline-none"
                        title="Ajustar valor unitário cobrado"
                      />
                    </div>
                    <span className="font-bold text-[#81C64D] font-mono">
                      R$ {((item.price || 0) * item.quantity).toFixed(2)}
                    </span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => handleRemoveUsedItem(idx)}
                      className="h-8 w-8 text-slate-400 hover:text-rose-400"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 3. Parecer Técnico Geral e Recomendações */}
      <div className="bg-[#121926] border border-slate-800 rounded-2xl p-6 space-y-4">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div>
            <h2 className="text-sm font-bold text-white uppercase tracking-wider flex items-center gap-2">
              <span className="flex items-center justify-center w-5 h-5 rounded-full bg-[#81C64D] text-[#121926] text-xs font-extrabold">
                3
              </span>
              Parecer Técnico & Diagnóstico Geral
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Descreva detalhadamente o serviço executado de forma geral e as recomendações ao
              cliente
            </p>
          </div>
        </div>

        <Textarea
          rows={3}
          placeholder="Ex: Realizada manutenção preventiva nos aparelhos. Vazão ajustada e colmeias higienizadas com bactericida neutro. Recomendada próxima revisão em 3 meses."
          value={technicalSummary}
          onChange={(e) => setTechnicalSummary(e.target.value)}
          className="bg-slate-900 border-slate-700 text-xs text-slate-200 resize-none"
        />

        {/* Galeria de Fotos Geral (visível caso seja OS sem equipamento ou fotos gerais adicionais) */}
        {orderEquipments.length === 0 && (
          <div className="pt-2 space-y-3">
            <div className="flex items-center justify-between">
              <Label className="text-xs text-slate-300 block">
                Registro Fotográfico do Antes e Depois
              </Label>
              <span className="text-[11px] text-slate-400">
                {existingPhotos.length - deletedPhotos.length + newPhotos.length} de 10 fotos
                anexadas
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <label
                className={`flex items-center gap-2 px-3.5 py-2.5 rounded-xl border border-dashed text-xs cursor-pointer transition-colors ${
                  processingPhoto ||
                  existingPhotos.length - deletedPhotos.length + newPhotos.length >= 10
                    ? 'border-slate-800 bg-slate-900/50 text-slate-500 cursor-not-allowed'
                    : 'border-[#81C64D]/40 bg-[#81C64D]/10 hover:bg-[#81C64D]/20 text-[#81C64D]'
                }`}
              >
                {processingPhoto ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin text-[#81C64D]" />
                    <span>Otimizando imagem...</span>
                  </>
                ) : (
                  <>
                    <Camera className="w-4 h-4" />
                    <span className="font-semibold">Tirar foto ou anexar da galeria</span>
                  </>
                )}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
                  capture="environment"
                  multiple
                  disabled={
                    processingPhoto ||
                    existingPhotos.length - deletedPhotos.length + newPhotos.length >= 10
                  }
                  className="hidden"
                  onChange={handlePhotoSelect}
                />
              </label>
            </div>

            {/* Grid de Fotos Anexadas */}
            {(existingPhotos.length > 0 || newPhotos.length > 0) && (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 pt-2">
                {existingPhotos.map((photoName) => {
                  const isMarkedDeleted = deletedPhotos.includes(photoName)
                  const photoUrl = existingReport
                    ? serviceReportsService.getFileUrl(existingReport, photoName)
                    : ''

                  return (
                    <div
                      key={photoName}
                      className={`relative group rounded-xl overflow-hidden border transition-all ${
                        isMarkedDeleted
                          ? 'border-rose-900/60 opacity-40 bg-rose-950/20'
                          : 'border-slate-800 bg-slate-900 hover:border-slate-700'
                      }`}
                    >
                      <div className="aspect-video w-full overflow-hidden bg-slate-950 flex items-center justify-center">
                        {photoUrl ? (
                          <img
                            src={photoUrl}
                            alt="Foto do serviço"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <ImageIcon className="w-6 h-6 text-slate-600" />
                        )}
                      </div>

                      <div className="p-2 flex items-center justify-between gap-1 text-[11px] bg-slate-900/90">
                        <span className="text-slate-300 truncate max-w-[110px]">{photoName}</span>
                        <div className="flex items-center gap-1">
                          {photoUrl && !isMarkedDeleted && (
                            <button
                              type="button"
                              onClick={() => setPreviewModalUrl(photoUrl)}
                              title="Ampliar foto"
                              className="p-1 text-slate-400 hover:text-white rounded hover:bg-slate-800"
                            >
                              <ZoomIn className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {isMarkedDeleted ? (
                            <button
                              type="button"
                              onClick={() => handleUndoRemoveExistingPhoto(photoName)}
                              className="text-[10px] text-amber-400 hover:underline"
                            >
                              Desfazer
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleRemoveExistingPhoto(photoName)}
                              title="Excluir foto"
                              className="p-1 text-rose-400 hover:text-rose-300 rounded hover:bg-rose-950/40"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  )
                })}

                {newPhotos.map((item, idx) => (
                  <div
                    key={`new-${idx}`}
                    className="relative group rounded-xl overflow-hidden border border-[#81C64D]/40 bg-slate-900"
                  >
                    <div className="aspect-video w-full overflow-hidden bg-slate-950 flex items-center justify-center">
                      <img
                        src={item.previewUrl}
                        alt="Nova foto"
                        className="w-full h-full object-cover"
                      />
                    </div>

                    <div className="p-2 flex items-center justify-between gap-1 text-[11px] bg-slate-900/90">
                      <span
                        className="text-slate-300 truncate max-w-[110px]"
                        title={item.originalName}
                      >
                        {item.originalName}
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setPreviewModalUrl(item.previewUrl)}
                          title="Ampliar foto"
                          className="p-1 text-slate-400 hover:text-white rounded hover:bg-slate-800"
                        >
                          <ZoomIn className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveNewPhoto(idx)}
                          title="Remover foto"
                          className="p-1 text-rose-400 hover:text-rose-300 rounded hover:bg-rose-950/40"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* 4. Assinatura do Cliente */}
      <div className="bg-[#121926] border border-slate-800 rounded-2xl p-6 space-y-4">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div>
            <h2 className="text-sm font-bold text-white uppercase tracking-wider flex items-center gap-2">
              <span className="flex items-center justify-center w-5 h-5 rounded-full bg-[#81C64D] text-[#121926] text-xs font-extrabold">
                4
              </span>
              Assinatura do Cliente / Responsável
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Colete a assinatura do cliente desenhando na tela pelo celular ou mouse
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <Label className="text-xs text-slate-300">Nome do Responsável no Local</Label>
            <Input
              placeholder="Ex: João da Silva (Gerente)"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              className="bg-slate-900 border-slate-700 text-xs text-white"
            />
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs text-slate-300">Documento (CPF / RG)</Label>
            <Input
              placeholder="Ex: 123.456.789-00"
              value={customerDocument}
              onChange={(e) => setCustomerDocument(e.target.value)}
              className="bg-slate-900 border-slate-700 text-xs text-white"
            />
          </div>
        </div>

        {/* Digital Signature Canvas */}
        <div className="pt-2">
          <SignaturePad
            initialValue={customerSignature}
            onSave={(dataUrl) => setCustomerSignature(dataUrl)}
          />
        </div>
      </div>

      {/* Modal de ampliação de imagem */}
      {previewModalUrl && (
        <div
          className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4"
          onClick={() => setPreviewModalUrl(null)}
        >
          <div className="relative max-w-4xl max-h-[90vh] flex flex-col items-center">
            <button
              type="button"
              onClick={() => setPreviewModalUrl(null)}
              className="absolute -top-10 right-0 text-white hover:text-slate-300 text-xs px-2 py-1 rounded bg-slate-800"
            >
              Fechar (ESC)
            </button>
            <img
              src={previewModalUrl}
              alt="Ampliação da foto"
              className="max-h-[85vh] max-w-full rounded-lg object-contain shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            />
          </div>
        </div>
      )}

      {/* Action Footer */}
      <div className="flex items-center justify-between pt-4 pb-8">
        <Button
          type="button"
          variant="ghost"
          onClick={() => navigate(`/servicos/${order.id}`)}
          className="text-slate-400 hover:text-white text-xs"
        >
          Cancelar
        </Button>

        <div className="flex items-center gap-3">
          {(order.status === 'open' || order.status === 'delayed') && (
            <Button
              type="button"
              onClick={async () => {
                try {
                  const updated = await serviceOrdersService.update(order.id, {
                    status: 'in_progress',
                  })
                  setOrder(updated)
                  toast.success('Serviço iniciado!')
                } catch {
                  toast.error('Erro ao iniciar serviço.')
                }
              }}
              disabled={submitting || finishedLocked}
              className="bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs h-10 shadow-md px-4"
            >
              <PlayCircle className="w-4 h-4 mr-1.5" />
              Iniciar
            </Button>
          )}

          {order.status === 'in_progress' && (
            <Button
              type="button"
              variant="outline"
              onClick={handlePauseResume}
              disabled={submitting || finishedLocked}
              className="border-amber-500/40 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20 text-xs h-10"
            >
              <PauseCircle className="w-4 h-4 mr-1.5" />
              Pausar
            </Button>
          )}

          {order.status === 'paused' && (
            <Button
              type="button"
              variant="outline"
              onClick={handlePauseResume}
              disabled={submitting || finishedLocked}
              className="border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20 text-xs h-10"
            >
              <PlayCircle className="w-4 h-4 mr-1.5" />
              Retomar
            </Button>
          )}

          <Button
            type="button"
            variant="outline"
            onClick={() => handleFinalizeReport(false)}
            disabled={submitting || finishedLocked}
            className="border-slate-700 bg-slate-800 text-slate-200 text-xs h-10"
          >
            <Save className="w-4 h-4 mr-1.5" />
            Salvar Rascunho
          </Button>

          {(order.status === 'in_progress' || order.status === 'paused' || isAdmin) && (
            <Button
              type="button"
              onClick={() => handleFinalizeReport(true)}
              disabled={submitting || finishedLocked}
              className="bg-[#81C64D] hover:bg-[#72b442] text-[#111827] font-bold text-xs h-10 px-6 shadow-lg shadow-[#81C64D]/25"
            >
              {submitting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4 mr-1.5" />
                  Finalizar Serviço & Baixar Estoque
                </>
              )}
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}
