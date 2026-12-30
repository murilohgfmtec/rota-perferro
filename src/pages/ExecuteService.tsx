import React, { useEffect, useRef, useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { serviceOrdersService } from '@/services/serviceOrders'
import { serviceReportsService } from '@/services/serviceReports'
import { stockService } from '@/services/stock'
import { catalogService } from '@/services/catalog'
import { comPrazo, PRAZO_GRAVACAO, respostaIncerta } from '@/lib/prazoRequisicao'
import { useAuth } from '@/contexts/AuthContext'
import type {
  ServiceOrder,
  ServiceReport,
  StockItem,
  CatalogItem,
  ChecklistItem,
  UsedItem,
  Equipment,
  QuestionnaireTemplate,
} from '@/types/database'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { SignaturePad } from '@/components/SignaturePad'
import { SeletorPecaEstoque, SeletorMaoDeObra } from '@/components/SeletorPecaEstoque'
import { questionnaireService } from '@/services/questionnaire'
import { equipmentsService } from '@/services/equipments'
import { getServiceTypeLabel, getServiceStatusLabel, equipmentKindNoun } from '@/lib/labels'
import { validateImageFile, compressImage, type ProcessedImage } from '@/lib/imageCompressor'
import { PreparationChecklistModal } from '@/components/PreparationChecklistModal'
import {
  buildPreparationTemplate,
  initPreparationChecklist,
  validatePreparation,
  PREPARATION_CHECKLIST_FIELD,
  readPreparationChecklist,
} from '@/lib/preparation'
import { EquipmentExecutionCard } from '@/components/EquipmentExecutionCard'
import { offlineDB } from '@/lib/offline'
import { empresaAtivaIdSincrono } from '@/lib/empresaAtiva'
import { lerOrdemLocal } from '@/lib/ordemLocal'
import { offlineSync } from '@/lib/offlineSync'
import { fotosLocais } from '@/lib/fotosLocais'
import { ehFalhaDeRede } from '@/lib/rede'
import { CloudOff } from 'lucide-react'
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
  RotateCcw,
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
  /** Serviços do catálogo (mão de obra): não têm estoque, são escolhidos à parte. */
  const [servicosCatalogo, setServicosCatalogo] = useState<
    { id: string; name: string; price?: number; unit?: string }[]
  >([])
  const [loading, setLoading] = useState(true)
  const [erroCarregamento, setErroCarregamento] = useState('')
  // true quando os dados vieram da cópia guardada no aparelho (sem internet)
  const [modoOffline, setModoOffline] = useState(false)
  const [fotosGuardadas, setFotosGuardadas] = useState<Record<string, string>>({})
  const [submitting, setSubmitting] = useState(false)
  const [avisoGravacao, setAvisoGravacao] = useState('')
  const gravacaoEmCurso = useRef(false)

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

  // Questionários por equipamento
  const [equipmentChecklists, setEquipmentChecklists] = useState<Record<string, ChecklistItem[]>>(
    {},
  )
  const [equipmentTplNames, setEquipmentTplNames] = useState<Record<string, string>>({})

  // Questionário de Preparação obrigatório ao iniciar
  const [preparationModalOpen, setPreparationModalOpen] = useState(false)
  const [preparationTemplate, setPreparationTemplate] = useState<QuestionnaireTemplate | null>(null)
  const [preparationChecklist, setPreparationChecklist] = useState<ChecklistItem[]>([])
  const [preparationExistingPhotos, setPreparationExistingPhotos] = useState<string[]>([])
  const [preparationNewPhotos, setPreparationNewPhotos] = useState<ProcessedImage[]>([])
  const [preparationDeletedPhotos, setPreparationDeletedPhotos] = useState<string[]>([])
  const [savingPreparation, setSavingPreparation] = useState(false)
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
    /**
     * Depois de carregar tudo do servidor, guarda (ou atualiza) a cópia local
     * com o questionário e o parecer já resolvidos. É essa cópia que permite
     * abrir a OS sem sinal mais tarde — incluindo o questionário do equipamento,
     * que hoje só existe resolvido em memória, não no registro do relatório.
     */
    async function guardarCopiaLocal(
      ord: ServiceOrder,
      rep: ServiceReport | null,
      equips: Equipment[],
      checklists: Record<string, ChecklistItem[]>,
      nomesTpl: Record<string, string>,
      prepTpl: QuestionnaireTemplate | null,
      estoque: StockItem[] | null,
    ) {
      try {
        if (!navigator.onLine) return
        const secoesExistentes = Array.isArray((rep as any)?.equipment_sections)
          ? ((rep as any).equipment_sections as any[])
          : []

        const secoes = equips.map((eq) => {
          const existente = secoesExistentes.find((s) => s?.equipment_id === eq.id) || {}
          const checklistExistente = Array.isArray(existente.checklist_data)
            ? existente.checklist_data
            : []
          return {
            ...existente,
            equipment_id: eq.id,
            equipment_code: eq.code,
            equipment_name: eq.name,
            equipment_type: eq.type,
            // Se o técnico já respondeu, preserva. Senão, guarda o questionário
            // em branco para ele responder offline.
            checklist_data:
              checklistExistente.length > 0 ? checklistExistente : checklists[eq.id] || [],
            questionnaire_name: existente.questionnaire_name || nomesTpl[eq.id] || '',
            items_used: existente.items_used || [],
            photos: existente.photos || [],
          }
        })

        const relatorioLocal = {
          ...(rep || {}),
          service_order_id: ord.id,
          equipment_sections: secoes,
          checklist_preparation:
            readPreparationChecklist(rep).length > 0
              ? readPreparationChecklist(rep)
              : // sem relatório salvo, guarda o checklist de preparação em branco
                undefined,
          _preparation_template: prepTpl || undefined,
        }

        await offlineDB.salvarOrdem(
          ord.id,
          ord as unknown as Record<string, unknown>,
          relatorioLocal as unknown as Record<string, unknown>,
          ord.updated || '',
          estoque,
        )
      } catch {
        /* guardar cópia é conveniência: falhar aqui não pode quebrar a tela */
      }
    }

    async function load() {
      if (!id) return
      try {
        setLoading(true)
        setErroCarregamento('')
        if (!navigator.onLine) {
          if (!(await abrirDaCopiaLocal())) {
            setErroCarregamento('Esta OS não está guardada no aparelho.')
          }
          return
        }
        const ord = await serviceOrdersService.getById(id)
        if ((await offlineDB.listarFila().catch(() => [])).some((item) => item.osId === id) &&
          await abrirDaCopiaLocal()) {
          void offlineSync.enviarPendentes().catch(() => {})
          return
        }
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

        // 1. Carrega template de preparação para o tipo de serviço
        // (cadastrado pelo admin em Configurações, ou o padrão de EPIs/segurança)
        const prepTpl = await questionnaireService.resolvePreparation(ord.service_type)
        const effectivePrepTpl = buildPreparationTemplate(prepTpl, ord.service_type)
        setPreparationTemplate(effectivePrepTpl)
        setPreparationChecklist(initPreparationChecklist(effectivePrepTpl))

        // 2. Resolve questionários para cada equipamento da OS (tipo serviço + tipo equipamento)
        const initialEqChecklists: Record<string, ChecklistItem[]> = {}
        const initialEqTplNames: Record<string, string> = {}

        for (const eq of resolvedEquips) {
          const eqTpl = await questionnaireService.resolveForEquipment(ord.service_type, eq.type)
          if (eqTpl && eqTpl.questions && eqTpl.questions.length > 0) {
            initialEqTplNames[eq.id] = eqTpl.name
            initialEqChecklists[eq.id] = eqTpl.questions.map((q) => ({
              question: q.question,
              type: q.type,
              options: q.options,
              required: q.required,
              isOk: q.type === 'check' ? true : undefined,
            }))
          } else {
            // Se não houver template cadastrado, usa o checklist evaporativo padrão
            // (o nome exibido deriva do tipo cadastrado do equipamento)
            initialEqTplNames[eq.id] = `Checklist Padrão ${equipmentKindNoun(eq.type)}`
            initialEqChecklists[eq.id] = DEFAULT_CHECKLIST.map((c) => ({ ...c }))
          }
        }

        // 3. Busca relatório existente
        const rep = await comPrazo((signal) => serviceReportsService.getByServiceOrder(id, signal))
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

          // Carrega dados de preparação se já salvos (campo real + alias legado)
          const savedPrep = readPreparationChecklist(rep)
          if (savedPrep.length > 0) {
            setPreparationChecklist(savedPrep)
          }
          if (Array.isArray(rep.preparation_photos) && rep.preparation_photos.length > 0) {
            setPreparationExistingPhotos(rep.preparation_photos)
          }

          // Carrega fotos gerais já salvas
          let loadedPhotos: string[] = []
          if (Array.isArray(rep.photos) && rep.photos.length > 0) {
            loadedPhotos = rep.photos
          } else if (typeof rep.photos === 'string' && rep.photos) {
            loadedPhotos = [rep.photos]
          }
          setExistingPhotos(loadedPhotos)

          // Reconstrói seções por equipamento e mapeamento de fotos/notas/checklists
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
                if (Array.isArray(sec.checklist_data) && sec.checklist_data.length > 0) {
                  initialEqChecklists[sec.equipment_id] = sec.checklist_data
                }
                if (sec.questionnaire_name) {
                  initialEqTplNames[sec.equipment_id] = sec.questionnaire_name
                }
              }
            })
          } else if (resolvedEquips.length === 1 && loadedPhotos.length > 0) {
            initialPhotoMap[resolvedEquips[0].id] = loadedPhotos
          }

          setEquipmentNotes(initialNotes)
          setEquipmentPhotoMapping(initialPhotoMap)
        } else {
          const nowStr = new Date().toISOString().slice(0, 16).replace('T', ' ')
          setStartedAt(nowStr)
        }

        setEquipmentChecklists(initialEqChecklists)
        setEquipmentTplNames(initialEqTplNames)

        // Fetch technician's current inventory
        const techIdToQuery = ord.technician_id || user?.id
        const estoque = techIdToQuery
          ? await comPrazo((signal) => stockService.getByTechnician(techIdToQuery, undefined, signal), 10_000)
              .catch(() => null)
          : null
        setTechStock(estoque || [])

        /**
         * SERVIÇOS DO CATÁLOGO (mão de obra) — 02/12/2026.
         *
         * Carregados à parte do estoque: serviço não tem saldo, não fica no
         * veículo e nunca deu para escolher no relatório por isso. Falha aqui
         * não pode impedir de abrir a OS.
         */
        try {
          const todos = await catalogService.getAll()
          setServicosCatalogo(
            todos
              .filter((c) => c.type === 'service' && c.active !== false)
              .map((c) => ({ id: c.id, name: c.name, price: c.price, unit: c.unit })),
          )
        } catch {
          setServicosCatalogo([])
        }

        // Abriu a OS com rede: aproveita para enviar o que ficou pendente
        // de outra visita (fila por OS, sem duplicar).
        offlineSync.enviarPendentes().catch(() => {})

        // Guarda a cópia local para o caso de o técnico ficar sem sinal.
        await guardarCopiaLocal(
          ord,
          rep,
          resolvedEquips,
          initialEqChecklists,
          initialEqTplNames,
          effectivePrepTpl,
          user?.id === ord.technician_id ? estoque : null,
        )
      } catch (err) {
        // SEM INTERNET NÃO É ERRO: tenta abrir pela cópia guardada no aparelho.
        if (ehFalhaDeRede(err)) {
          const aberta = await abrirDaCopiaLocal()
          if (aberta) return
          setErroCarregamento('Não foi possível carregar a OS pela rede nem abrir a cópia do aparelho.')
        } else {
          setErroCarregamento('Não foi possível carregar os dados de execução da OS.')
        }
      } finally {
        setLoading(false)
      }
    }

    /** Abre a OS a partir da cópia local. Devolve false se não houver cópia. */
    async function abrirDaCopiaLocal(): Promise<boolean> {
      if (!id || !user) return false
      let copia
      try {
        copia = await lerOrdemLocal(id, user)
      } catch {
        return false
      }
      if (!copia) return false

      const ord = copia.ordem
      const rep = copia.relatorio
      setOrder(ord)
      setModoOffline(true)
      setFotosGuardadas(copia.fotos)

      // Equipamentos: a cópia guarda o expand; se faltar, reconstrói pelas seções.
      let equips: Equipment[] = []
      if (Array.isArray(ord.expand?.equipment_ids) && ord.expand.equipment_ids.length > 0) {
        equips = ord.expand.equipment_ids
      } else if (ord.expand?.equipment_id) {
        equips = [ord.expand.equipment_id]
      } else if (rep && Array.isArray(rep.equipment_sections)) {
        equips = rep.equipment_sections.map((s: any) => ({
          id: s.equipment_id,
          code: s.equipment_code || '',
          name: s.equipment_name || '',
          type: s.equipment_type || '',
          client_id: ord.client_id,
        })) as Equipment[]
      }
      setOrderEquipments(equips)

      // Questionários e nomes por equipamento vêm prontos da cópia.
      const checklists: Record<string, ChecklistItem[]> = {}
      const nomes: Record<string, string> = {}
      if (rep && Array.isArray(rep.equipment_sections)) {
        rep.equipment_sections.forEach((s: any) => {
          if (s?.equipment_id) {
            if (Array.isArray(s.checklist_data)) checklists[s.equipment_id] = s.checklist_data
            if (s.questionnaire_name) nomes[s.equipment_id] = s.questionnaire_name
          }
        })
      }
      setEquipmentChecklists(checklists)
      setEquipmentTplNames(nomes)

      // Preparação
      const prepSalva = readPreparationChecklist(rep)
      const prepGuardado = (rep as (ServiceReport & { _preparation_template?: QuestionnaireTemplate }) | null)?._preparation_template
      const prepTpl = buildPreparationTemplate(prepGuardado || null, ord.service_type)
      setPreparationTemplate(!prepGuardado && prepSalva.length > 0
        ? { ...prepTpl, questions: prepSalva.map((item, index) => ({
            ...item,
            id: String(index),
            type: item.type || 'check',
          })) }
        : prepTpl)
      setPreparationChecklist(prepSalva.length > 0 ? prepSalva : initPreparationChecklist(prepTpl))

      if (rep) {
        setExistingReport(rep)
        setStartedAt(rep.started_at || '')
        setCompletedAt(rep.completed_at || '')
        if (rep.checklist_data && rep.checklist_data.length > 0) setChecklist(rep.checklist_data)
        if (rep.items_used) setUsedItems(rep.items_used)
        setTechnicalSummary(rep.technical_summary || '')
        setCustomerName(rep.customer_name || '')
        setCustomerDocument(rep.customer_document || '')
        setCustomerSignature(rep.customer_signature || '')
        if (Array.isArray(rep.preparation_photos) && rep.preparation_photos.length > 0) {
          setPreparationExistingPhotos(rep.preparation_photos)
        }
        let loadedPhotos: string[] = []
        if (Array.isArray(rep.photos) && rep.photos.length > 0) loadedPhotos = rep.photos
        setExistingPhotos(loadedPhotos)

        const notas: Record<string, string> = {}
        const mapaFotos: Record<string, string[]> = {}
        if (Array.isArray(rep.equipment_sections)) {
          rep.equipment_sections.forEach((s: any) => {
            if (s?.equipment_id) {
              if (s.technical_summary) notas[s.equipment_id] = s.technical_summary
              if (Array.isArray(s.photos)) mapaFotos[s.equipment_id] = s.photos
            }
          })
        }
        setEquipmentNotes(notas)
        setEquipmentPhotoMapping(mapaFotos)
      } else {
        const nowStr = new Date().toISOString().slice(0, 16).replace('T', ' ')
        setStartedAt(nowStr)
      }

      setTechStock(copia.estoque)
      return true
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

  /**
   * MÃO DE OBRA: entra no relatório como item de serviço (02/12/2026).
   *
   * `quantity: 1` porque a tela e o PDF calculam preço × quantidade — o dono
   * pediu sem campo de quantidade na interface. O servidor confere o tipo no
   * catálogo e só movimenta peças e produtos.
   */
  const handleAddMaoDeObra = (servico: { id: string; name: string; price?: number }) => {
    const novo: UsedItem = {
      catalogItemId: servico.id,
      name: servico.name,
      quantity: 1,
      unit: 'serviço',
      price: servico.price || 0,
      deductedFromStock: false,
    }
    setUsedItems((prev) => [...prev, novo])
    toast.success(`${servico.name} adicionado como mão de obra.`)
  }

  // Remoção no formulário é apenas local: o estoque é ajustado pelo DELTA
  // quando o relatório é salvo no servidor, não a cada clique.

  // Manipulação de fotos do relatório (captura, compressão e exclusão) vinculando ao equipamento
  const handlePhotoSelect = async (
    e: React.ChangeEvent<HTMLInputElement>,
    equipmentId?: string,
  ) => {
    const files = e.target.files
    if (!files || files.length === 0) return

    // Sem teto de fotos por OS: o limite que existia (10) foi retirado em
    // 10/12/2026 a pedido do dono. O banco aceita ate 500. O unico limite
    // pratico agora e o espaco do aparelho no modo offline, e esse e avisado.
    setProcessingPhoto(true)
    let addedCount = 0

    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i]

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

  // Abre o modal de Preparação: questionário obrigatório ao Iniciar a OS
  const openPreparation = () => {
    if (!order) return
    setPreparationNewPhotos([])
    setPreparationDeletedPhotos([])
    setPreparationModalOpen(true)
  }

  // Confirmação da Preparação ao Iniciar: salva o questionário + fotos e
  // SÓ depois muda a OS para Executando
  const handleConfirmPreparation = async () => {
    if (!order || !id || avisoGravacao || gravacaoEmCurso.current) return
    const totalPrepPhotos =
      preparationExistingPhotos.length -
      preparationDeletedPhotos.length +
      preparationNewPhotos.length
    const errors = validatePreparation(preparationChecklist, totalPrepPhotos)
    if (errors.length > 0) {
      toast.error(`Preparação incompleta: ${errors[0]}`)
      return
    }

    gravacaoEmCurso.current = true
    setSavingPreparation(true)
    let preparacaoGravada = false
    try {
      const nowStr = new Date().toISOString().slice(0, 16).replace('T', ' ')

      // Salva ou atualiza o relatório com a preparação
      const prepPayload: Partial<ServiceReport> = {
        service_order_id: id,
        technician_id: order.technician_id || user?.id,
        started_at: startedAt || nowStr,
        [PREPARATION_CHECKLIST_FIELD]: preparationChecklist,
      }

      const saveOptions = {
        newPreparationPhotos: preparationNewPhotos.map((p) => p.file),
        deletedPreparationPhotos: preparationDeletedPhotos,
      }

      if (modoOffline || !navigator.onLine) {
        await salvarNoAparelho(prepPayload, 'in_progress')
        setStartedAt(prepPayload.started_at || '')
        setPreparationModalOpen(false)
        return
      }

      const savedRep = await comPrazo(
        (signal) => existingReport?.id
          ? serviceReportsService.update(existingReport.id, prepPayload, { ...saveOptions, signal })
          : serviceReportsService.create(prepPayload, { ...saveOptions, signal }),
        PRAZO_GRAVACAO,
      )
      preparacaoGravada = true
      setExistingReport(savedRep)

      if (Array.isArray(savedRep.preparation_photos)) {
        setPreparationExistingPhotos(savedRep.preparation_photos)
      }
      setPreparationNewPhotos([])
      setPreparationDeletedPhotos([])

      // Transiciona a OS para in_progress
      const updatedOrder = await salvarStatusDeExecucao(order, 'in_progress')
      setOrder(updatedOrder)
      setPreparationModalOpen(false)
      toast.success('Preparação concluída com sucesso! Ordem de serviço em execução.')
    } catch (err) {
      if (preparacaoGravada || respostaIncerta(err)) {
        const aviso = preparacaoGravada
          ? 'A preparação foi salva. Confira o status da OS antes de iniciar novamente.'
          : 'Não foi possível confirmar a preparação. Confira a OS antes de iniciar novamente.'
        setAvisoGravacao(aviso)
        setPreparationModalOpen(false)
        toast.warning(aviso)
      } else {
        toast.error('Erro ao registrar a preparação.')
      }
    } finally {
      gravacaoEmCurso.current = false
      setSavingPreparation(false)
    }
  }

  // Finalizar: conclui a OS direto, sem questionário de Preparação
  // (a Preparação é obrigatória apenas ao Iniciar).
  const handleFinalizeReport = async (markFinished: boolean = true) => {
    if (!order || !id || avisoGravacao || gravacaoEmCurso.current) return
    // Serviço finalizado é imutável para técnicos: só o administrador pode alterar
    if (order.status === 'finished' && !isAdmin) {
      toast.error(
        'Este serviço está Finalizado: somente o administrador pode alterar o estado ou o relatório.',
      )
      return
    }
    await doFinalizeReport(markFinished)
  }

  const salvarNoAparelho = async (
    payload: Partial<ServiceReport>,
    statusLocal?: 'in_progress' | 'finished',
  ) => {
    const empresaId = empresaAtivaIdSincrono()
    if (!id || !order || !user || !empresaId) throw new Error('OS sem identificação local')
    const copia = await offlineDB.lerOrdemDoTecnico(id, user, empresaId)
    if (!copia) throw new Error('Cópia da OS indisponível para este técnico')

    const anterior = (await offlineDB.listarFila()).find((item) => item.osId === id)
    const fotosPreparacao = (anterior?.fotosPreparacao || [])
      .filter((arquivo) => !preparationDeletedPhotos.includes(arquivo.name))
      .concat(preparationNewPhotos.map(({ file }) =>
        new File([file], 'localprep-' + crypto.randomUUID() + '.jpg', { type: file.type })))
    const fotosLegadas = anterior && !anterior.fotosExecucao
      ? await fotosLocais.novasDaOrdem(id)
      : []
    const porEquipamento = anterior?.payload._fotosPorEquip as Record<string, number> | undefined
    const equipamentoLegado = Object.entries(porEquipamento || {})
      .flatMap(([equipamento, quantidade]) => Array<string>(quantidade).fill(equipamento))
    const fotosExecucao = (anterior?.fotosExecucao || fotosLegadas.map((arquivo, indice) => ({
      nome: arquivo.name,
      arquivo,
      equipamento: equipamentoLegado[indice] || (orderEquipments.length === 1 ? orderEquipments[0].id : undefined),
    })))
      .filter(({ nome }) => !deletedPhotos.includes(nome))
      .concat(newPhotos.map(({ file, equipmentId }) => {
        const nome = 'localexec-' + crypto.randomUUID() + '.jpg'
        return { nome, arquivo: new File([file], nome, { type: file.type }), equipamento: equipmentId }
      }))
    const prepRemovidas = [...new Set([
      ...(anterior?.fotosPreparacaoRemovidas || []),
      ...preparationDeletedPhotos,
    ])]
    const execRemovidas = [...new Set([
      ...(anterior?.fotosExecucaoRemovidas || []),
      ...deletedPhotos,
    ])]

    const dados = { ...anterior?.payload, ...payload }
    const relatorioBase = copia.relatorio as unknown as ServiceReport | null
    const secoes = payload.equipment_sections || relatorioBase?.equipment_sections || []
    const secoesLocais = secoes.map((secao) => ({
      ...secao,
      photos: [...new Set([
        ...(secao.photos || []).filter((nome) => !deletedPhotos.includes(nome) && !nome.startsWith('localexec-')),
        ...fotosExecucao.filter((foto) => foto.equipamento === secao.equipment_id).map(({ nome }) => nome),
      ])],
    }))
    const relatorioLocal = {
      ...copia.relatorio,
      ...payload,
      equipment_sections: secoesLocais,
      preparation_photos: [
        ...(relatorioBase?.preparation_photos || [])
          .filter((nome) => !preparationDeletedPhotos.includes(nome) && !nome.startsWith('localprep-')),
        ...fotosPreparacao.map(({ name }) => name),
      ],
      photos: [
        ...(relatorioBase?.photos || []).filter((nome) => !deletedPhotos.includes(nome) && !nome.startsWith('localexec-')),
        ...fotosExecucao.map(({ nome }) => nome),
      ],
      _offlinePendente: true,
    }
    const ordemLocal = statusLocal ? { ...copia.ordem, status: statusLocal } : copia.ordem
    await offlineDB.trabalharNaOrdem({ ...copia, ordem: ordemLocal, relatorio: relatorioLocal }, {
      osId: id,
      tipo: 'relatorio',
      payload: {
        ...dados,
        ...(payload.equipment_sections ? {
          equipment_sections: payload.equipment_sections.map((secao) => ({
            ...secao,
            photos: (secao.photos || []).filter((nome) => !nome.startsWith('localexec-')),
          })),
        } : {}),
      },
      baseUpdated: copia.baseUpdated,
      statusLocal,
      fotosPreparacao,
      fotosExecucao,
      fotosPreparacaoRemovidas: prepRemovidas,
      fotosExecucaoRemovidas: execRemovidas,
    })
    const salvo = relatorioLocal as unknown as ServiceReport
    setOrder(ordemLocal as unknown as ServiceOrder)
    setExistingReport(salvo)
    setExistingPhotos(salvo.photos || [])
    setPreparationExistingPhotos(salvo.preparation_photos || [])
    setEquipmentPhotoMapping(Object.fromEntries(secoesLocais.map((secao) => [secao.equipment_id, secao.photos])))
    setNewPhotos([])
    setPreparationNewPhotos([])
    setDeletedPhotos([])
    setPreparationDeletedPhotos([])
    const atual = await lerOrdemLocal(id, user).catch(() => null)
    if (atual) setFotosGuardadas(atual.fotos)
    toast.success('Salvo no aparelho. Ainda não foi enviado — o sistema envia quando a internet voltar.')
  }
  // Submit and finalize report
  const doFinalizeReport = async (markFinished: boolean) => {
    if (!order || !id) return
    gravacaoEmCurso.current = true
    setSubmitting(true)
    let relatorioGravado = false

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
            equipment_type: eq.type,
            technical_summary: equipmentNotes[eq.id] || '',
            checklist_data: equipmentChecklists[eq.id] || [],
            questionnaire_name: equipmentTplNames[eq.id] || '',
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
        [PREPARATION_CHECKLIST_FIELD]: preparationChecklist,
        items_used: usedItems,
        equipment_sections: equipmentSections,
        technical_summary: technicalSummary,
        customer_name: customerName,
        customer_document: customerDocument,
        customer_signature: customerSignature,
      }

      // SEM INTERNET: guarda no aparelho e avisa. Não perde o que foi digitado.
      if (modoOffline || !navigator.onLine) {
        await salvarNoAparelho(reportPayload, markFinished ? 'finished' : undefined)
        if (markFinished) navigate('/servicos/' + id)
        return
      }

      let savedReport: ServiceReport
      const saveOptions = {
        newPhotos: newPhotos.map((p) => p.file),
        deletedPhotos: deletedPhotos,
        movimentarEstoque: true,
      }

      savedReport = await comPrazo(
        (signal) => existingReport?.id
          ? serviceReportsService.update(existingReport.id, reportPayload, { ...saveOptions, signal })
          : serviceReportsService.create(reportPayload, { ...saveOptions, signal }),
        PRAZO_GRAVACAO,
      )
      relatorioGravado = true
      setExistingReport(savedReport)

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
            // Esta segunda gravação serve só para vincular os arquivos de foto,
            // mas regrava a seção INTEIRA. Sem repetir o questionário aqui, o
            // checklist respondido era apagado sempre que a OS levava foto —
            // o PDF então saía sem o questionário de cada equipamento.
            return {
              equipment_id: eq.id,
              equipment_code: eq.code,
              equipment_name: eq.name,
              equipment_type: eq.type,
              technical_summary: equipmentNotes[eq.id] || '',
              checklist_data: equipmentChecklists[eq.id] || [],
              questionnaire_name: equipmentTplNames[eq.id] || '',
              items_used: eqItems,
              photos: photosForEq,
            }
          })

          // Persiste o mapeamento atualizado no relatório
          savedReport = await comPrazo(
            (signal) => serviceReportsService.update(savedReport.id, {
              equipment_sections: updatedSections,
            }, { signal }),
            PRAZO_GRAVACAO,
          )
          setEquipmentPhotoMapping(updatedPhotoMap)
        }
      }

      // Enviou com rede: as fotos que estavam guardadas no aparelho já estão no
      // servidor, então a cópia local pode sair (evita reenvio duplicado).
      if (newPhotos.length > 0) {
        fotosLocais.limparNovas(id).catch(() => {})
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

      // If finishing, mark OS status as 'finished'
      if (markFinished) {
        await salvarStatusDeExecucao(order, 'finished')
        toast.success('Ordem de serviço finalizada e peças baixadas do estoque com sucesso!')
      } else {
        await salvarStatusDeExecucao(order, 'in_progress')
        toast.success('Relatório de execução salvo com sucesso!')
      }

      navigate(`/servicos/${order.id}`)
    } catch (err) {
      if (relatorioGravado || respostaIncerta(err)) {
        const encontrado = relatorioGravado || Boolean(
          await comPrazo((signal) => serviceReportsService.getByServiceOrder(id, signal), 10_000)
            .catch(() => null),
        )
        const aviso = relatorioGravado
          ? 'O relatório foi salvo. Confira as fotos e o status da OS antes de repetir a finalização.'
          : encontrado
            ? 'Há um relatório na OS, mas não foi possível confirmar esta gravação. Confira os dados antes de tentar novamente.'
            : 'Não foi possível confirmar o relatório. Confira a OS antes de tentar novamente.'
        setAvisoGravacao(aviso)
        toast.warning(aviso)
        return
      }
      console.error('Erro detalhado ao salvar relatório:', err)
      let detailedMsg = 'Erro ao salvar relatório de execução.'
      if (err && typeof err === 'object') {
        const errorObj = err as {
          response?: { message?: string; data?: Record<string, { message?: string }> }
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
        }
        if (detailedMsg === 'Erro ao salvar relatório de execução.') {
          detailedMsg = errorObj.response?.message || errorObj.message || detailedMsg
        }
      }
      toast.error(detailedMsg)
    } finally {
      gravacaoEmCurso.current = false
      setSubmitting(false)
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[50vh] text-slate-400 text-sm">
        Carregando formulário de execução...
      </div>
    )
  }

  if (!order || erroCarregamento) {
    return (
      <div role="alert" className="p-6 text-sm text-red-300">
        {erroCarregamento || 'Não foi possível abrir a OS.'}
        <Button variant="ghost" onClick={() => navigate('/servicos')}>Voltar para Ordens de Serviço</Button>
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
          {/* Botão Iniciar: visível quando Aberto (ou atrasado) -> Abre modal obrigatório de Preparação */}
          {/* OS atrasada já foi INICIADA (é a regra do status), então não
              oferece "Iniciar OS": o caminho dela é Retomar + Finalizar. */}
          {order.status === 'open' && (
            <Button
              type="button"
              onClick={openPreparation}
              disabled={submitting || finishedLocked}
              className="bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs h-9 shadow-md"
            >
              <PlayCircle className="w-4 h-4 mr-1.5" />
              Iniciar OS
            </Button>
          )}

          {/*
            PAUSAR / RETOMAR — corrigido em 02/12/2026.
            Antes este botão só aparecia em `in_progress`. Quando a OS virava
            `delayed` (o dia passou com ela aberta), o técnico ficava SEM botão
            de retomar E sem botão de finalizar: a tela só oferecia "Salvar
            Rascunho". Relato do dono: "o Adriano iniciou, pausou, a OS apareceu
            como atrasada e só apareceu a opção de salvar rascunho".
          */}
          {/* Aqui só o PAUSAR: retomar tem o seu próprio bloco abaixo. Deixar
    os dois aparecerem para o mesmo status punha dois botões iguais
    na tela (aconteceu nesta correção e foi pego na revisão). */}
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
            disabled={submitting || finishedLocked || !!avisoGravacao}
            className="border-slate-700 bg-slate-800 text-slate-200 text-xs h-9"
          >
            <Save className="w-4 h-4 mr-1.5" />
            Salvar Rascunho
          </Button>

          {/*
            FINALIZAR — a condição escondia o botão de quem mais precisa dele.

            BUG (relatado pelo dono em 02/12/2026): o técnico iniciou a OS,
            pausou, o dia passou e ela virou `delayed` (atrasada). A regra abaixo
            só liberava `in_progress` ou `paused` — `delayed` ficava de fora, e
            para o técnico sobrava apenas "Salvar Rascunho". Ele não conseguia
            fechar o serviço que já tinha executado e fotografado.

            POR QUE `delayed` PRECISA ENTRAR: atraso é RÓTULO DE DATA, não de
            trabalho. A OS foi iniciada ontem e continua em execução; esconder
            o botão não atrasa menos, só impede o técnico de concluir.

            E a regra do sistema não impede: finalizar uma OS atrasada é o
            caminho normal para encerrá-la. Quem está finalizado continua
            travado (`finishedLocked`), e as validações de questionário/fotos
            seguem valendo dentro de `handleFinalizeReport`.
          */}
          {(order.status === 'in_progress' ||
            order.status === 'paused' ||
            order.status === 'delayed' ||
            isAdmin) && (
            <Button
              type="button"
              onClick={() => handleFinalizeReport(true)}
              disabled={submitting || finishedLocked || !!avisoGravacao}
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

      {modoOffline && (
        <div className="bg-amber-500/10 border border-amber-500/30 rounded-2xl p-4 flex items-start gap-3 text-xs text-amber-200">
          <CloudOff className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <strong>Aberto pela cópia do aparelho (sem internet).</strong> Você pode preencher
            normalmente. {techStock.length > 0
              ? 'O estoque exibido é o da última cópia. O saldo será conferido no envio.'
              : 'Nenhum saldo do veículo foi guardado nesta cópia.'}
          </div>
        </div>
      )}

      {avisoGravacao && (
        <div role="status" className="rounded-lg border border-amber-700/50 p-3 text-sm text-amber-300">
          {avisoGravacao}
          <Button variant="ghost" onClick={() => navigate(`/servicos/${order.id}`)}>Conferir OS</Button>
        </div>
      )}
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

      {/* Resumo da Preparação Inicial (quando já respondida) */}
      {(preparationExistingPhotos.length > 0 ||
        preparationChecklist.some((c) => c.answer || c.isOk !== undefined)) && (
        <div className="bg-[#121926] border border-amber-500/30 rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
            <div className="flex items-center gap-2">
              <span className="flex items-center justify-center w-6 h-6 rounded-lg bg-amber-500/20 text-amber-400 font-bold text-xs">
                ✓
              </span>
              <div>
                <h3 className="text-xs font-bold text-amber-300 uppercase tracking-wider">
                  Preparação Obrigatória Concluída (EPIs & Segurança)
                </h3>
                <p className="text-[11px] text-slate-400">
                  Questionário e registro fotográfico de segurança realizados ao iniciar a OS
                </p>
              </div>
            </div>
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 font-semibold">
              {preparationExistingPhotos.length} foto(s) anexada(s)
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-slate-300">
            {preparationChecklist.map((item, idx) => (
              <div
                key={idx}
                className="p-2 rounded-lg bg-slate-900/80 border border-slate-800/80 flex items-center justify-between gap-2"
              >
                <span className="truncate text-[11px] text-slate-300">{item.question}</span>
                <span
                  className={`text-[10px] font-bold px-1.5 py-0.5 rounded shrink-0 ${
                    item.isOk !== false
                      ? 'bg-emerald-950 text-emerald-400 border border-emerald-800/50'
                      : 'bg-rose-950 text-rose-400 border border-rose-800/50'
                  }`}
                >
                  {item.isOk !== false ? 'OK' : 'Irregular'}
                </span>
              </div>
            ))}
          </div>

          {preparationExistingPhotos.length > 0 && existingReport && (
            <div className="flex flex-wrap gap-2 pt-1">
              {preparationExistingPhotos.map((photoName) => {
                const url = fotosGuardadas[photoName] || serviceReportsService.getFileUrl(existingReport, photoName)
                return (
                  <button
                    key={photoName}
                    type="button"
                    onClick={() => setPreviewModalUrl(url)}
                    className="relative w-16 h-16 rounded-lg overflow-hidden border border-slate-700 hover:border-[#81C64D] group"
                    title="Ampliar foto de preparação"
                  >
                    <img src={url} alt="Foto Preparação" className="w-full h-full object-cover" />
                    <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                      <ZoomIn className="w-4 h-4 text-white" />
                    </div>
                  </button>
                )
              })}
            </div>
          )}
        </div>
      )}

      {/* Relatório por Equipamento: cada climatizador tem seu questionário, parecer, peças e fotos */}
      {orderEquipments.length > 0 ? (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-1">
            <div>
              <h2 className="text-sm font-bold text-white uppercase tracking-wider flex items-center gap-2">
                <span className="flex items-center justify-center w-5 h-5 rounded-full bg-[#81C64D] text-[#121926] text-xs font-extrabold">
                  1
                </span>
                {(() => {
                  // Deriva o substantivo dos equipamentos reais da OS:
                  // só diz "Climatizador" quando TODOS os aparelhos são climatizadores
                  const nouns = orderEquipments.map((e) => equipmentKindNoun(e.type))
                  const sectionNoun = nouns.every((n) => n === 'Climatizador')
                    ? 'Climatizador'
                    : 'Equipamento'
                  return `Execução por ${sectionNoun} (${orderEquipments.length} aparelho${
                    orderEquipments.length > 1 ? 's' : ''
                  })`
                })()}
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Questionário específico, parecer técnico, peças e fotos registrados diretamente por
                equipamento
              </p>
            </div>
            <div className="flex items-center gap-2 text-xs text-slate-400">
              <span className="px-2.5 py-1 rounded-lg bg-[#121926] border border-slate-800 text-[#81C64D] font-medium">
                {usedItems.length} peça(s) no total
              </span>
              <span className="px-2.5 py-1 rounded-lg bg-[#121926] border border-slate-800 text-[#81C64D] font-medium">
                {existingPhotos.length - deletedPhotos.length + newPhotos.length} foto(s) nesta OS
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
                  servicosCatalogo={servicosCatalogo}
                  itemsUsed={usedItems}
                  onAddItem={handleAddEquipmentItem}
                  onRemoveItem={handleRemoveUsedItem}
                  onUpdateItemPrice={handleUpdateItemPrice}
                  checklist={equipmentChecklists[eq.id] || []}
                  questionnaireName={equipmentTplNames[eq.id]}
                  onChangeChecklist={(newChecklist) =>
                    setEquipmentChecklists((prev) => ({ ...prev, [eq.id]: newChecklist }))
                  }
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
                  maxPhotos={500}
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

          {/* MÃO DE OBRA — bloco próprio, ANTES das peças (02/12/2026).
              Fica num cartão separado porque a natureza é outra: serviço não
              tem saldo, não baixa estoque e não pede quantidade. Misturar na
              mesma lista confundiria a leitura de quem fecha a OS. */}
          <div className="bg-emerald-500/5 border border-emerald-600/30 rounded-xl p-3 space-y-2">
            <div className="flex items-center justify-between">
              <Label className="text-xs font-bold uppercase tracking-wider text-emerald-300 flex items-center gap-2">
                <Wrench className="w-3.5 h-3.5" />
                Mão de obra / serviços
              </Label>
              <span className="text-[10px] text-slate-400">Não baixa estoque</span>
            </div>
            <SeletorMaoDeObra
              servicos={servicosCatalogo}
              onAdicionar={handleAddMaoDeObra}
              desabilitado={order.status === 'finished' && !isAdmin}
            />
          </div>

          <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-3 flex flex-col sm:flex-row items-end gap-3">
            <div className="flex-1 w-full space-y-1">
              {/* BUSCA + LISTA COMPLETA do estoque (pedido do dono, 02/12/2026).
                  A busca sozinha escondia o que o técnico tem no veículo. */}
              <SeletorPecaEstoque
                itens={techStock}
                valor={selectedStockId}
                onEscolher={setSelectedStockId}
              />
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

      {/* FOTOS DO SERVICO — OS SEM EQUIPAMENTO (pedido do dono, 09/12/2026).

          PROBLEMA: quando a OS nao tem equipamento vinculado, a tela cai no
          bloco de fallback (pecas + parecer geral) e as fotos simplesmente nao
          apareciam — o tecnico nao tinha como anexar nada. Isso e justamente o
          caso em que a foto MAIS importa: sem equipamento cadastrado, ninguem
          sabe o modelo nem a quantidade, e a imagem e o unico registro do que
          foi encontrado.

          POR QUE NAO REUSAR O EquipmentExecutionCard: ele e por aparelho (tem
          questionario, pecas e fotos daquele equipamento). Aqui nao existe
          aparelho: a foto e do SERVICO como um todo.

          COMO SALVA: sem equipmentId. O save ja trata isso — as fotos vao para
          report.photos e o PDF as mostra no bloco "Registro Fotografico Geral
          da OS", que ja existia (src/lib/pdfReport.ts). Ou seja: o dado ja
          estava certo; faltava a porta de entrada.

          DUAS ENTRADAS, igual as outras OS: camera (capture) e galeria (sem
          capture). O tecnico nao precisa adivinhar o que o aparelho vai abrir. */}
      {orderEquipments.length === 0 && (
        <div className="bg-[#121926] border border-slate-800 rounded-2xl p-6 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <div>
              <h2 className="text-sm font-bold text-white uppercase tracking-wider flex items-center gap-2">
                <span className="flex items-center justify-center w-5 h-5 rounded-full bg-[#81C64D] text-[#121926] text-xs font-bold">
                  2
                </span>
                <Camera className="w-4 h-4 text-[#81C64D]" />
                Fotos do Serviço
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Registro fotográfico geral desta OS. Use quando o equipamento não foi identificado
                ou quando a foto é do local ou do serviço como um todo.
              </p>
            </div>
            <span className="px-2.5 py-1 rounded-lg bg-[#121926] border border-slate-800 text-[#81C64D] font-medium text-xs">
              {existingPhotos.length - deletedPhotos.length + newPhotos.length} foto(s)
            </span>
          </div>

          {!(order.status === 'finished' && !isAdmin) && (
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex flex-wrap gap-2">
                <label className="cursor-pointer inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-200 hover:border-[#81C64D]/60">
                  <Camera className="w-3.5 h-3.5 text-[#81C64D]" />
                  Tirar foto
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    multiple
                    disabled={processingPhoto}
                    className="hidden"
                    onChange={(e) => handlePhotoSelect(e)}
                  />
                </label>
                <label className="cursor-pointer inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-200 hover:border-[#81C64D]/60">
                  <ImageIcon className="w-3.5 h-3.5 text-[#81C64D]" />
                  Escolher da galeria
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/heic,image/heif,image/*"
                    multiple
                    disabled={processingPhoto}
                    className="hidden"
                    onChange={(e) => handlePhotoSelect(e)}
                  />
                </label>
              </div>
              {processingPhoto && (
                <span className="text-[11px] text-[#81C64D] flex items-center gap-1.5">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Otimizando imagem...
                </span>
              )}
            </div>
          )}

          {existingPhotos.length - deletedPhotos.length + newPhotos.length === 0 ? (
            <div className="text-center py-6 text-slate-500 text-xs border border-dashed border-slate-800 rounded-xl">
              Nenhuma foto anexada a este serviço ainda.
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
              {existingPhotos.map((photoName) => {
                const marcadaParaExcluir = deletedPhotos.includes(photoName)
                const url = existingReport
                  ? fotosGuardadas[photoName] || serviceReportsService.getFileUrl(existingReport, photoName)
                  : ''
                return (
                  <div
                    key={photoName}
                    className={`relative group rounded-xl overflow-hidden border ${
                      marcadaParaExcluir
                        ? 'border-rose-900/60 opacity-40 bg-rose-950/20'
                        : 'border-slate-800 bg-slate-950'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => url && setPreviewModalUrl(url)}
                      className="aspect-video w-full overflow-hidden bg-slate-950 flex items-center justify-center"
                    >
                      {url ? (
                        <img
                          src={url}
                          alt="Foto do servico"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <ImageIcon className="w-5 h-5 text-slate-600" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        marcadaParaExcluir
                          ? handleUndoRemoveExistingPhoto(photoName)
                          : handleRemoveExistingPhoto(photoName)
                      }
                      className="absolute top-1 right-1 rounded-md bg-slate-900/90 p-1 text-slate-300 hover:text-white"
                      title={marcadaParaExcluir ? 'Desfazer remocao' : 'Remover foto'}
                    >
                      {marcadaParaExcluir ? (
                        <RotateCcw className="w-3.5 h-3.5" />
                      ) : (
                        <Trash2 className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                )
              })}

              {newPhotos.map((p, idx) => (
                <div
                  key={`nova-${idx}`}
                  className="relative group rounded-xl overflow-hidden border border-[#81C64D]/40 bg-slate-950"
                >
                  <button
                    type="button"
                    onClick={() => p.previewUrl && setPreviewModalUrl(p.previewUrl)}
                    className="aspect-video w-full overflow-hidden bg-slate-950 flex items-center justify-center"
                  >
                    <img
                      src={p.previewUrl}
                      alt="Nova foto"
                      className="w-full h-full object-cover"
                    />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemoveNewPhoto(idx)}
                    className="absolute top-1 right-1 rounded-md bg-slate-900/90 p-1 text-slate-300 hover:text-white"
                    title="Remover foto"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                  <span className="absolute bottom-1 left-1 rounded bg-[#81C64D] px-1.5 py-0.5 text-[9px] font-bold text-[#121926]">
                    nova
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Parecer Tecnico Geral apenas para OS sem equipamentos vinculados */}
      {orderEquipments.length === 0 && (
        <div className="bg-[#121926] border border-slate-800 rounded-2xl p-6 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <div>
              <h2 className="text-sm font-bold text-white uppercase tracking-wider flex items-center gap-2">
                <span className="flex items-center justify-center w-5 h-5 rounded-full bg-[#81C64D] text-[#121926] text-xs font-extrabold">
                  2
                </span>
                Parecer Técnico & Diagnóstico (OS sem climatizadores)
              </h2>
            </div>
          </div>

          <Textarea
            rows={3}
            placeholder="Descreva o serviço executado de forma geral nesta OS..."
            value={technicalSummary}
            onChange={(e) => setTechnicalSummary(e.target.value)}
            className="bg-slate-900 border-slate-700 text-xs text-slate-200 resize-none"
          />
        </div>
      )}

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
          {/*
            "INICIAR OS" — tirar `delayed` daqui (02/12/2026).

            Pela regra do dono, OS que ninguém abriu continua `open`; só vira
            `delayed` a que foi INICIADA e cujo dia passou (`os_atrasadas.js`).
            Logo, uma OS atrasada nunca está "por começar": oferecer "Iniciar"
            nela mandava o técnico refazer a preparação de um serviço que ele já
            tinha começado. O caminho certo é "Retomar", que é o botão abaixo.
          */}
          {order.status === 'open' && (
            <Button
              type="button"
              onClick={openPreparation}
              disabled={submitting || finishedLocked}
              className="bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs h-10 shadow-md px-4"
            >
              <PlayCircle className="w-4 h-4 mr-1.5" />
              Iniciar OS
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

          {/* `delayed` também retoma: o técnico precisa poder voltar a executar
              uma OS que virou atrasada sem sair da tela (02/12/2026). */}
          {(order.status === 'paused' || order.status === 'delayed') && (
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
            disabled={submitting || finishedLocked || !!avisoGravacao}
            className="border-slate-700 bg-slate-800 text-slate-200 text-xs h-10"
          >
            <Save className="w-4 h-4 mr-1.5" />
            Salvar Rascunho
          </Button>

          {(order.status === 'in_progress' ||
            order.status === 'paused' ||
            order.status === 'delayed' ||
            isAdmin) && (
            <Button
              type="button"
              onClick={() => handleFinalizeReport(true)}
              disabled={submitting || finishedLocked || !!avisoGravacao}
              className="bg-[#81C64D] hover:bg-[#72b442] text-[#111827] font-bold text-xs h-10 px-6 shadow-lg shadow-[#81C64D]/25"
            >
              {submitting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4 mr-1.5" />
                  {modoOffline ? 'Finalizar e guardar no aparelho' : 'Finalizar Serviço & Baixar Estoque'}
                </>
              )}
            </Button>
          )}
        </div>
      </div>

      {/* Modal de Preparação: obrigatório apenas ao Iniciar a OS */}
      {preparationTemplate && (
        <PreparationChecklistModal
          open={preparationModalOpen}
          template={preparationTemplate}
          checklist={preparationChecklist}
          onChangeChecklist={setPreparationChecklist}
          existingPhotos={preparationExistingPhotos.filter(
            (p) => !preparationDeletedPhotos.includes(p),
          )}
          getExistingPhotoUrl={(filename) =>
            fotosGuardadas[filename] || (existingReport ? serviceReportsService.getFileUrl(existingReport, filename) : '')
          }
          onRemoveExistingPhoto={(filename) =>
            setPreparationDeletedPhotos((prev) =>
              prev.includes(filename) ? prev : [...prev, filename],
            )
          }
          newPhotos={preparationNewPhotos}
          onAddNewPhotos={(photos) => setPreparationNewPhotos((prev) => [...prev, ...photos])}
          onRemoveNewPhoto={(idx) =>
            setPreparationNewPhotos((prev) => prev.filter((_, i) => i !== idx))
          }
          saving={savingPreparation}
          onConfirm={handleConfirmPreparation}
          onClose={() => setPreparationModalOpen(false)}
          confirmLabel="Confirmar Preparação e Iniciar OS"
        />
      )}
    </div>
  )
}
async function salvarStatusDeExecucao(order: ServiceOrder, status: ServiceOrder['status']) {
  try {
    return await comPrazo(
      (signal) => serviceOrdersService.update(order.id, { status }, signal),
      PRAZO_GRAVACAO,
    )
  } catch (erro) {
    if (respostaIncerta(erro)) {
      const atual = await comPrazo((signal) => serviceOrdersService.getById(order.id, signal), 10_000)
        .catch(() => null)
      const empresa = (registro: ServiceOrder) => (registro as ServiceOrder & { empresa_id?: string }).empresa_id
      if (atual?.id === order.id && empresa(atual) === empresa(order) && atual.status === status) {
        return atual
      }
    }
    throw erro
  }
}
