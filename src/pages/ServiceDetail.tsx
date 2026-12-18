import React, { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { serviceOrdersService } from '@/services/serviceOrders'
import { serviceReportsService } from '@/services/serviceReports'
import { clientsService } from '@/services/clients'
import { equipmentsService } from '@/services/equipments'
import { usersService } from '@/services/users'
import { questionnaireService } from '@/services/questionnaire'
import type {
  ServiceOrder,
  ServiceReport,
  Client,
  Equipment,
  User,
  ServiceOrderStatus,
  QuestionnaireTemplate,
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
  Edit2,
  Trash2,
  AlertTriangle,
  Search,
  X,
  Check,
  Wrench,
  Loader2,
} from 'lucide-react'
import { Textarea } from '@/components/ui/textarea'
import type { ServiceType, ServicePriority, ChecklistItem } from '@/types/database'

import { PreparationChecklistModal } from '@/components/PreparationChecklistModal'
import {
  buildPreparationTemplate,
  initPreparationChecklist,
  validatePreparation,
  PREPARATION_CHECKLIST_FIELD,
  readPreparationChecklist,
} from '@/lib/preparation'
import type { ProcessedImage } from '@/lib/imageCompressor'
import { generateQRCodeSvg, getPublicEquipmentUrl } from '@/lib/qrcode'
import {
  getServiceTypeLabel,
  getServiceStatusLabel,
  getServiceStatusBadgeClass,
  formatCurrency,
  parseCurrencyInput,
  equipmentKindNoun,
} from '@/lib/labels'
import { useAuth } from '@/contexts/AuthContext'
import { toast } from 'sonner'
import { stockService } from '@/services/stock'
import { returnStockForReport } from '@/lib/stockMovements'
import { lerOrdemLocal, urlDaFoto } from '@/lib/ordemLocal'
import { ehFalhaDeRede } from '@/lib/rede'
import { CloudOff } from 'lucide-react'

export default function ServiceDetail() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { isAdmin, isTechnician, isSales: ehVendedor, canEdit, canDelete } = useAuth()

  /**
   * Quem pode EXECUTAR (iniciar, pausar, retomar, finalizar).
   *
   * Pedido do dono (26/11/2026): "os botões de iniciar, pausar e finalizar não
   * pode ser disponível para os vendedores. Os vendedores devem poder
   * acompanhar o andamento da OS, ver as informações e os equipamentos, e
   * acessar o relatório técnico após a OS ser finalizada".
   *
   * Regra: administrador e técnico executam; vendedor acompanha e lê.
   * Uma permissão individual de `edit` em service_orders mantém a exceção
   * para quem o administrador liberar de propósito.
   */
  const podeExecutar = !ehVendedor || canEdit('service_orders')

  /**
   * OS AGENDADA PARA O FUTURO NÃO PODE SER INICIADA.
   *
   * Pedido do dono (26/11/2026): "o sistema não deveria deixar dar início a uma
   * OS em um dia no futuro".
   *
   * O motivo prático: ao iniciar, o sistema grava o horário real de começo e
   * abre o questionário de preparação. Iniciar amanhã uma OS de semana que vem
   * registra um início que não aconteceu, contamina o relatório e baixa
   * estoque antes da hora.
   *
   * Comparação de texto ISO serve: 'YYYY-MM-DD' ordena igual a data. Hoje e
   * datas passadas passam; só o futuro é barrado.
   */
  const hojeISO = new Date().toISOString().slice(0, 10)

  /**
   * ARMADILHA QUE ME CUSTOU UMA TELA EM BRANCO: este trecho lê `order`, mas
   * `const [order, setOrder] = useState(null)` é declarado MAIS ABAIXO no
   * arquivo. Em JavaScript `const` não sobe (temporal dead zone): acessar
   * antes de declarar lança ReferenceError, o componente inteiro falha e o
   * `#root` fica VAZIO — sem mensagem na tela, sem erro visível.
   *
   * Eu tinha usado `order?.scheduled_date` e achei que o optional chaining
   * protegia. Não protege: `?.` cobre valor nulo, não variável não declarada.
   *
   * Por isso a leitura vai para uma função com `function` (essa sobe) e é
   * chamada no render, quando `order` já existe.
   */
  /**
   * TRAVA DE INICIAR OS FUTURA — REMOVIDA EM 02/12/2026.
   *
   * O dono revogou a regra de 26/11: agora o técnico pode iniciar uma OS
   * futura. A função continua existindo (sempre false) porque o aviso azul da
   * tela ainda precisa saber que a OS é de outro dia — só não bloqueia mais.
   */
  function osEstaNoFuturo(): boolean {
    return false
  }
  // A CHAMADA fica depois de `const [order, setOrder]`, mais abaixo.
  // Chamar aqui executava a função antes de `order` existir e derrubava o
  // componente — tela em branco em TODA OS, não só na futura.

  // Edição e exclusão de OS são restritas ao administrador e perfis customizados com permissão em service_orders.
  // Técnicos NUNCA podem editar dados cadastrais ou excluir a OS.
  const canEditOS = !isTechnician && (isAdmin || canEdit('service_orders'))
  const canDeleteOS = !isTechnician && (isAdmin || canDelete('service_orders'))

  const [order, setOrder] = useState<ServiceOrder | null>(null)
  // Só agora `order` existe e esta leitura é segura.
  const osNoFuturo = osEstaNoFuturo()
  const [report, setReport] = useState<ServiceReport | null>(null)
  const [technicians, setTechnicians] = useState<User[]>([])
  const [clients, setClients] = useState<Client[]>([])
  const [allEquipments, setAllEquipments] = useState<Equipment[]>([])
  const [orderEquipments, setOrderEquipments] = useState<Equipment[]>([])
  const [loading, setLoading] = useState(true)

  // Quick editable fields (inline header)
  const [status, setStatus] = useState<ServiceOrderStatus>('open')
  const [technicianId, setTechnicianId] = useState<string>('')
  const [scheduledDate, setScheduledDate] = useState<string>('')
  const [scheduledTime, setScheduledTime] = useState<string>('')
  const [notes, setNotes] = useState<string>('')
  const [saving, setSaving] = useState(false)
  const [previewPhotoModal, setPreviewPhotoModal] = useState<string | null>(null)

  /**
   * MODO OFFLINE DA FICHA (dono, 18/12/2026).
   *
   * "Implemente sim a visualização offline de todas as informações da OS".
   *
   * Quando `true`, a tela está mostrando a CÓPIA DO APARELHO: nada é editável
   * (o servidor não está ali para receber) e um aviso amarelo explica a situação.
   * `fotosLocais` traz as fotos em `data:` URI para elas aparecerem sem rede.
   */
  const [modoOffline, setModoOffline] = useState(false)
  const [fotosLocais, setFotosLocais] = useState<Record<string, string>>({})
  const [baixadaEm, setBaixadaEm] = useState('')

  // Modal de Edição Completa da OS (Apenas Admin / Permissão)
  const [showEditModal, setShowEditModal] = useState(false)
  const [editOrderNumber, setEditOrderNumber] = useState('')
  const [isCheckingOrderNumber, setIsCheckingOrderNumber] = useState(false)
  const [orderNumberError, setOrderNumberError] = useState<string | null>(null)
  const [editTitle, setEditTitle] = useState('')
  const [editClientId, setEditClientId] = useState('')
  const [editEquipmentIds, setEditEquipmentIds] = useState<string[]>([])
  const [editEquipmentSearch, setEditEquipmentSearch] = useState('')
  const [editTechnicianId, setEditTechnicianId] = useState('')
  const [editServiceType, setEditServiceType] = useState<ServiceType>('preventive')
  const [editPriority, setEditPriority] = useState<ServicePriority>('medium')
  const [editStatus, setEditStatus] = useState<ServiceOrderStatus>('open')
  const [editScheduledDate, setEditScheduledDate] = useState('')
  const [editScheduledTime, setEditScheduledTime] = useState('')
  const [editDescription, setEditDescription] = useState('')
  const [editNotes, setEditNotes] = useState('')
  const [editTotalValue, setEditTotalValue] = useState('')
  const [savingEdit, setSavingEdit] = useState(false)

  // Diálogo de Exclusão da OS
  const [showDeleteDialog, setShowDeleteDialog] = useState(false)
  const [deletingOrder, setDeletingOrder] = useState(false)

  // Modal obrigatório de Preparação (ao Iniciar a OS)
  const [prepModalOpen, setPrepModalOpen] = useState(false)
  const [prepTemplate, setPrepTemplate] = useState<QuestionnaireTemplate | null>(null)
  const [prepChecklist, setPrepChecklist] = useState<ChecklistItem[]>([])
  const [prepExistingPhotos, setPrepExistingPhotos] = useState<string[]>([])
  const [prepNewPhotos, setPrepNewPhotos] = useState<ProcessedImage[]>([])
  const [prepDeletedPhotos, setPrepDeletedPhotos] = useState<string[]>([])
  const [prepSaving, setPrepSaving] = useState(false)
  const [prepOpening, setPrepOpening] = useState(false)

  useEffect(() => {
    async function load() {
      if (!id) return
      try {
        setLoading(true)
        const [ord, allTechs, allClients, allEqs] = await Promise.all([
          serviceOrdersService.getById(id),
          usersService.getTechnicians(),
          clientsService.getAll().catch(() => [] as Client[]),
          equipmentsService.getAll().catch(() => [] as Equipment[]),
        ])
        setOrder(ord)
        setStatus(ord.status)
        setTechnicianId(ord.technician_id || '')
        setScheduledDate(ord.scheduled_date || '')
        setScheduledTime(ord.scheduled_time || '')
        setNotes(ord.notes || '')
        setTechnicians(allTechs)
        setClients(allClients)
        setAllEquipments(allEqs)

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
        /**
         * SEM REDE: abre a CÓPIA DO APARELHO (dono, 18/12/2026).
         *
         * O técnico baixou a OS antes de sair. Se a rede cai, a ficha tem de
         * continuar legível — cliente, equipamentos, datas, valores, relatório
         * e fotos. Antes daqui saía "Erro ao carregar", que na frente do
         * cliente parece que o sistema perdeu o serviço.
         *
         * Só uso a cópia quando a falha é de REDE. Um 403 (sem permissão) ou um
         * 404 (OS apagada) não podem virar "estou offline" — isso esconderia o
         * problema real.
         */
        if (ehFalhaDeRede(err)) {
          try {
            const local = await lerOrdemLocal(id)
            if (local) {
              setOrder(local.ordem)
              setStatus(local.ordem.status)
              setTechnicianId(local.ordem.technician_id || '')
              setScheduledDate(local.ordem.scheduled_date || '')
              setScheduledTime(local.ordem.scheduled_time || '')
              setNotes(local.ordem.notes || '')
              setOrderEquipments(local.equipamentos)
              setReport(local.relatorio)
              setFotosLocais(local.fotos)
              setBaixadaEm(local.baixadaEm)
              setModoOffline(true)
              // Listas de apoio não vêm da cópia; a tela não edita offline.
              setTechnicians([])
              setClients([])
              setAllEquipments([])
              return
            }
            toast.error(
              'Sem internet e esta OS não está guardada no aparelho. Conecte-se e use "Baixar minhas OS" antes de sair para o campo.',
            )
          } catch {
            toast.error('Sem internet e não foi possível ler a cópia desta OS.')
          }
        } else {
          toast.error('Erro ao carregar os dados da ordem de serviço.')
        }
      } finally {
        setLoading(false)
      }
    }
    load()
  }, [id])

  // Serviço finalizado é imutável para técnicos: só o administrador ou quem tem permissão pode alterar
  const finishedLocked = order?.status === 'finished' && !canEditOS

  // Abrir Modal de Edição Completa
  const handleOpenEditModal = () => {
    if (!order) return
    setEditOrderNumber(order.order_number || '')
    setOrderNumberError(null)
    setEditTitle(order.title || '')
    setEditClientId(order.client_id || '')

    // Inicializa IDs dos equipamentos selecionados
    const initialEqIds =
      Array.isArray(order.equipment_ids) && order.equipment_ids.length > 0
        ? order.equipment_ids
        : order.equipment_id
          ? [order.equipment_id]
          : []
    setEditEquipmentIds(initialEqIds)
    setEditEquipmentSearch('')
    setEditTechnicianId(order.technician_id || '')
    setEditServiceType(order.service_type || 'preventive')
    setEditPriority(order.priority || 'medium')
    setEditStatus(order.status || 'open')
    setEditScheduledDate(order.scheduled_date || '')
    setEditScheduledTime(order.scheduled_time || '')
    setEditDescription(order.description || '')
    setEditNotes(order.notes || '')
    setEditTotalValue(
      order.total_value !== undefined && order.total_value !== null
        ? Number(order.total_value).toLocaleString('pt-BR', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          })
        : '',
    )
    setShowEditModal(true)
  }

  // Submeter Edição Completa da OS
  const handleSaveEditModal = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!order || !id) return
    if (!canEditOS) {
      toast.error('Você não tem permissão para editar ordens de serviço.')
      return
    }
    if (!editClientId) {
      toast.error('Selecione um cliente para a ordem de serviço.')
      return
    }
    if (!editTitle.trim()) {
      toast.error('O título da ordem de serviço é obrigatório.')
      return
    }

    const cleanOrderNumber = editOrderNumber.trim()
    if (!cleanOrderNumber) {
      toast.error('O código da ordem de serviço não pode ser vazio.')
      return
    }

    // Se o código foi alterado, checar duplicidade
    if (cleanOrderNumber !== order.order_number) {
      setSavingEdit(true)
      try {
        const isTaken = await serviceOrdersService.isOrderNumberTaken(cleanOrderNumber)
        if (isTaken) {
          setOrderNumberError(`O código "${cleanOrderNumber}" já está em uso por outra OS.`)
          toast.error(`O código "${cleanOrderNumber}" já está em uso por outra OS.`)
          setSavingEdit(false)
          return
        }
      } catch {
        toast.error('Erro ao verificar disponibilidade do código da OS.')
        setSavingEdit(false)
        return
      }
    }

    setSavingEdit(true)
    try {
      const primaryEquipmentId = editEquipmentIds.length > 0 ? editEquipmentIds[0] : ''
      const parsedValue = editTotalValue ? parseCurrencyInput(editTotalValue) : 0

      await serviceOrdersService.update(id, {
        order_number: cleanOrderNumber,
        title: editTitle.trim(),
        client_id: editClientId,
        equipment_id: primaryEquipmentId,
        equipment_ids: editEquipmentIds,
        technician_id: editTechnicianId || '',
        service_type: editServiceType,
        priority: editPriority,
        status: editStatus,
        scheduled_date: editScheduledDate,
        scheduled_time: editScheduledTime,
        description: editDescription.trim(),
        notes: editNotes.trim(),
        total_value: parsedValue,
      })

      // Cancelamento pelo modal de edição também devolve peças ao estoque
      if (editStatus === 'canceled' && order.status !== 'canceled' && report) {
        try {
          const techStock = await stockService.getByTechnician(order.technician_id || '')
          await returnStockForReport(order.technician_id, report, techStock)
        } catch (err) {
          console.error('Erro ao devolver peças ao estoque do técnico:', err)
        }
      }

      // Recarrega a OS com expand completo
      const freshOrder = await serviceOrdersService.getById(id)
      setOrder(freshOrder)
      setStatus(freshOrder.status)
      setTechnicianId(freshOrder.technician_id || '')
      setScheduledDate(freshOrder.scheduled_date || '')
      setScheduledTime(freshOrder.scheduled_time || '')
      setNotes(freshOrder.notes || '')

      // Re-resolve equipamentos
      let resolvedEquips: Equipment[] = []
      if (
        Array.isArray(freshOrder.expand?.equipment_ids) &&
        freshOrder.expand.equipment_ids.length > 0
      ) {
        resolvedEquips = freshOrder.expand.equipment_ids
      } else if (Array.isArray(freshOrder.equipment_ids) && freshOrder.equipment_ids.length > 0) {
        const fetched = await Promise.all(
          freshOrder.equipment_ids.map((eqId) => equipmentsService.getById(eqId).catch(() => null)),
        )
        resolvedEquips = fetched.filter(Boolean) as Equipment[]
      } else if (freshOrder.expand?.equipment_id) {
        resolvedEquips = [freshOrder.expand.equipment_id]
      } else if (freshOrder.equipment_id) {
        try {
          const single = await equipmentsService.getById(freshOrder.equipment_id)
          if (single) resolvedEquips = [single]
        } catch {
          /* ignore */
        }
      }
      setOrderEquipments(resolvedEquips)

      toast.success('Ordem de serviço atualizada com sucesso!')
      setShowEditModal(false)
    } catch (err) {
      console.error(err)
      toast.error('Erro ao salvar as alterações da ordem de serviço.')
    } finally {
      setSavingEdit(false)
    }
  }

  // Cancelar OS: devolve ao estoque do técnico todas as peças/produtos baixadas
  // pelo relatório desta OS (só quando entra em "cancelado").
  const handleCancelOrder = async (newStatus: ServiceOrderStatus) => {
    if (!order) return { id: order.id, status: newStatus } as ServiceOrder
    if (newStatus === 'canceled' && order.status !== 'canceled' && report) {
      try {
        const techStock = await stockService.getByTechnician(order.technician_id || '')
        await returnStockForReport(order.technician_id, report, techStock)
      } catch (err) {
        console.error('Erro ao devolver peças ao estoque do técnico:', err)
      }
    }
    return serviceOrdersService.update(order.id, { status: newStatus })
  }

  // Excluir Ordem de Serviço
  const handleDeleteOrder = async () => {
    if (!order || !id) return
    if (!canDeleteOS) {
      toast.error('Você não tem permissão para excluir ordens de serviço.')
      return
    }

    setDeletingOrder(true)
    try {
      // Devolve ao estoque do técnico as peças/produtos baixadas por esta OS
      if (order.technician_id && report) {
        try {
          const techStock = await stockService.getByTechnician(order.technician_id)
          await returnStockForReport(order.technician_id, report, techStock)
        } catch (err) {
          console.error('Erro ao devolver peças ao estoque do técnico:', err)
        }
      }

      // Se houver relatório vinculado, apagar o relatório primeiro para integridade
      if (report) {
        await serviceReportsService.delete(report.id)
      }

      await serviceOrdersService.delete(id)
      toast.success(`Ordem de serviço ${order.order_number} excluída com sucesso!`)
      navigate('/servicos')
    } catch (err) {
      console.error(err)
      toast.error('Erro ao excluir a ordem de serviço.')
    } finally {
      setDeletingOrder(false)
      setShowDeleteDialog(false)
    }
  }

  // Pausar / Retomar: técnico pausa quando não consegue terminar no dia
  const handlePauseResume = async () => {
    if (!order) return
    const pausing = order.status !== 'paused'
    try {
      /**
       * RETOMAR NO DIA SEGUINTE JÁ VIRA ATRASADA.
       *
       * Regra do dono (26/11/2026): "se ela sair de pausada para executando
       * [...] essa OS deveria entrar como atrasada, contando logo depois do
       * primeiro dia passado".
       *
       * Aqui a conta é feita na hora de gravar, e não só no hook de leitura:
       * o técnico vê o rótulo mudar no mesmo toque, sem esperar recarregar a
       * lista. O hook cobre o resto (quem abrir amanhã, o cron e o PDF).
       */
      const hoje = new Date().toISOString().slice(0, 10)
      const venceu = Boolean(order.scheduled_date) && order.scheduled_date < hoje
      const proximoStatus = pausing ? 'paused' : venceu ? 'delayed' : 'in_progress'
      const updated = await serviceOrdersService.update(order.id, {
        status: proximoStatus,
      })
      setOrder(updated)
      setStatus(updated.status)
      toast.success(pausing ? 'Serviço pausado. Pode ser retomado outro dia.' : 'Serviço retomado!')
    } catch (err) {
      toast.error('Erro ao atualizar o estado do serviço.')
    }
  }

  /**
   * FINALIZAR NESTA TELA (pedido do dono, 02/12/2026).
   *
   * "O botão de finalizar ele apenas finaliza a OS e não abre o relatório."
   *
   * Antes o botão só navegava para a tela de execução — mesmo destino do botão
   * de relatório ao lado, e sem mudar nada. Aqui ele marca `finished` direto.
   *
   * O QUE APROVEITA DA TELA: os campos do cabeçalho (técnico, data, hora,
   * observações) são salvos junto, para não perder o que o admin acabou de
   * digitar antes de fechar.
   *
   * O QUE NÃO FAZ: não exige foto nem assinatura. O relatório pode estar vazio
   * e mesmo assim a OS fecha — é o pedido explícito de separar as duas coisas.
   * Avisa, sem impedir, quando não há foto nenhuma no relatório.
   */
  const [finalizando, setFinalizando] = useState(false)

  const handleFinalizarAqui = async () => {
    if (!id || !order) return
    if (finishedLocked) {
      toast.error('Esta OS já está finalizada.')
      return
    }
    setFinalizando(true)
    try {
      const atualizada = await serviceOrdersService.update(id, {
        status: 'finished',
        technician_id: technicianId || order.technician_id || undefined,
        ...(isAdmin ? { scheduled_date: scheduledDate, scheduled_time: scheduledTime } : {}),
        notes,
      })
      setOrder(atualizada)
      setStatus('finished' as ServiceOrderStatus)
      const temFoto =
        (report?.photos?.length || 0) > 0 ||
        (report?.preparation_photos?.length || 0) > 0 ||
        (report?.equipment_sections || []).some((s: any) => (s?.photos || []).length > 0)
      if (temFoto) {
        toast.success(`OS ${order.order_number} finalizada.`)
      } else {
        toast.success(
          `OS ${order.order_number} finalizada sem fotos. Para anexar, use "Anexar Fotos".`,
          { duration: 8000 },
        )
      }
    } catch (err: any) {
      const msg = err?.response?.message || err?.message || 'Erro ao finalizar a ordem de serviço.'
      toast.error(msg, { duration: 8000 })
    } finally {
      setFinalizando(false)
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
      // Cancelamento pela barra de ações também devolve peças ao estoque
      if (status === 'canceled' && order.status !== 'canceled' && report) {
        try {
          const techStock = await stockService.getByTechnician(order.technician_id || '')
          await returnStockForReport(order.technician_id, report, techStock)
        } catch (err) {
          console.error('Erro ao devolver peças ao estoque do técnico:', err)
        }
      }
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

  // Iniciar OS: abre o Questionário de Preparação obrigatório; só após salvar
  // (relatório com preparation_checklist + fotos) a OS muda para Executando.
  const handleStartWithPreparation = async () => {
    if (!order || !id) return
    // Trava de segurança: mesmo que o botão apareça por algum caminho, a ação
    // não passa. A tela esconde, esta função recusa e o servidor também
    // recusa (hook os_nao_iniciar_futuro) — três camadas porque link direto,
    // histórico do navegador e o assistente existem.
    // (02/12/2026) A recusa por data futura saiu junto com a regra de 26/11.
    // O dono liberou iniciar adiantado; o servidor não recusa mais (`hook
    // os_nao_iniciar_futuro` virou só comentário).
    setPrepOpening(true)
    try {
      // 1. Resolve o questionário de Preparação cadastrado (target='preparation')
      const resolved = await questionnaireService.resolvePreparation(order.service_type)
      // 2. Template efetivo: cadastrado ou fallback padrão (EPIs/segurança)
      const tpl = buildPreparationTemplate(resolved, order.service_type)
      setPrepTemplate(tpl)
      // 3. Checklist inicial a partir das perguntas do template
      setPrepChecklist(initPreparationChecklist(tpl))
      // 4. Fotos já salvas em relatório anterior (revisão), se houver
      const savedRep = await serviceReportsService.getByServiceOrder(id)
      if (savedRep) {
        setReport(savedRep)
        setPrepExistingPhotos(
          Array.isArray(savedRep.preparation_photos) ? savedRep.preparation_photos : [],
        )
        const savedPrep = readPreparationChecklist(savedRep)
        if (savedPrep.length > 0) {
          setPrepChecklist(savedPrep)
        }
      } else {
        setPrepExistingPhotos([])
        setReport(null)
      }
      setPrepNewPhotos([])
      setPrepModalOpen(true)
    } catch {
      toast.error('Erro ao carregar o questionário de preparação.')
    } finally {
      setPrepOpening(false)
    }
  }

  // Salva a preparação (create/update do relatório com fotos) e SÓ depois
  // troca o estado da OS para Executando. Cancelar o modal não muda o estado.
  const handleConfirmPreparation = async () => {
    if (!order || !id) return
    const totalPhotos = prepExistingPhotos.length + prepNewPhotos.length
    const errors = validatePreparation(prepChecklist, totalPhotos)
    if (errors.length > 0) {
      toast.error(`Preparação incompleta: ${errors[0]}`)
      return
    }

    setPrepSaving(true)
    try {
      const nowStr = new Date().toISOString().slice(0, 16).replace('T', ' ')
      const savedRep = await serviceReportsService.getByServiceOrder(id)

      const prepPayload: Partial<ServiceReport> = {
        service_order_id: id,
        technician_id: order.technician_id || undefined,
        started_at: savedRep?.started_at || nowStr,
        [PREPARATION_CHECKLIST_FIELD]: prepChecklist,
      }
      const saveOptions = {
        newPreparationPhotos: prepNewPhotos.map((p) => p.file),
        deletedPreparationPhotos: prepDeletedPhotos,
      }

      let finalRep: ServiceReport
      if (savedRep) {
        finalRep = await serviceReportsService.update(savedRep.id, prepPayload, saveOptions)
      } else {
        finalRep = await serviceReportsService.create(prepPayload, saveOptions)
      }

      setReport(finalRep)
      setPrepExistingPhotos(
        Array.isArray(finalRep.preparation_photos) ? finalRep.preparation_photos : [],
      )
      setPrepNewPhotos([])
      setPrepDeletedPhotos([])

      // Somente após salvar a preparação a OS muda para Executando
      const updated = await serviceOrdersService.update(order.id, { status: 'in_progress' })
      setOrder(updated)
      setStatus(updated.status)
      setPrepModalOpen(false)
      toast.success('Preparação concluída! Ordem de serviço em execução.')
    } catch {
      toast.error('Erro ao registrar a preparação e iniciar a OS.')
    } finally {
      setPrepSaving(false)
    }
  }

  /**
   * Abre o relatório como rota do app (/servicos/:id/relatorio).
   *
   * Antes isto abria uma janela `window.open('', '_blank')`: no celular ela
   * ficava sem histórico e sem botão de fechar (e sem barra, no app instalado),
   * prendendo o técnico. Como rota, o voltar é navegação normal.
   */
  const handlePrintPdf = () => {
    if (!order) return
    navigate(`/servicos/${order.id}/relatorio`)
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
      {/*
        AVISO DE CÓPIA DO APARELHO (dono, 18/12/2026).

        Aparece quando a ficha está sendo lida do armazenamento local. Diz três
        coisas que o técnico precisa saber: que é cópia, de quando ela é, e que
        nada aqui pode ser alterado até a rede voltar. Sem o aviso ele tentaria
        editar e veria o botão falhar sem entender por quê.
      */}
      {modoOffline && (
        <div className="bg-amber-500/10 border border-amber-500/30 rounded-2xl p-4 flex items-start gap-3 text-xs text-amber-200">
          <CloudOff className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <strong>Sem internet — esta é a cópia guardada no aparelho.</strong> Os dados abaixo são
            os que você baixou
            {baixadaEm ? ` em ${new Date(baixadaEm).toLocaleString('pt-BR')}` : ''}. A ficha é só
            para consulta até a rede voltar; para preencher o questionário, use
            &quot;Executar&quot;.
          </div>
        </div>
      )}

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
          {/* EXECUTAR SERVIÇO — o botão que faltou travar.
              O dono apontou em 26/11/2026: mesmo depois de eu esconder
              Iniciar/Pausar/Finalizar, este botão continuava verde e levava à
              tela de execução. Eu tinha travado os botões de STATUS e esquecido
              o atalho de execução — o mesmo destino, por outra porta.
              Regra que ficou: ao esconder uma ação, procurar TODAS as entradas
              para a mesma tela, não só a mais visível. */}
          {/* EXECUTAR SERVIÇO — só DEPOIS de a OS ser iniciada.
              Pedido do dono (26/11/2026): "o botão de Executar Serviço fica
              disponível mesmo não tendo iniciado a OS".
              O caminho certo é: Iniciar (abre a preparação) -> OS em execução ->
              só então o checklist de execução. Mostrar antes de iniciar cria
              dois atalhos para a mesma tela e deixa o técnico pular a
              preparação, que é obrigatória. */}
          {/*
            ANEXAR FOTOS — o antigo "Editar Relatório de Execução" (02/12/2026).

            PEDIDO DO DONO: "troque o nome de Editar relatório para Anexar fotos.
            ... ficando o botão de Anexar Fotos, a funcionalidade de adicionar
            fotos, itens, alterar valor, assinatura, etc."

            POR QUE RENOMEAR: o nome dizia "relatório", o técnico abria esperando
            outra coisa e não achava que ali dentro ficavam foto, peça, valor e
            assinatura. "Anexar fotos" é a ação que ele executa no campo — o
            resto da tela vem junto, mas o nome precisa ser o do primeiro gesto.

            COR/ESTILO: deixou de ser o botão verde, porque o verde agora é do
            Finalizar. Dois botões verdes lado a lado, com funções diferentes,
            fazem o técnico apertar o errado — foi o que o dono apontou hoje.
          */}
          {!modoOffline &&
            podeExecutar &&
            (order.status === 'in_progress' || order.status === 'paused') && (
              <Button
                variant="outline"
                onClick={() => navigate(`/servicos/${order.id}/executar`)}
                className="border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white text-xs h-9"
              >
                <Camera className="w-4 h-4 mr-1.5 text-[#81C64D]" />
                {report ? 'Anexar Fotos' : 'Anexar Fotos (Checklist & Itens)'}
              </Button>
            )}

          {/* IMPRIMIR / PDF — só DEPOIS DE FINALIZADA.
              Pedido do dono (26/11/2026), para vendedor e técnico: "imprimir PDF
              só depois de finalizada". Antes de finalizar o relatório está
              incompleto — sem parecer, sem assinatura, às vezes sem foto — e um
              PDF assim entregue ao cliente vira documento errado na mão dele.
              O ADMINISTRADOR mantém o botão livre: ele confere o rascunho antes
              de fechar o serviço, e às vezes precisa do documento para cobrar.
              A regra de TELA combina com a de servidor, que já exige o relatório
              para finalizar. */}
          {(isAdmin || order.status === 'finished') && (
            <Button
              variant="outline"
              onClick={handlePrintPdf}
              className="border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs h-9"
            >
              <Printer className="w-4 h-4 mr-1.5" />
              Imprimir / Gerar PDF
            </Button>
          )}

          {/* Explica a ausência do PDF: sem isso a pessoa procura o botão e
              conclui que o sistema está quebrado. */}
          {!isAdmin && order.status !== 'finished' && (
            <span className="text-[11px] text-slate-400 bg-slate-800/60 border border-slate-700 rounded-lg px-2.5 py-1.5">
              O PDF fica disponível após finalizar a OS.
            </span>
          )}

          {/* Editar OS (Administrador / Permissão de OS) */}
          {!modoOffline && canEditOS && (
            <Button
              variant="outline"
              onClick={handleOpenEditModal}
              className="border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white text-xs h-9"
            >
              <Edit2 className="w-3.5 h-3.5 mr-1.5 text-[#81C64D]" />
              Editar OS
            </Button>
          )}

          {/* Excluir OS (Administrador / Permissão de exclusão de OS) */}
          {canDeleteOS && (
            <Button
              variant="outline"
              onClick={() => setShowDeleteDialog(true)}
              className="border-rose-900/50 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20 hover:text-rose-200 text-xs h-9"
            >
              <Trash2 className="w-3.5 h-3.5 mr-1.5" />
              Excluir OS
            </Button>
          )}
        </div>
      </div>

      {/* Main OS Header Card */}
      <div className="bg-[#121926] border border-slate-800 rounded-2xl p-6 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-800">
          <div className="space-y-2 min-w-0">
            {/* flex-wrap: no celular o valor desce para a linha de baixo em vez de ser espremido */}
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-base font-extrabold text-[#81C64D] whitespace-nowrap shrink-0">
                {order.order_number}
              </span>
              <Badge className="bg-[#314366] text-white border-0 text-xs uppercase font-semibold whitespace-nowrap shrink-0">
                {getServiceTypeLabel(order.service_type)}
              </Badge>
              <Badge className={`${getServiceStatusBadgeClass(status)} whitespace-nowrap shrink-0`}>
                {getServiceStatusLabel(status).toUpperCase()}
              </Badge>
              {/* Valor da OS definido pelo administrador */}
              {order.total_value !== undefined && order.total_value !== null && (
                <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#81C64D]/15 border border-[#81C64D]/30 whitespace-nowrap shrink-0">
                  <span className="text-[10px] text-slate-300">Valor da OS:</span>
                  <span className="font-mono text-xs font-bold text-[#81C64D]">
                    {formatCurrency(order.total_value)}
                  </span>
                </div>
              )}
              {/*
                MÃO DE OBRA JUNTO COM O VALOR DA OS (dono, 02/12/2026):
                "sai errado, com a mão de obra constando junto com as peças, mas
                precisa estar vinculada junto com o valor da OS".

                Aqui o selo antigo "Peças/Serviços: R$ 470" somava tudo num
                número só. Agora são dois: SERVIÇO (valor da OS + mão de obra,
                que é trabalho) e PEÇAS (material). Fica igual ao PDF — antes a
                tela e o papel diziam coisas diferentes.
              */}
              {report?.items_used && report.items_used.length > 0 && (
                <>
                  {(() => {
                    const ehServ = (it: any) => {
                      const tipo = String(it?.type || '').toLowerCase()
                      if (tipo === 'service') return true
                      if (tipo === 'part' || tipo === 'product') return false
                      if (
                        String(it?.unit || '')
                          .toLowerCase()
                          .indexOf('servi') >= 0
                      )
                        return true
                      const nome = String(it?.name || '')
                        .normalize('NFD')
                        .replace(/[\u0300-\u036f]/g, '')
                        .toUpperCase()
                      return /^(MAO DE OBRA|SERVICO|INSTALACAO|RELOCACAO|ESTRUTURA|VISITA|LAUDO)/.test(
                        nome,
                      )
                    }
                    const todos = report.items_used || []
                    const servs = todos.filter(ehServ)
                    const pecas = todos.filter((i) => !ehServ(i))
                    const soma = (l: any[]) =>
                      l.reduce((a, i) => a + (i.price || 0) * (i.quantity || 0), 0)
                    const maoDeObra = soma(servs)
                    const valorPecas = soma(pecas)
                    const servicoTotal = (Number(order.total_value) || 0) + maoDeObra
                    return (
                      <>
                        {maoDeObra > 0 && (
                          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-emerald-500/15 border border-emerald-500/30 whitespace-nowrap shrink-0">
                            <span className="text-[10px] text-emerald-200">
                              Serviço c/ mão de obra:
                            </span>
                            <span className="font-mono text-xs font-bold text-emerald-300">
                              {formatCurrency(servicoTotal)}
                            </span>
                          </div>
                        )}
                        {valorPecas > 0 && (
                          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-800 border border-slate-700 whitespace-nowrap shrink-0">
                            <span className="text-[10px] text-slate-400">Peças:</span>
                            <span className="font-mono text-xs font-semibold text-slate-200">
                              {formatCurrency(valorPecas)}
                            </span>
                          </div>
                        )}
                      </>
                    )
                  })()}
                </>
              )}
            </div>
            <h1 className="text-lg sm:text-xl font-bold text-white break-words">{order.title}</h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Ações de EXECUÇÃO — só para quem executa.
                Pedido do dono (26/11/2026): "os botões de iniciar, pausar e
                finalizar não pode ser disponível para os vendedores". O vendedor
                acompanha o andamento e lê o relatório, mas não mexe na execução.
                A trava é de TELA; a regra de servidor continua valendo por cima. */}
            {/* INICIAR: escondido quando a OS é de um dia futuro. */}
            {!modoOffline &&
              podeExecutar &&
              (order.status === 'open' || order.status === 'delayed') && (
                <Button
                  onClick={handleStartWithPreparation}
                  disabled={saving || finishedLocked || prepOpening}
                  className="bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs h-9 shadow-md"
                >
                  {prepOpening ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                      Abrindo preparação...
                    </>
                  ) : (
                    <>
                      <PlayCircle className="w-3.5 h-3.5 mr-1.5" />
                      Iniciar
                    </>
                  )}
                </Button>
              )}

            {!modoOffline && podeExecutar && order.status === 'in_progress' && (
              <Button
                onClick={handlePauseResume}
                disabled={saving || finishedLocked}
                className="border-amber-500/40 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20 text-xs h-9"
              >
                <PauseCircle className="w-3.5 h-3.5 mr-1.5" />
                Pausar
              </Button>
            )}

            {!modoOffline && podeExecutar && order.status === 'paused' && (
              <Button
                onClick={handlePauseResume}
                disabled={saving || finishedLocked}
                className="border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20 text-xs h-9"
              >
                <PlayCircle className="w-3.5 h-3.5 mr-1.5" />
                Retomar
              </Button>
            )}

            {/*
              FINALIZAR — FINALIZA DE VERDADE (pedido do dono, 02/12/2026).

              "O botão de finalizar ele apenas finaliza a OS e não abre o
              relatório, ficando o botão de Anexar Fotos, a funcionalidade de
              adicionar fotos, itens, alterar valor, assinatura, etc."

              ANTES: este botão só levava à tela de execução — o mesmo destino
              do outro botão verde ao lado. Dois botões, uma ação: o dono
              apertava "Finalizar" e caía no relatório, sem nada acontecer.

              AGORA: marca a OS como Finalizada nesta própria tela. Fotografar,
              lançar peça, corrigir valor e colher assinatura é trabalho do
              botão "Anexar Fotos", que fica ao lado.

              POR QUE `delayed` ENTRA: atraso é rótulo de DATE, não de trabalho.
              A OS iniciada ontem continua em execução — esconder o botão não
              atrasa menos, só impede o técnico de concluir.

              O RELATÓRIO NÃO É EXIGIDO AQUI: a regra de servidor que exigia
              relatório para finalizar deixaria a OS presa justamente quando não
              há o que fotografar (cliente ausente, serviço cancelado na hora).
              Quem avisa sobre foto/assinatura faltando é o Anexar Fotos; este
              botão cumpre o que o nome promete.
            */}
            {podeExecutar &&
              (order.status === 'in_progress' ||
                order.status === 'paused' ||
                order.status === 'delayed') && (
                <Button
                  onClick={() => handleFinalizarAqui()}
                  disabled={saving || finishedLocked || finalizando}
                  className="bg-[#81C64D] hover:bg-[#72b442] text-[#111827] font-semibold text-xs h-9 shadow-md"
                >
                  {finalizando ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                      Finalizando...
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5 mr-1.5" />
                      Finalizar OS
                    </>
                  )}
                </Button>
              )}

            {/* AVISO PARA QUEM SÓ ACOMPANHA.
                Sem isso o vendedor abre a OS, não encontra botão de execução e
                fica sem saber se é falta de permissão ou se a OS está travada. */}
            {!podeExecutar && (
              <span className="text-[11px] text-slate-400 bg-slate-800/60 border border-slate-700 rounded-lg px-2.5 py-1.5">
                Você acompanha esta OS. A execução é do técnico.
              </span>
            )}

            {/* Aviso INFORMATIVO de OS de outro dia — não bloqueia mais
                (02/12/2026). Serve para o técnico saber que está adiantando. */}
            {podeExecutar &&
              order.scheduled_date &&
              order.scheduled_date > hojeISO &&
              (order.status === 'open' || order.status === 'delayed') && (
                <span className="text-[11px] text-sky-300 bg-sky-500/10 border border-sky-500/30 rounded-lg px-2.5 py-1.5">
                  Agendada para {order.scheduled_date.split('-').reverse().join('/')} — pode ser
                  iniciada antes do dia.
                </span>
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
              {/*
                SEPARAÇÃO MÃO DE OBRA x PEÇA (dono, 02/12/2026): "sai errado,
                com a mão de obra constando junto com as peças, mas precisa
                estar vinculada junto com o valor da OS".

                Aqui a lista vira dois grupos com totais próprios. Serviço é
                TRABALHO: soma com o valor da OS. Peça é MATERIAL: tem o seu.
                Misturados, a tela dizia que a OS tinha R$ 470 de peça quando a
                peça custou R$ 320.
              */}
              {(() => {
                const ehServ = (it: any) => {
                  const tipo = String(it?.type || '').toLowerCase()
                  if (tipo === 'service') return true
                  if (tipo === 'part' || tipo === 'product') return false
                  if (
                    String(it?.unit || '')
                      .toLowerCase()
                      .indexOf('servi') >= 0
                  )
                    return true
                  const nome = String(it?.name || '')
                    .normalize('NFD')
                    .replace(/[\u0300-\u036f]/g, '')
                    .toUpperCase()
                  return /^(MAO DE OBRA|SERVICO|INSTALACAO|RELOCACAO|ESTRUTURA|VISITA|LAUDO)/.test(
                    nome,
                  )
                }
                const todos = report.items_used || []
                const servs = todos.filter(ehServ)
                const pecas = todos.filter((i) => !ehServ(i))
                const soma = (l: any[]) =>
                  l
                    .reduce((a, i) => a + (i.price || 0) * (i.quantity || 0), 0)
                    .toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
                return (
                  <>
                    {servs.length > 0 && (
                      <div>
                        <div className="flex items-center justify-between">
                          <strong className="text-emerald-300 block">
                            Mão de obra / serviços:
                          </strong>
                          <span className="text-[11px] font-mono text-emerald-400 font-bold">
                            R$ {soma(servs)}
                          </span>
                        </div>
                        <div className="mt-1 rounded-lg bg-emerald-500/5 border border-emerald-600/30 px-2 py-1">
                          <span className="text-[10px] text-slate-400">
                            Soma com o valor da OS — serviço não tem quantidade.
                          </span>
                        </div>
                      </div>
                    )}
                    <div className="flex items-center justify-between">
                      <strong className="text-slate-300 block">Peças utilizadas do estoque:</strong>
                      {pecas.length > 0 && (
                        <span className="text-[11px] font-mono text-[#81C64D] font-bold">
                          Total: R$ {soma(pecas)}
                        </span>
                      )}
                    </div>
                  </>
                )
              })()}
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
                      /**
                       * FOTO COM RESERVA LOCAL (dono, 18/12/2026).
                       *
                       * Com rede, a URL do servidor é a mais fresca. Sem rede ela
                       * não carrega, e a cópia do aparelho (`data:` URI) entra no
                       * lugar pelo `onError`. Sem essa reserva, a ficha offline
                       * mostrava quadrado em branco justamente na prova do serviço.
                       */
                      const foto = urlDaFoto(fotosLocais, photoName, () =>
                        serviceReportsService.getFileUrl(report, photoName),
                      )
                      const photoUrl = foto.src

                      // Acha se esta foto pertence a alguma seção de equipamento
                      let eqLabel = ''
                      if (Array.isArray(report.equipment_sections)) {
                        for (const sec of report.equipment_sections) {
                          if (Array.isArray(sec.photos) && sec.photos.includes(photoName)) {
                            eqLabel = sec.equipment_code
                              ? `${sec.equipment_code} (${
                                  sec.equipment_name ||
                                  equipmentKindNoun((sec as any).equipment_type)
                                })`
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
                              onError={(ev) => {
                                const alvo = ev.currentTarget
                                if (foto.fallback && alvo.src !== foto.fallback) {
                                  alvo.src = foto.fallback
                                }
                              }}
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

      {/* Modal de Edição Completa da OS (Admin / Permissão) */}
      {showEditModal && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
          onClick={() => !savingEdit && setShowEditModal(false)}
        >
          <div
            className="bg-[#121926] border border-slate-800 rounded-2xl w-full max-w-2xl max-h-[92vh] flex flex-col shadow-2xl my-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between p-5 border-b border-slate-800 shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-[#81C64D]/15 flex items-center justify-center border border-[#81C64D]/30">
                  <Edit2 className="w-4 h-4 text-[#81C64D]" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-white">Editar Ordem de Serviço</h2>
                  <p className="text-xs text-slate-400">
                    Altere os dados cadastrais, equipamentos, agendamento e atribuição.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowEditModal(false)}
                disabled={savingEdit}
                className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveEditModal} className="flex-1 overflow-y-auto p-5 space-y-4">
              {/* Código da OS */}
              <div className="space-y-1.5">
                <Label className="text-xs text-slate-300">
                  Código da OS <span className="text-[#81C64D]">*</span>
                </Label>
                <div className="relative">
                  <Input
                    required
                    value={editOrderNumber}
                    onChange={(e) => {
                      setEditOrderNumber(e.target.value)
                      setOrderNumberError(null)
                    }}
                    onBlur={async () => {
                      const clean = editOrderNumber.trim()
                      if (!clean || clean === order?.order_number) return
                      setIsCheckingOrderNumber(true)
                      try {
                        const isTaken = await serviceOrdersService.isOrderNumberTaken(clean)
                        if (isTaken) {
                          setOrderNumberError(`O código "${clean}" já está em uso por outra OS.`)
                        } else {
                          setOrderNumberError(null)
                        }
                      } catch {
                        /* ignore */
                      } finally {
                        setIsCheckingOrderNumber(false)
                      }
                    }}
                    placeholder="Ex: OS-2026-0001"
                    className={`bg-slate-900 font-mono text-xs text-white ${
                      orderNumberError
                        ? 'border-rose-500 focus-visible:ring-rose-500'
                        : 'border-slate-700 focus-visible:border-[#81C64D]'
                    }`}
                  />
                  {isCheckingOrderNumber && (
                    <div className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    </div>
                  )}
                </div>
                {orderNumberError && (
                  <p className="text-[11px] font-medium text-rose-400 flex items-center gap-1">
                    <span>⚠️</span>
                    <span>{orderNumberError}</span>
                  </p>
                )}
              </div>

              {/* Título da OS */}
              <div className="space-y-1.5">
                <Label className="text-xs text-slate-300">
                  Título da Ordem / Atividade <span className="text-[#81C64D]">*</span>
                </Label>
                <Input
                  required
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  placeholder="Ex: Manutenção Preventiva e Higienização"
                  className="bg-slate-900 border-slate-700 text-xs text-white"
                />
              </div>

              {/* Cliente */}
              <div className="space-y-1.5">
                <Label className="text-xs text-slate-300">
                  Cliente <span className="text-[#81C64D]">*</span>
                </Label>
                <select
                  required
                  value={editClientId}
                  onChange={(e) => {
                    const newCid = e.target.value
                    setEditClientId(newCid)
                    // Se mudou o cliente, limpa equipamentos que não pertencem ao novo cliente
                    setEditEquipmentIds((prev) =>
                      prev.filter((eqId) => {
                        const eq = allEquipments.find((e) => e.id === eqId)
                        return eq && eq.client_id === newCid
                      }),
                    )
                    setEditEquipmentSearch('')
                  }}
                  className="w-full bg-slate-900 border border-slate-700 text-xs rounded-lg px-3 py-2 text-slate-200 focus:outline-none focus:border-[#81C64D]"
                >
                  <option value="">Selecione um cliente...</option>
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} {c.company_name ? `(${c.company_name})` : ''}
                    </option>
                  ))}
                </select>
              </div>

              {/* Equipamentos Vinculados */}
              {(() => {
                const clientEquips = allEquipments.filter((e) => e.client_id === editClientId)
                const filteredClientEquips = clientEquips.filter((e) => {
                  if (!editEquipmentSearch.trim()) return true
                  const q = editEquipmentSearch.toLowerCase()
                  return (
                    e.code?.toLowerCase().includes(q) ||
                    e.name?.toLowerCase().includes(q) ||
                    e.model?.toLowerCase().includes(q) ||
                    e.location_area?.toLowerCase().includes(q) ||
                    e.brand?.toLowerCase().includes(q)
                  )
                })

                return (
                  <div className="space-y-2 p-3.5 bg-slate-900/60 border border-slate-800 rounded-xl">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Wrench className="w-4 h-4 text-[#81C64D]" />
                        <Label className="text-xs font-semibold text-slate-200">
                          Equipamentos Vinculados
                        </Label>
                        <Badge
                          variant="outline"
                          className={`text-[11px] font-bold ${
                            editEquipmentIds.length > 0
                              ? 'bg-[#81C64D]/15 text-[#81C64D] border-[#81C64D]/40'
                              : 'text-slate-400 border-slate-700'
                          }`}
                        >
                          {editEquipmentIds.length}{' '}
                          {editEquipmentIds.length === 1 ? 'selecionado' : 'selecionados'}
                        </Badge>
                      </div>

                      {clientEquips.length > 0 && (
                        <div className="flex items-center gap-2 text-xs">
                          {editEquipmentIds.length < clientEquips.length ? (
                            <button
                              type="button"
                              onClick={() => setEditEquipmentIds(clientEquips.map((e) => e.id))}
                              className="text-[11px] text-[#81C64D] hover:underline"
                            >
                              Selecionar todos ({clientEquips.length})
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setEditEquipmentIds([])}
                              className="text-[11px] text-slate-400 hover:text-rose-400 hover:underline"
                            >
                              Limpar seleção
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Chips selecionados */}
                    {editEquipmentIds.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {editEquipmentIds.map((eqId) => {
                          const eq = allEquipments.find((e) => e.id === eqId)
                          if (!eq) return null
                          return (
                            <span
                              key={eq.id}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs bg-[#81C64D]/15 border border-[#81C64D]/40 text-slate-100 font-medium"
                            >
                              <strong className="text-[#81C64D] font-mono text-[11px]">
                                {eq.code}
                              </strong>
                              <span className="truncate max-w-[200px]">{eq.name}</span>
                              <button
                                type="button"
                                onClick={() =>
                                  setEditEquipmentIds((prev) => prev.filter((id) => id !== eq.id))
                                }
                                className="text-slate-400 hover:text-white p-0.5 rounded-full hover:bg-slate-800 ml-0.5"
                                title="Remover"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </span>
                          )
                        })}
                      </div>
                    )}

                    {/* Lista pesquisável */}
                    {!editClientId ? (
                      <div className="text-xs text-slate-500 py-2 italic">
                        Selecione um cliente acima para listar e vincular equipamentos.
                      </div>
                    ) : clientEquips.length === 0 ? (
                      <div className="text-xs text-slate-500 py-2 italic">
                        Nenhum equipamento cadastrado para este cliente.
                      </div>
                    ) : (
                      <div className="space-y-2 pt-1">
                        <div className="relative">
                          <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                          <Input
                            type="text"
                            placeholder="Pesquisar por tag, nome, modelo ou local..."
                            value={editEquipmentSearch}
                            onChange={(e) => setEditEquipmentSearch(e.target.value)}
                            className="pl-8 bg-slate-950 border-slate-700 text-xs text-white h-8"
                          />
                          {editEquipmentSearch && (
                            <button
                              type="button"
                              onClick={() => setEditEquipmentSearch('')}
                              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white text-xs"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>

                        <div className="max-h-40 overflow-y-auto space-y-1 pr-1 rounded-lg border border-slate-800 bg-slate-950/60 p-1">
                          {filteredClientEquips.length === 0 ? (
                            <div className="text-xs text-slate-500 p-2 text-center">
                              Nenhum equipamento encontrado com &ldquo;{editEquipmentSearch}&rdquo;.
                            </div>
                          ) : (
                            filteredClientEquips.map((eq) => {
                              const isSelected = editEquipmentIds.includes(eq.id)
                              return (
                                <div
                                  key={eq.id}
                                  onClick={() => {
                                    setEditEquipmentIds((prev) =>
                                      isSelected
                                        ? prev.filter((id) => id !== eq.id)
                                        : [...prev, eq.id],
                                    )
                                  }}
                                  className={`flex items-center justify-between p-2 rounded-md text-xs cursor-pointer transition-colors ${
                                    isSelected
                                      ? 'bg-[#81C64D]/20 border border-[#81C64D]/40 text-white'
                                      : 'hover:bg-slate-800/80 text-slate-300 border border-transparent'
                                  }`}
                                >
                                  <div className="flex items-center gap-2.5 min-w-0">
                                    <div
                                      className={`w-4 h-4 rounded flex items-center justify-center shrink-0 border ${
                                        isSelected
                                          ? 'bg-[#81C64D] border-[#81C64D] text-[#121926]'
                                          : 'border-slate-600 bg-slate-900'
                                      }`}
                                    >
                                      {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                                    </div>
                                    <div className="truncate">
                                      <span className="font-mono font-bold text-[#81C64D] mr-2">
                                        {eq.code}
                                      </span>
                                      <span className="font-medium text-slate-100">{eq.name}</span>
                                      {eq.location_area && (
                                        <span className="text-[11px] text-slate-400 ml-2">
                                          • {eq.location_area}
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                  <span className="text-[10px] text-slate-400 shrink-0 ml-2">
                                    {eq.brand || eq.type || ''}
                                  </span>
                                </div>
                              )
                            })
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )
              })()}

              {/* Grid: Tipo, Prioridade, Estado, Técnico */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="space-y-1.5">
                  <Label className="text-xs text-slate-300">Tipo de Serviço</Label>
                  <select
                    value={editServiceType}
                    onChange={(e) => setEditServiceType(e.target.value as ServiceType)}
                    className="w-full bg-slate-900 border border-slate-700 text-xs rounded-lg px-3 py-2 text-slate-200 focus:outline-none focus:border-[#81C64D]"
                  >
                    <option value="preventive">Manutenção Preventiva</option>
                    <option value="corrective">Manutenção Corretiva</option>
                    <option value="installation">Instalação</option>
                    <option value="inspection">Vistoria Técnica</option>
                    <option value="emergency">Emergencial / Plantão</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs text-slate-300">Prioridade</Label>
                  <select
                    value={editPriority}
                    onChange={(e) => setEditPriority(e.target.value as ServicePriority)}
                    className="w-full bg-slate-900 border border-slate-700 text-xs rounded-lg px-3 py-2 text-slate-200 focus:outline-none focus:border-[#81C64D]"
                  >
                    <option value="low">Baixa</option>
                    <option value="medium">Média</option>
                    <option value="high">Alta</option>
                    <option value="urgent">Urgente</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs text-slate-300">Estado da OS</Label>
                  <select
                    value={editStatus}
                    onChange={(e) => setEditStatus(e.target.value as ServiceOrderStatus)}
                    className="w-full bg-slate-900 border border-slate-700 text-xs rounded-lg px-3 py-2 text-slate-200 focus:outline-none focus:border-[#81C64D]"
                  >
                    <option value="open">Aberto</option>
                    <option value="in_progress">Executando</option>
                    <option value="paused">Pausado</option>
                    <option value="finished">Finalizado</option>
                    <option value="delayed">Atrasado</option>
                    <option value="canceled">Cancelado</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs text-slate-300">Técnico Responsável</Label>
                  <select
                    value={editTechnicianId}
                    onChange={(e) => setEditTechnicianId(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-700 text-xs rounded-lg px-3 py-2 text-slate-200 focus:outline-none focus:border-[#81C64D]"
                  >
                    <option value="">Não atribuído</option>
                    {technicians.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} {t.vehicle ? `(${t.vehicle})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Grid: Data e Hora */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="space-y-1.5">
                  <Label className="text-xs text-slate-300">Data Agendada</Label>
                  <Input
                    type="date"
                    value={editScheduledDate}
                    onChange={(e) => setEditScheduledDate(e.target.value)}
                    className="bg-slate-900 border-slate-700 text-xs text-white"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs text-slate-300">Horário Previsto</Label>
                  <Input
                    type="time"
                    value={editScheduledTime}
                    onChange={(e) => setEditScheduledTime(e.target.value)}
                    className="bg-slate-900 border-slate-700 text-xs text-white"
                  />
                </div>
              </div>

              {/* Valor da OS definido pelo administrador */}
              <div className="space-y-1.5 p-3 bg-slate-900/60 border border-slate-800 rounded-xl">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-semibold text-slate-200">
                    Valor da Ordem de Serviço (R$)
                  </Label>
                  <span className="text-[10px] text-slate-400">Opcional</span>
                </div>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-[#81C64D]">
                    R$
                  </span>
                  <Input
                    type="text"
                    inputMode="decimal"
                    placeholder="0,00"
                    value={editTotalValue}
                    onChange={(e) => setEditTotalValue(e.target.value)}
                    onBlur={() => {
                      if (editTotalValue.trim()) {
                        const parsed = parseCurrencyInput(editTotalValue)
                        setEditTotalValue(
                          parsed.toLocaleString('pt-BR', {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          }),
                        )
                      }
                    }}
                    className="bg-slate-900 border-slate-700 pl-9 text-xs text-white font-mono"
                  />
                </div>
                <p className="text-[11px] text-slate-500">
                  Valor acordado com o cliente. Atualiza a ficha e o cabeçalho financeiro do PDF.
                </p>
              </div>

              {/* Descrição e Observações */}
              <div className="space-y-1.5">
                <Label className="text-xs text-slate-300">Descrição do Serviço / Instruções</Label>
                <Textarea
                  rows={2}
                  value={editDescription}
                  onChange={(e) => setEditDescription(e.target.value)}
                  placeholder="Descreva detalhes, orientações ou problema relatado pelo cliente..."
                  className="bg-slate-900 border-slate-700 text-xs text-white resize-none"
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs text-slate-300">Observações Internas (Equipe)</Label>
                <Textarea
                  rows={2}
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  placeholder="Instruções para a equipe de campo, acesso ao local..."
                  className="bg-slate-900 border-slate-700 text-xs text-white resize-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-800">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setShowEditModal(false)}
                  disabled={savingEdit}
                  className="text-slate-400 hover:text-white"
                >
                  Cancelar
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  disabled={savingEdit || Boolean(orderNumberError)}
                  className="bg-[#81C64D] hover:bg-[#72b442] text-[#111827] font-semibold"
                >
                  {savingEdit ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                      Salvando...
                    </>
                  ) : (
                    <>
                      <Save className="w-3.5 h-3.5 mr-1.5" />
                      Salvar Alterações
                    </>
                  )}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Diálogo de Confirmação para Excluir OS */}
      {showDeleteDialog && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => !deletingOrder && setShowDeleteDialog(false)}
        >
          <div
            className="bg-[#121926] border border-slate-800 rounded-2xl w-full max-w-md p-6 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-12 h-12 rounded-xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center text-rose-400 mx-auto">
              <AlertTriangle className="w-6 h-6" />
            </div>

            <div className="text-center space-y-1.5">
              <h3 className="text-base font-bold text-white">Excluir Ordem de Serviço?</h3>
              <p className="text-xs text-slate-300">
                Tem certeza de que deseja apagar a ordem{' '}
                <strong className="text-white font-mono">{order?.order_number}</strong> (
                {order?.title})?
              </p>
            </div>

            {report && (
              <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs space-y-1">
                <div className="font-semibold flex items-center gap-1.5">
                  <span>⚠️</span>
                  <span>Esta OS já possui um relatório de execução salvo</span>
                </div>
                <p className="text-[11px] text-amber-200/80">
                  Ao confirmar, os dados do relatório e fotos vinculadas a esta OS também serão
                  removidos do sistema.
                </p>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setShowDeleteDialog(false)}
                disabled={deletingOrder}
                className="text-slate-400 hover:text-white"
              >
                Cancelar
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={handleDeleteOrder}
                disabled={deletingOrder}
                className="bg-rose-600 hover:bg-rose-500 text-white font-semibold"
              >
                {deletingOrder ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                    Excluindo...
                  </>
                ) : (
                  <>
                    <Trash2 className="w-3.5 h-3.5 mr-1.5" />
                    Sim, Excluir OS
                  </>
                )}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Modal obrigatório de Preparação (questionário + foto) ao Iniciar a OS */}
      {prepTemplate && (
        <PreparationChecklistModal
          open={prepModalOpen}
          template={prepTemplate}
          checklist={prepChecklist}
          onChangeChecklist={setPrepChecklist}
          existingPhotos={prepExistingPhotos}
          getExistingPhotoUrl={(filename) =>
            report ? serviceReportsService.getFileUrl(report, filename) : ''
          }
          onRemoveExistingPhoto={(filename) =>
            setPrepDeletedPhotos((prev) => (prev.includes(filename) ? prev : [...prev, filename]))
          }
          newPhotos={prepNewPhotos}
          onAddNewPhotos={(photos) => setPrepNewPhotos((prev) => [...prev, ...photos])}
          onRemoveNewPhoto={(idx) => setPrepNewPhotos((prev) => prev.filter((_, i) => i !== idx))}
          saving={prepSaving}
          onConfirm={handleConfirmPreparation}
          onClose={() => setPrepModalOpen(false)}
          confirmLabel="Confirmar Preparação e Iniciar OS"
        />
      )}
    </div>
  )
}
