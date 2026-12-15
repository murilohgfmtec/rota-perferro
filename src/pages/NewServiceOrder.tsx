import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { serviceOrdersService } from '@/services/serviceOrders'
import { clientsService } from '@/services/clients'
import { equipmentsService } from '@/services/equipments'
import { usersService } from '@/services/users'
import { useAuth } from '@/contexts/AuthContext'
import { feriadoEm } from '@/lib/feriados'
import type { Client, Equipment, User, ServiceType, ServicePriority } from '@/types/database'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { ArrowLeft, Plus, Loader2, Search, X, Check, Wrench, DollarSign } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { toast } from 'sonner'
import { parseCurrencyInput } from '@/lib/labels'

// Limite de equipamentos por OS (regra combinada com o cliente)
const MAX_SELECT = 50

// Rascunho da seleção: sobrevive a remontagem da tela e a um recarregamento
// acidental no celular. Antes, qualquer remontagem do componente (troca de rota,
// HMR, re-render do guard de permissão) zerava selectedEquipmentIds e o técnico
// perdia o que já tinha marcado — parte do "gravou 0 e 0 equipamentos".
const DRAFT_KEY = 'rota-perferro:nova-os:equipamentos'

function readDraftSelection(): string[] {
  try {
    const raw = sessionStorage.getItem(DRAFT_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : []
  } catch {
    return []
  }
}

/**
 * SELETOR DE CLIENTE COM BUSCA — pedido do dono (30/11/2026):
 * "precisa adicionar a pesquisa pelo cliente por nome ao criar uma OS, como foi
 * feito no orçamento".
 *
 * Antes era um `<select>` nativo com os 116 clientes em ordem alfabética: abrir
 * e rolar até achar. Quem atende no balcão com o cliente na frente não rola
 * lista — digita o começo do nome.
 *
 * Mesmo comportamento do seletor do orçamento:
 *   - busca sem acento e sem caixa (digitar "tradicao" acha "Tradição");
 *   - mostra documento junto do nome, porque cliente com nome parecido existe;
 *   - teclado: setas, Enter e Esc;
 *   - fecha ao clicar fora.
 */
function semAcentoCliente(txt: string): string {
  return (txt || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
}

interface ClienteBusca {
  id: string
  name: string
  document?: string
  city?: string
}

function SeletorCliente({
  clientes,
  selecionado,
  onEscolher,
}: {
  clientes: ClienteBusca[]
  selecionado: string
  onEscolher: (id: string) => void
}) {
  const [aberto, setAberto] = useState(false)
  const [busca, setBusca] = useState('')
  const [destaque, setDestaque] = useState(0)
  const caixa = useRef<HTMLDivElement | null>(null)

  const atual = clientes.find((c) => c.id === selecionado)

  const filtrados = useMemo(() => {
    const alvo = semAcentoCliente(busca.trim())
    if (!alvo) return clientes
    return clientes.filter((c) => {
      const nome = semAcentoCliente(c.name)
      const doc = (c.document || '').replace(/\D/g, '')
      const cidade = semAcentoCliente(c.city || '')
      const digitos = busca.replace(/\D/g, '')
      return (
        nome.includes(alvo) ||
        cidade.includes(alvo) ||
        (digitos.length > 2 && doc.includes(digitos))
      )
    })
  }, [clientes, busca])

  useEffect(() => {
    if (!aberto) return
    function fora(e: MouseEvent) {
      if (caixa.current && !caixa.current.contains(e.target as Node)) setAberto(false)
    }
    document.addEventListener('mousedown', fora)
    return () => document.removeEventListener('mousedown', fora)
  }, [aberto])

  useEffect(() => {
    setDestaque(0)
  }, [busca, aberto])

  const escolher = (c: ClienteBusca) => {
    onEscolher(c.id)
    setAberto(false)
    setBusca('')
  }

  return (
    <div className="relative" ref={caixa}>
      <button
        type="button"
        onClick={() => setAberto((a) => !a)}
        className="w-full flex items-center justify-between gap-2 bg-slate-900 border border-slate-700 hover:border-slate-600 rounded-lg px-3 py-2 text-xs text-left"
        aria-haspopup="listbox"
        aria-expanded={aberto}
      >
        <span className={atual ? 'text-slate-200 truncate' : 'text-slate-500 truncate'}>
          {atual ? atual.name : 'Selecione um cliente...'}
        </span>
        <Search className="w-3.5 h-3.5 text-slate-500 shrink-0" />
      </button>

      {aberto && (
        <div className="absolute z-50 left-0 right-0 mt-1 rounded-lg border border-slate-700 bg-slate-950 shadow-xl overflow-hidden">
          <div className="p-1.5 border-b border-slate-800">
            <Input
              autoFocus
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown') {
                  e.preventDefault()
                  setDestaque((d) => Math.min(d + 1, filtrados.length - 1))
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault()
                  setDestaque((d) => Math.max(d - 1, 0))
                } else if (e.key === 'Enter') {
                  e.preventDefault()
                  const alvo = filtrados[destaque]
                  if (alvo) escolher(alvo)
                } else if (e.key === 'Escape') {
                  e.preventDefault()
                  setAberto(false)
                }
              }}
              placeholder="Digite o nome do cliente..."
              className="bg-slate-900 border-slate-700 text-xs text-white h-8"
            />
          </div>

          <div className="max-h-56 overflow-y-auto" role="listbox">
            {filtrados.length === 0 && (
              <div className="px-2 py-3 text-[10px] text-slate-500">
                Nenhum cliente com “{busca}”.{' '}
                <button
                  type="button"
                  onClick={() => setAberto(false)}
                  className="underline text-slate-400"
                >
                  Fechar
                </button>
              </div>
            )}
            {filtrados.map((c, i) => (
              <button
                key={c.id}
                type="button"
                role="option"
                aria-selected={c.id === selecionado}
                onMouseEnter={() => setDestaque(i)}
                onClick={() => escolher(c)}
                className={`w-full text-left px-3 py-2 border-b border-slate-800 last:border-0 ${
                  i === destaque ? 'bg-slate-800' : ''
                } ${c.id === selecionado ? 'text-[#81C64D]' : 'text-slate-200'}`}
              >
                <span className="block text-xs truncate">{c.name}</span>
                {(c.document || c.city) && (
                  <span className="block text-[10px] text-slate-500 truncate">
                    {[c.document, c.city].filter(Boolean).join(' · ')}
                  </span>
                )}
              </button>
            ))}
          </div>

          <div className="px-3 py-1 border-t border-slate-800 text-[10px] text-slate-500">
            {filtrados.length} de {clientes.length} clientes
          </div>
        </div>
      )}
    </div>
  )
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
          usersService.getTechnicians(),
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
  const filteredEquipments = clientEquipments.filter((eq) => {
    if (!equipmentSearch.trim()) return true
    const q = equipmentSearch.toLowerCase()
    return (
      (eq.name || '').toLowerCase().includes(q) ||
      (eq.code || '').toLowerCase().includes(q) ||
      (eq.location_area || '').toLowerCase().includes(q) ||
      (eq.brand || '').toLowerCase().includes(q)
    )
  })

  // Grava a seleção a cada mudança (e limpa o rascunho quando fica vazia)
  useEffect(() => {
    try {
      if (selectedEquipmentIds.length > 0) {
        sessionStorage.setItem(DRAFT_KEY, JSON.stringify(selectedEquipmentIds))
      } else {
        sessionStorage.removeItem(DRAFT_KEY)
      }
    } catch {
      // sessionStorage indisponível (modo privado): seguir sem rascunho
    }
  }, [selectedEquipmentIds])

  const toggleEquipment = (eqId: string) => {
    setSelectedEquipmentIds((prev) => {
      if (prev.includes(eqId)) return prev.filter((id) => id !== eqId)
      if (prev.length >= MAX_SELECT) return prev
      return [...prev, eqId]
    })
  }

  const removeEquipment = (eqId: string) => {
    setSelectedEquipmentIds((prev) => prev.filter((id) => id !== eqId))
  }

  const selectAllClientEquipments = () => {
    const allIds = clientEquipments.slice(0, MAX_SELECT).map((e) => e.id)
    if (clientEquipments.length > MAX_SELECT) {
      toast.warning(`Selecionados os ${MAX_SELECT} primeiros equipamentos (limite por OS).`)
    }
    setSelectedEquipmentIds(allIds)
  }

  const clearAllEquipments = () => {
    setSelectedEquipmentIds([])
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!canCreateOS) {
      toast.error('Você não tem permissão para cadastrar ordens de serviço.')
      return
    }
    if (!clientId) {
      toast.error('Selecione um cliente.')
      return
    }
    /**
     * EQUIPAMENTO AGORA É OPCIONAL (02/12/2026).
     *
     * Pedido do dono: "deixe poder criar uma OS sem selecionar equipamentos".
     * O caso existe de verdade: visita técnica em que o aparelho ainda não está
     * cadastrado, serviço no prédio todo, retorno sem aparelho definido. Antes,
     * o botão Criar ficava desabilitado e a pessoa não entendia por quê.
     */
    if (selectedEquipmentIds.length > MAX_SELECT) {
      toast.error(`Uma OS aceita no máximo ${MAX_SELECT} equipamentos.`)
      return
    }
    const trimmedCustomNumber = customOrderNumber.trim()

    // Se o código foi digitado, validar duplicidade antes de submeter
    if (trimmedCustomNumber) {
      setSubmitting(true)
      try {
        const isTaken = await serviceOrdersService.isOrderNumberTaken(trimmedCustomNumber)
        if (isTaken) {
          setNumberDuplicateError(
            `O código "${trimmedCustomNumber}" já está em uso por outra ordem de serviço.`,
          )
          toast.error(
            `O código "${trimmedCustomNumber}" já está em uso. Por favor, escolha outro código.`,
          )
          setSubmitting(false)
          return
        }
      } catch (err) {
        console.error(err)
        toast.error('Não foi possível verificar a disponibilidade do código da OS.')
        setSubmitting(false)
        return
      }
    } else {
      setSubmitting(true)
    }

    try {
      // Usa o código digitado ou gera automaticamente no padrão OS-2026-XXXX garantindo unicidade
      const orderNumber = trimmedCustomNumber || (await serviceOrdersService.generateOrderNumber())

      // Primary equipment_id for backwards compatibility + equipment_ids array
      const primaryEquipmentId =
        selectedEquipmentIds.length > 0 ? selectedEquipmentIds[0] : undefined

      /**
       * CONFLITO DE AGENDA: AVISA ANTES DE SALVAR (02/12/2026).
       *
       * O dono liberou mais de uma OS no mesmo dia/horário do mesmo técnico e
       * pediu só a mensagem. Como um 400 é recusa (recusa = não salva), a
       * checagem acontece aqui, como consulta: mostra o aviso com o número da
       * OS que já está no horário e salva assim mesmo.
       *
       * FALHA NA CHECAGEM NÃO IMPEDE DE SALVAR: se a rota não responder, a OS
       * é criada igual. Perder uma OS por causa de um aviso seria pior que
       * não avisar.
       */
      try {
        const conf = await serviceOrdersService.checarConflito({
          technicianId: technicianId || undefined,
          date: scheduledDate,
          time: scheduledTime,
        })
        if (conf.conflito && conf.mensagem) {
          toast.warning(conf.mensagem, { duration: 9000 })
        }
      } catch {
        // sem aviso é aceitável; bloquear não é
      }

      const parsedValue = totalValueInput ? parseCurrencyInput(totalValueInput) : undefined

      const newOrder = await serviceOrdersService.create({
        order_number: orderNumber,
        title,
        client_id: clientId,
        equipment_id: primaryEquipmentId,
        equipment_ids: selectedEquipmentIds,
        technician_id: technicianId || undefined,
        service_type: serviceType,
        status: 'open',
        priority,
        scheduled_date: scheduledDate,
        scheduled_time: scheduledTime,
        description,
        total_value: parsedValue,
      })

      // OS criada: o rascunho da seleção não serve mais
      try {
        sessionStorage.removeItem(DRAFT_KEY)
      } catch {
        // sem sessionStorage: nada a limpar
      }

      toast.success(
        `Ordem ${orderNumber} criada com sucesso! (${selectedEquipmentIds.length} equipamento(s))`,
      )
      navigate(`/servicos/${newOrder.id}`)
    } catch (err) {
      /**
       * O ERRO DO SERVIDOR PRECISA CHEGAR NA TELA (02/12/2026).
       *
       * A MARIA EDUARDA relatou "não consigo criar OS". A causa era real e
       * explicável: o técnico já tinha outra OS no mesmo dia e horário, e o
       * servidor respondeu 400 com a mensagem certa —
       * "O técnico já tem a OS OS-2026-1203 em 02/12/2026 às 09:00. Mude o
       * horário, escolha outro técnico..."
       *
       * A tela jogava isso no console e mostrava um "Erro ao salvar" genérico.
       * Para quem está usando, "erro ao salvar" é o mesmo que "não funciona", e
       * a pessoa tenta de novo do mesmo jeito. Mensagem de erro sem motivo é
       * pior que nenhuma: faz perder tempo procurando defeito onde não há.
       */
      console.error(err)
      const bruto: any = err
      const doServidor =
        (bruto && bruto.response && bruto.response.message) ||
        (bruto && bruto.message) ||
        (bruto && bruto.data && bruto.data.message) ||
        ''
      const detalhe = Array.isArray(bruto?.response?.data)
        ? bruto.response.data
            .map((d: any) => d?.message)
            .filter(Boolean)
            .join(' ')
        : ''
      const texto =
        doServidor && doServidor !== 'Failed to create record.'
          ? doServidor
          : detalhe ||
            'Erro ao salvar a nova ordem de serviço. Se o problema continuar, avise o administrador.'
      toast.error(texto, { duration: 8000 })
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
          {/* Campo de Código da OS (Opcional - se vazio, gera automático) */}
          <div className="space-y-1.5 p-3.5 bg-slate-900/60 border border-slate-800 rounded-xl">
            <div className="flex items-center justify-between">
              <Label className="text-xs font-semibold text-slate-200">
                Código da Ordem de Serviço (Número da OS)
              </Label>
              <span className="text-[11px] text-slate-400">
                Opcional • Deixe em branco para gerar automático
              </span>
            </div>
            <div className="relative">
              <Input
                placeholder={`Ex: OS-${new Date().getFullYear()}-1234 ou código próprio da empresa`}
                value={customOrderNumber}
                onChange={(e) => {
                  const val = e.target.value
                  setCustomOrderNumber(val)
                  setNumberDuplicateError(null)
                }}
                onBlur={async () => {
                  const val = customOrderNumber.trim()
                  if (!val) {
                    setNumberDuplicateError(null)
                    return
                  }
                  setIsCheckingNumber(true)
                  try {
                    const isTaken = await serviceOrdersService.isOrderNumberTaken(val)
                    if (isTaken) {
                      setNumberDuplicateError(`O código "${val}" já está cadastrado em outra OS.`)
                    } else {
                      setNumberDuplicateError(null)
                    }
                  } catch {
                    // Silently ignore blur check error, will be rechecked on submit
                  } finally {
                    setIsCheckingNumber(false)
                  }
                }}
                className={`bg-slate-950 border font-mono text-xs text-white ${
                  numberDuplicateError
                    ? 'border-rose-500 focus-visible:ring-rose-500'
                    : 'border-slate-700 focus-visible:border-[#81C64D]'
                }`}
              />
              {isCheckingNumber && (
                <div className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                </div>
              )}
            </div>

            {numberDuplicateError ? (
              <p className="text-[11px] font-medium text-rose-400 flex items-center gap-1">
                <span>⚠️</span>
                <span>{numberDuplicateError}</span>
              </p>
            ) : customOrderNumber.trim() ? (
              <p className="text-[11px] text-[#81C64D]">
                A OS será cadastrada com o código personalizado:{' '}
                <strong className="font-mono">{customOrderNumber.trim()}</strong>
              </p>
            ) : (
              <p className="text-[11px] text-slate-500">
                Se deixado em branco, o sistema gerará automaticamente no padrão{' '}
                <strong className="font-mono text-slate-400">
                  OS-{new Date().getFullYear()}-XXXX
                </strong>
                .
              </p>
            )}
          </div>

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

          <div className="space-y-1.5">
            <Label className="text-xs text-slate-300">
              Cliente <span className="text-[#81C64D]">*</span>
            </Label>
            <SeletorCliente
              clientes={clients}
              selecionado={clientId}
              onEscolher={(id) => {
                setClientId(id)
                setSelectedEquipmentIds([])
                setEquipmentSearch('')
              }}
            />
          </div>

          {/* Seleção Múltipla de Equipamentos com Pesquisa, Chips e Contador */}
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
                    selectedEquipmentIds.length > 0
                      ? 'bg-[#81C64D]/15 text-[#81C64D] border-[#81C64D]/40'
                      : 'text-slate-400 border-slate-700'
                  }`}
                >
                  {selectedEquipmentIds.length}{' '}
                  {selectedEquipmentIds.length === 1 ? 'selecionado' : 'selecionados'}
                </Badge>
              </div>

              {clientEquipments.length > 0 && (
                <div className="flex items-center gap-2 text-xs">
                  {selectedEquipmentIds.length < clientEquipments.length ? (
                    <button
                      type="button"
                      onClick={selectAllClientEquipments}
                      className="text-[11px] text-[#81C64D] hover:underline"
                    >
                      Selecionar todos ({clientEquipments.length})
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={clearAllEquipments}
                      className="text-[11px] text-slate-400 hover:text-rose-400 hover:underline"
                    >
                      Limpar seleção
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Chips dos equipamentos já selecionados */}
            {selectedEquipmentIds.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {selectedEquipmentIds.map((eqId) => {
                  const eq = equipments.find((e) => e.id === eqId)
                  if (!eq) return null
                  return (
                    <span
                      key={eq.id}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs bg-[#81C64D]/15 border border-[#81C64D]/40 text-slate-100 font-medium"
                    >
                      <strong className="text-[#81C64D] font-mono text-[11px]">{eq.code}</strong>
                      <span className="truncate max-w-[200px]">{eq.name}</span>
                      <button
                        type="button"
                        onClick={() => removeEquipment(eq.id)}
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

            {/* Campo de pesquisa de equipamentos do cliente */}
            {clientEquipments.length === 0 ? (
              <div className="text-xs text-slate-500 py-2 italic">
                {clientId
                  ? 'Nenhum equipamento cadastrado para este cliente.'
                  : 'Selecione um cliente acima para listar os equipamentos.'}
              </div>
            ) : (
              <div className="space-y-2 pt-1">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <Input
                    type="text"
                    placeholder="Pesquisar por tag, nome, modelo ou local..."
                    value={equipmentSearch}
                    onChange={(e) => {
                      setEquipmentSearch(e.target.value)
                      setIsEquipmentDropdownOpen(true)
                    }}
                    onFocus={() => setIsEquipmentDropdownOpen(true)}
                    className="pl-8 bg-slate-950 border-slate-700 text-xs text-white h-8"
                  />
                  {equipmentSearch && (
                    <button
                      type="button"
                      onClick={() => setEquipmentSearch('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white text-xs"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {/* Lista de equipamentos selecionáveis */}
                <div className="max-h-48 overflow-y-auto space-y-1 pr-1 rounded-lg border border-slate-800 bg-slate-950/60 p-1">
                  {filteredEquipments.length === 0 ? (
                    <div className="text-xs text-slate-500 p-2 text-center">
                      Nenhum equipamento encontrado com &ldquo;{equipmentSearch}&rdquo;.
                    </div>
                  ) : (
                    filteredEquipments.map((eq) => {
                      const isSelected = selectedEquipmentIds.includes(eq.id)
                      // Linha é <button type="button"> de verdade: antes era uma <div>
                      // com onClick e, sem largura/altura garantidas por layout, a área
                      // clicável colapsava (linhas de 10x10 px) e o clique ora acertava
                      // um filho, ora nada. Como button, a área é a linha inteira e o
                      // teclado também funciona.
                      return (
                        <button
                          key={eq.id}
                          type="button"
                          role="checkbox"
                          aria-checked={isSelected}
                          aria-label={`${eq.code} ${eq.name}`}
                          onClick={() => toggleEquipment(eq.id)}
                          className={`w-full min-h-[44px] flex items-stretch justify-between gap-2 px-2 py-2 rounded-md text-xs text-left cursor-pointer transition-colors select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#81C64D] ${
                            isSelected
                              ? 'bg-[#81C64D]/20 border border-[#81C64D]/40 text-white'
                              : 'hover:bg-slate-800/80 text-slate-300 border border-transparent'
                          }`}
                        >
                          <span className="flex items-center gap-2.5 min-w-0 flex-1">
                            <span
                              className={`w-4 h-4 rounded flex items-center justify-center shrink-0 border pointer-events-none ${
                                isSelected
                                  ? 'bg-[#81C64D] border-[#81C64D] text-[#121926]'
                                  : 'border-slate-600 bg-slate-900'
                              }`}
                            >
                              {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                            </span>
                            <span className="truncate pointer-events-none">
                              <span className="font-mono font-bold text-[#81C64D] mr-2">
                                {eq.code}
                              </span>
                              <span className="font-medium text-slate-100">{eq.name}</span>
                              {eq.location_area && (
                                <span className="text-[11px] text-slate-400 ml-2">
                                  • {eq.location_area}
                                </span>
                              )}
                            </span>
                          </span>

                          <span className="text-[10px] text-slate-400 shrink-0 self-center pointer-events-none">
                            {eq.brand || eq.type || ''}
                          </span>
                        </button>
                      )
                    })
                  )}
                </div>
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
                      {t.name} {t.vehicle ? `(${t.vehicle})` : ''}
                    </option>
                  ))}
                </select>
              ) : technicians.length > 0 ? (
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
              {(() => {
                const f = feriadoEm(scheduledDate)
                if (!f) return null
                const nacional = f.tipo === 'nacional'
                return (
                  <p
                    className={`text-[11px] rounded-lg px-2 py-1.5 border ${
                      nacional
                        ? 'bg-slate-700/40 border-slate-500/60 text-slate-100'
                        : 'bg-slate-800/40 border-dashed border-slate-500/60 text-slate-300'
                    }`}
                  >
                    <strong>{nacional ? 'Feriado nacional' : 'Ponto facultativo'}:</strong> {f.nome}
                    .{' '}
                    {nacional
                      ? 'O cliente provavelmente não atende neste dia.'
                      : 'O comércio costuma abrir — confirme com o cliente.'}
                  </p>
                )
              })()}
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

          {/* Campo de Valor da OS (Administrador / Perfis autorizados) */}
          <div className="space-y-1.5 p-3.5 bg-slate-900/60 border border-slate-800 rounded-xl">
            <div className="flex items-center justify-between">
              <Label className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                <DollarSign className="w-3.5 h-3.5 text-[#81C64D]" />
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
                value={totalValueInput}
                onChange={(e) => setTotalValueInput(e.target.value)}
                onBlur={() => {
                  if (totalValueInput.trim()) {
                    const parsed = parseCurrencyInput(totalValueInput)
                    setTotalValueInput(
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
              Valor acordado com o cliente para a prestação do serviço. Aparecerá na ficha da OS e
              no PDF do relatório.
            </p>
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
            {/* Equipamento virou OPCIONAL em 02/12/2026: o botão não depende
                mais da seleção. Fica só o aviso, em tom de informação. */}
            <Button
              type="submit"
              disabled={submitting}
              className="bg-[#81C64D] hover:bg-[#72b442] text-[#111827] font-semibold text-xs h-9 px-6 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Criar Ordem de Serviço'}
            </Button>
            {selectedEquipmentIds.length === 0 && (
              <span className="text-[11px] text-slate-400">
                Sem equipamento — a OS pode ser vinculada depois
              </span>
            )}
          </div>
        </form>
      </div>
    </div>
  )
}
