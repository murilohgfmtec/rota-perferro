import React, { useEffect, useState } from 'react'
import { nomesDaEquipe, serviceOrdersService } from '@/services/serviceOrders'
import { usersService } from '@/services/users'
import { useAuth } from '@/contexts/AuthContext'
import { useEmpresa } from '@/contexts/EmpresaContext'
import type { ServiceOrder, ServiceOrderStatus, User } from '@/types/database'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import {
  Plus,
  Search,
  Filter,
  Calendar,
  Clock,
  ArrowRight,
  UserCheck,
  CheckCircle2,
  FileText,
  AlertCircle,
} from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { getServiceTypeLabel, getServiceStatusLabel } from '@/lib/labels'
import OfflinePanel from '@/components/OfflinePanel'
import { empresaAtivaIdSincrono } from '@/lib/empresaAtiva'
import { offlineDB, pertenceAoTecnico } from '@/lib/offline'
import { ehFalhaDeRede } from '@/lib/rede'

const STATUS_MAP: Record<ServiceOrderStatus, { label: string; bg: string; text: string }> = {
  open: { label: getServiceStatusLabel('open'), bg: 'bg-sky-500/15', text: 'text-sky-400' },
  in_progress: {
    label: getServiceStatusLabel('in_progress'),
    bg: 'bg-amber-500/15',
    text: 'text-amber-400',
  },
  finished: {
    label: getServiceStatusLabel('finished'),
    bg: 'bg-emerald-500/15',
    text: 'text-emerald-400',
  },
  delayed: { label: getServiceStatusLabel('delayed'), bg: 'bg-rose-500/15', text: 'text-rose-400' },
  canceled: {
    label: getServiceStatusLabel('canceled'),
    bg: 'bg-slate-500/15',
    text: 'text-slate-400',
  },
  paused: {
    label: getServiceStatusLabel('paused'),
    bg: 'bg-violet-500/15',
    text: 'text-violet-400',
  },
}

export default function ServicesList() {
  const navigate = useNavigate()
  const { user, isAdmin, isTechnician, canCreate } = useAuth()
  const { empresaId, carregando: carregandoEmpresa } = useEmpresa()
  const canCreateOS = canCreate('service_orders')
  const [orders, setOrders] = useState<ServiceOrder[]>([])
  const [technicians, setTechnicians] = useState<User[]>([])
  const [technicianNames, setTechnicianNames] = useState<Record<string, string>>({})
  const [search, setSearch] = useState('')
  /**
   * A LISTA ABRE EM "ABERTO" (dono, 15/12/2026).
   *
   * Antes vinha em "Todos os Estados", e a tela abria com a OS do mês passado
   * já finalizada no topo, empurrando para baixo o serviço de hoje — que é o
   * único que o técnico precisa ver ao abrir. Quem quiser o histórico troca o
   * filtro; o padrão é o trabalho que ainda está para fazer.
   */
  const [statusFilter, setStatusFilter] = useState('open')
  const [techFilter, setTechFilter] = useState('all')
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [online, setOnline] = useState(navigator.onLine)
  const [listaLocal, setListaLocal] = useState(false)
  const empresaDaLista = empresaId || (!online && isTechnician ? empresaAtivaIdSincrono() : '')

  useEffect(() => {
    const atualizar = () => setOnline(navigator.onLine)
    window.addEventListener('online', atualizar)
    window.addEventListener('offline', atualizar)
    return () => {
      window.removeEventListener('online', atualizar)
      window.removeEventListener('offline', atualizar)
    }
  }, [])

  useEffect(() => {
    if (!empresaDaLista || !user?.id) return
    const tecnico = user
    let active = true
    setOrders([])
    setTechnicians([])
    setTechnicianNames({})
    setTechFilter('all')
    setLoading(true)
    setLoadError(false)
    setListaLocal(false)

    if (isAdmin && online) {
      void usersService
        .getTechnicians()
        .then((team) => {
          if (active) setTechnicians(team)
        })
        .catch(() => {
          // A lista de OS permanece disponível se o filtro de técnicos falhar.
        })
    }

    async function load() {
      async function carregarDoAparelho() {
        const copias = await offlineDB.listarOrdens()
        if (!active) return
        setOrders(
          copias
            .filter(({ ordem }) => pertenceAoTecnico(ordem, tecnico, empresaDaLista))
            .map(({ ordem }) => ordem as unknown as ServiceOrder),
        )
        setListaLocal(true)
      }
      try {
        if (!online && isTechnician) {
          await carregarDoAparelho()
          return
        }
        const rows = await serviceOrdersService.getAll(empresaDaLista, { resolverTecnicos: false })
        if (!active) return
        setOrders(rows)
        if (rows.some((order) => order.technician_id && !order.expand?.technician_id?.name)) {
          void nomesDaEquipe().then((names) => {
            if (active) setTechnicianNames(names)
          })
        }
      } catch (erro) {
        if (online && isTechnician && ehFalhaDeRede(erro)) {
          try {
            await carregarDoAparelho()
            return
          } catch {
            // O armazenamento local também está indisponível.
          }
        }
        if (active) setLoadError(true)
      } finally {
        if (active) setLoading(false)
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [empresaDaLista, isAdmin, isTechnician, online, user])

  /**
   * ORDEM DE LEITURA DA LISTA (dono, 02/12/2026): "listar as OS por data de
   * execução, mostrando a do dia ou a próxima primeiro e a mais longe por
   * último".
   *
   * REGRA: o que está MAIS PERTO DE AGORA vem antes. Ordenar por data crescente
   * pura jogaria para o topo as OS de janeiro que o vendedor acabou de agendar,
   * escondendo o serviço de hoje embaixo — e é o de hoje que o técnico abre.
   *
   * COMO: as de HOJE primeiro; depois as FUTURAS, da mais próxima para a mais
   * distante; por último as PASSADAS, da mais recente para a mais antiga (a de
   * ontem interessa mais que a de agosto).
   *
   * Texto ISO ('YYYY-MM-DD') ordena igual a data: não precisa converter.
   */
  const hojeISO = new Date().toISOString().slice(0, 10)

  function chaveDeOrdem(o: { scheduled_date?: string }) {
    const d = String(o.scheduled_date || '')
    if (!d) return [3, '9999-99-99'] as const // sem data: vai para o fim
    if (d === hojeISO) return [0, d] as const // hoje primeiro
    if (d > hojeISO) return [1, d] as const // futuras: mais próxima antes
    // passadas: a mais recente antes. Truque: inverte a data em texto.
    const invertida = d
      .split('-')
      .map((p) => String(9999 - Number(p)).padStart(4, '0'))
      .join('-')
    return [2, invertida] as const
  }

  const filtered = orders
    .slice()
    .sort((a, b) => {
      const ka = chaveDeOrdem(a)
      const kb = chaveDeOrdem(b)
      if (ka[0] !== kb[0]) return ka[0] - kb[0]
      if (ka[1] < kb[1]) return -1
      if (ka[1] > kb[1]) return 1
      // Mesmo dia: hora manda. Sem hora, mantém a ordem do servidor.
      const ha = String(a.scheduled_time || '99:99')
      const hb = String(b.scheduled_time || '99:99')
      return ha < hb ? -1 : ha > hb ? 1 : 0
    })
    .filter((o) => {
      // ISOLAMENTO SÓ DO TÉCNICO.
      //
      // BUG (relatado pelo dono em 26/11/2026): "na aba de ordens de serviço não
      // aparece nenhuma OS, mas se eu criar uma OS na agenda ou no funil, eu
      // consigo acessar". A condição era `!isAdmin` — ou seja, filtrava TODO
      // mundo que não fosse admin, inclusive o vendedor. Como nenhuma OS é
      // atribuída ao vendedor, a lista vinha vazia, enquanto o acesso direto
      // pela agenda funcionava (a outra tela não aplica este filtro).
      //
      // Regra certa: o técnico vê as OS dele; o vendedor ACOMPANHA todas (ele
      // precisa saber se o serviço foi feito para fechar a venda).
      if (isTechnician && !isAdmin && user?.id && o.technician_id !== user.id) return false
      if (!listaLocal && statusFilter !== 'all' && o.status !== statusFilter) return false
      if (isAdmin && techFilter !== 'all' && o.technician_id !== techFilter) return false
      if (search.trim()) {
        const q = search.toLowerCase()
        const matchNumber = o.order_number?.toLowerCase().includes(q)
        const matchTitle = o.title?.toLowerCase().includes(q)
        const matchClient = o.expand?.client_id?.name?.toLowerCase().includes(q)
        const matchEquip =
          o.expand?.equipment_id?.name?.toLowerCase().includes(q) ||
          o.expand?.equipment_id?.code?.toLowerCase().includes(q) ||
          (Array.isArray(o.expand?.equipment_ids) &&
            o.expand.equipment_ids.some(
              (eq) => eq.name?.toLowerCase().includes(q) || eq.code?.toLowerCase().includes(q),
            ))
        if (!matchNumber && !matchTitle && !matchClient && !matchEquip) return false
      }
      return true
    })

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">Ordens de Serviço</h1>
        </div>

        {canCreateOS && (
          <Button
            onClick={() => navigate('/servicos/novo')}
            className="bg-[#81C64D] hover:bg-[#72b442] text-[#111827] font-semibold text-xs h-9"
          >
            <Plus className="w-4 h-4 mr-1.5" />
            Nova Ordem de Serviço
          </Button>
        )}
      </div>

      {/* Trabalho sem internet: o que está guardado e o que falta enviar */}
      <OfflinePanel empresaDaLista={empresaDaLista} />

      {/* Filter and Search Bar */}
      <div className="bg-[#121926] border border-slate-800 rounded-xl p-3 sm:p-4 flex flex-col md:flex-row items-center gap-3">
        <div className="relative flex-1 w-full">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <Input
            placeholder="Buscar por número (ex: OS-2025), título, cliente ou equipamento..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9 bg-slate-900 border-slate-700 text-xs text-slate-200 placeholder:text-slate-500 h-11"
          />
        </div>

        <div className="flex items-center gap-2 w-full md:w-auto">
          <select
            disabled={listaLocal}
            value={listaLocal ? 'all' : statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="bg-slate-900 border border-slate-700 text-xs rounded-lg px-3 py-2 text-slate-200 focus:outline-none focus:border-[#81C64D] h-11"
          >
            <option value="all">Todos os Estados</option>
            <option value="open">Aberto</option>
            <option value="in_progress">Executando</option>
            <option value="finished">Finalizado</option>
            <option value="delayed">Atrasado</option>
            <option value="canceled">Cancelado</option>
            <option value="paused">Pausado</option>
          </select>

          {isAdmin && (
            <select
              value={techFilter}
              onChange={(e) => setTechFilter(e.target.value)}
              className="bg-slate-900 border border-slate-700 text-xs rounded-lg px-3 py-2 text-slate-200 focus:outline-none focus:border-[#81C64D] h-11"
            >
              <option value="all">Todos os Técnicos</option>
              {technicians.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {/* Orders List Table / Cards */}
      <div className="space-y-3">
        {(empresaDaLista ? loading : carregandoEmpresa) ? (
          <div className="bg-[#121926] border border-slate-800 rounded-xl p-8 text-center text-slate-400 text-sm">
            Carregando ordens de serviço...
          </div>
        ) : !empresaDaLista || loadError ? (
          <div
            role="alert"
            className="bg-[#121926] border border-slate-800 rounded-xl p-8 text-center text-slate-300 text-sm"
          >
            {!empresaDaLista
              ? 'Não foi possível confirmar a empresa ativa.'
              : 'Não foi possível carregar as ordens de serviço.'}
          </div>
        ) : filtered.length === 0 ? (
          <div className="bg-[#121926] border border-slate-800 rounded-xl p-12 text-center space-y-3">
            <AlertCircle className="w-8 h-8 text-slate-500 mx-auto" />
            <div className="text-slate-300 font-medium text-sm">
              {listaLocal
                ? 'Nenhuma ordem de serviço baixada para esta empresa'
                : 'Nenhuma ordem de serviço encontrada'}
            </div>
            <p className="text-xs text-slate-500 max-w-sm mx-auto">
              Ajuste seus filtros de busca ou crie uma nova ordem de serviço para sua equipe de
              campo.
            </p>
          </div>
        ) : (
          filtered.map((order) => {
            const st = STATUS_MAP[order.status] || STATUS_MAP.open
            return (
              <div
                key={order.id}
                onClick={() => navigate(`/servicos/${order.id}`)}
                className="bg-[#121926] hover:bg-[#162030] border border-slate-800 hover:border-slate-700 rounded-xl p-4 transition-all cursor-pointer flex flex-col md:flex-row md:items-center justify-between gap-4 group shadow-sm"
              >
                {/* Left info */}
                <div className="space-y-2 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-bold text-xs text-[#81C64D]">
                      {order.order_number}
                    </span>
                    <span
                      className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${st.bg} ${st.text}`}
                    >
                      {st.label}
                    </span>
                    <span className="text-[10px] uppercase font-semibold text-slate-400 bg-slate-800 px-2 py-0.5 rounded">
                      {getServiceTypeLabel(order.service_type)}
                    </span>
                  </div>

                  <h3 className="text-sm font-semibold text-white group-hover:text-[#81C64D] transition-colors">
                    {order.title}
                  </h3>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-400">
                    <span className="flex items-center gap-1.5">
                      <span className="text-slate-500">🏢</span>
                      <strong className="text-slate-200">
                        {order.expand?.client_id?.name || 'Cliente'}
                      </strong>
                    </span>
                    {Array.isArray(order.expand?.equipment_ids) &&
                    order.expand.equipment_ids.length > 1 ? (
                      <span className="flex items-center gap-1.5">
                        <span className="text-slate-500">❄️</span>
                        <span className="text-[#81C64D] font-medium">
                          {order.expand.equipment_ids.length} equipamentos
                        </span>
                        <span className="text-slate-500 text-[11px]">
                          (
                          {order.expand.equipment_ids
                            .map((eq) => eq.code)
                            .filter(Boolean)
                            .join(', ')}
                          )
                        </span>
                      </span>
                    ) : order.expand?.equipment_id ? (
                      <span className="flex items-center gap-1.5">
                        <span className="text-slate-500">❄️</span>
                        <span>
                          {order.expand.equipment_id.name} ({order.expand.equipment_id.code})
                        </span>
                      </span>
                    ) : null}
                  </div>
                </div>

                {/* Right metadata and action button */}
                <div className="flex items-center justify-between md:justify-end gap-4 pt-2 md:pt-0 border-t md:border-t-0 border-slate-800">
                  <div className="text-left md:text-right space-y-1 text-xs">
                    <div className="flex items-center md:justify-end gap-1.5 text-slate-300 font-medium">
                      <Calendar className="w-3.5 h-3.5 text-slate-400" />
                      <span>
                        {order.scheduled_date?.split('-').reverse().join('/') || 'Sem data'}
                      </span>
                      {order.scheduled_time && (
                        <span className="text-slate-400">às {order.scheduled_time}</span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-400 flex items-center md:justify-end gap-1">
                      <UserCheck className="w-3 h-3 text-slate-500" />
                      <span>
                        {order.expand?.technician_id?.name ||
                          (order.technician_id
                            ? technicianNames[order.technician_id] || 'Técnico atribuído'
                            : 'Não atribuído')}
                      </span>
                    </div>
                  </div>

                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 text-slate-400 group-hover:text-white group-hover:bg-[#81C64D]/20 rounded-lg shrink-0"
                  >
                    <ArrowRight className="w-4 h-4" />
                  </Button>
                </div>
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}
