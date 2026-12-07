import React, { useEffect, useState } from 'react'
import { serviceOrdersService } from '@/services/serviceOrders'
import { usersService } from '@/services/users'
import { producaoService, type OrdemProducao } from '@/services/producao'
import type { ServiceOrder, ServiceOrderStatus, User } from '@/types/database'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  ChevronLeft,
  ChevronRight,
  Plus,
  Clock,
  Sparkles,
  RefreshCw,
  SlidersHorizontal,
} from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '@/contexts/AuthContext'
import { STATUS_CONFIG, STATUS_LEGEND_ORDER, minutesToLabel } from '@/lib/schedule'
import { feriadosDoAno } from '@/lib/feriados'
import { DayHourGrid } from '@/components/DayHourGrid'
import { MonthGrid } from '@/components/MonthGrid'
import { MiniMonthCalendar, toIsoDate } from '@/components/MiniMonthCalendar'
import { PendingActivities } from '@/components/PendingActivities'
import { toast } from 'sonner'

export default function Dashboard() {
  const navigate = useNavigate()
  const { user, isAdmin, canCreate } = useAuth()
  const canCreateOS = canCreate('service_orders')
  const [orders, setOrders] = useState<ServiceOrder[]>([])
  const [technicians, setTechnicians] = useState<User[]>([])
  const [loading, setLoading] = useState(true)
  const [currentWeekStart, setCurrentWeekStart] = useState<Date>(() => mondayOf(new Date()))
  const [filtersOpen, setFiltersOpen] = useState(false)

  const [filterStatus, setFilterStatus] = useState<string>('all')
  const [filterTech, setFilterTech] = useState<string>('all')
  /**
   * Visão inicial do calendário.
   *
   * NO CELULAR começa em DIA; no computador, em SEMANA.
   *
   * Por quê: a auditoria de UI de 26/11/2026 mediu a visão de semana em 390 px
   * e cada dia ficou com ~50 px de largura. Os cartões viravam "Manutençã
   * preventi..." e "10:30A...". A grade ainda servia de MAPA (dá para ver onde
   * tem serviço), mas não de leitura — e o dono abre o painel no celular.
   *
   * A visão Dia já existia e resolve: uma coluna, texto legível. Semana
   * continua disponível, e é o padrão onde há espaço para ela.
   */
  const [view, setView] = useState<'month' | 'week' | 'day'>(() => {
    if (typeof window !== 'undefined' && window.matchMedia('(max-width: 1024px)').matches) {
      return 'day'
    }
    return 'week'
  })
  const [currentMonthDate, setCurrentMonthDate] = useState<Date>(() => new Date())

  /** ORDENS DE PRODUÇÃO (07/12/2026) — só administrador. Falha silenciosa: se
   *  o Bling estiver sem token, o calendário de OS continua funcionando. */
  const [ops, setOps] = useState<OrdemProducao[]>([])

  // Feriados apenas do mês que está sendo exibido (legenda do rodapé).
  const feriadosDoMes = feriadosDoAno(currentMonthDate.getFullYear()).filter(
    (f) => Number(f.data.slice(5, 7)) === currentMonthDate.getMonth() + 1,
  )
  const [draggedOrderId, setDraggedOrderId] = useState<string | null>(null)
  const [selectedDayIso, setSelectedDayIso] = useState<string>(() => toIsoDate(new Date()))

  const todayIso = toIsoDate(new Date())

  const loadData = async () => {
    try {
      setLoading(true)
      const [allOrders, allTechs] = await Promise.all([
        serviceOrdersService.getAll(),
        usersService.getTechnicians(),
      ])
      setOrders(allOrders)
      setTechnicians(allTechs)
    } catch (err) {
      console.error(err)
      toast.error('Erro ao carregar dados do painel.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadData()
  }, [])

  /** OP do Bling no calendário (07/12/2026) — SÓ ADMINISTRADOR. Falha
   *  silenciosa de propósito: o calendário de OS é o essencial desta tela; a
   *  fábrica é um extra, e Bling sem token não pode apagar o painel. */
  useEffect(() => {
    if (!isAdmin) {
      setOps([])
      return
    }
    let ativo = true
    const ini = new Date(currentMonthDate.getFullYear(), currentMonthDate.getMonth(), 1)
    ini.setDate(ini.getDate() - 7)
    const fim = new Date(currentMonthDate.getFullYear(), currentMonthDate.getMonth() + 1, 0)
    fim.setDate(fim.getDate() + 7)
    const iso = (d: Date) =>
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

    producaoService
      .ops(iso(ini), iso(fim))
      .then((r) => {
        if (ativo) setOps(r.ops || [])
      })
      .catch(() => {
        if (ativo) setOps([])
      })

    return () => {
      ativo = false
    }
  }, [currentMonthDate, isAdmin])

  /** Seleciona um dia (mini-calendário ou grade) e leva a semana exibida até ele */
  const selectDay = (iso: string) => {
    setSelectedDayIso(iso)
    const d = new Date(iso + 'T12:00:00')
    setCurrentWeekStart(mondayOf(d))
    setCurrentMonthDate(new Date(d.getFullYear(), d.getMonth(), 1))
  }

  // Compute 7 days of the currently viewed week (Monday through Sunday)
  const weekDays = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(currentWeekStart)
    d.setDate(currentWeekStart.getDate() + i)
    const isoString = toIsoDate(d)
    const dayName = d.toLocaleDateString('pt-BR', { weekday: 'short' })
    const isToday = todayIso === isoString
    return {
      date: d,
      iso: isoString,
      dayName: dayName.charAt(0).toUpperCase() + dayName.slice(1),
      dayNumber: d.getDate(),
      monthName: d.toLocaleDateString('pt-BR', { month: 'short' }),
      isToday,
    }
  })

  const nextWeek = () => {
    const next = new Date(currentWeekStart)
    next.setDate(next.getDate() + 7)
    setCurrentWeekStart(next)
  }

  const prevWeek = () => {
    const prev = new Date(currentWeekStart)
    prev.setDate(prev.getDate() - 7)
    setCurrentWeekStart(prev)
  }

  const nextDay = () => {
    const next = new Date(selectedDayIso + 'T12:00:00')
    next.setDate(next.getDate() + 1)
    selectDay(toIsoDate(next))
  }

  const prevDay = () => {
    const prev = new Date(selectedDayIso + 'T12:00:00')
    prev.setDate(prev.getDate() - 1)
    selectDay(toIsoDate(prev))
  }

  const nextMonth = () => {
    setCurrentMonthDate((prev) => new Date(prev.getFullYear(), prev.getMonth() + 1, 1))
  }

  const prevMonth = () => {
    setCurrentMonthDate((prev) => new Date(prev.getFullYear(), prev.getMonth() - 1, 1))
  }

  const resetToCurrentPeriod = () => {
    selectDay(todayIso)
    setCurrentMonthDate(new Date())
  }

  // Drag and Drop handlers to reschedule service (ADMIN ONLY)
  const handleDragStart = (e: React.DragEvent, orderId: string) => {
    if (!isAdmin) return
    e.dataTransfer.setData('text/plain', orderId)
    e.dataTransfer.effectAllowed = 'move'
    setDraggedOrderId(orderId)
  }

  const handleDragOver = (e: React.DragEvent) => {
    if (!isAdmin) return
    e.preventDefault()
  }

  const handleDrop = async (
    e: React.DragEvent,
    targetDateIso: string,
    targetTime?: string | null,
  ) => {
    e.preventDefault()
    const orderId = e.dataTransfer.getData('text/plain') || draggedOrderId
    if (!orderId) return

    const orderToMove = orders.find((o) => o.id === orderId)
    const newDate = targetDateIso
    const newTime = targetTime ?? orderToMove?.scheduled_time ?? null

    if (
      !isAdmin ||
      !orderToMove ||
      (orderToMove.scheduled_date === newDate && orderToMove.scheduled_time === newTime)
    ) {
      setDraggedOrderId(null)
      return
    }

    try {
      // Optimistic update
      setOrders((prev) =>
        prev.map((o) =>
          o.id === orderId ? { ...o, scheduled_date: newDate, scheduled_time: newTime } : o,
        ),
      )
      const dateLabel = newDate.split('-').reverse().join('/')
      const timeLabel = newTime ? ` às ${newTime}` : ''
      toast.success(`Ordem reagendada para ${dateLabel}${timeLabel}`)
      await serviceOrdersService.updateDate(orderId, newDate, newTime)
    } catch (err) {
      toast.error('Não foi possível reagendar a ordem.')
      loadData()
    } finally {
      setDraggedOrderId(null)
    }
  }

  /** Slot de 1h clicável no modo dia — abre o formulário de nova OS pré-preenchido (somente admin) */
  const handleOpenNewOrderAt = (dateIso: string, hourMin: number) => {
    if (!isAdmin) return
    navigate('/servicos/novo', {
      state: { prefillDate: dateIso, prefillTime: minutesToLabel(hourMin) },
    })
  }

  /** Clicar em um dia na visão semanal abre a visão de dia (grade de horas) */
  const handleDayClick = (iso: string) => {
    selectDay(iso)
    setView('day')
  }

  /** Rótulo do dia selecionado para a vista Dia */
  const selectedDayLabel = (() => {
    const d = new Date(selectedDayIso + 'T12:00:00')
    return {
      dayName: d.toLocaleDateString('pt-BR', { weekday: 'long' }),
      dayNumber: d.getDate(),
      monthName: d.toLocaleDateString('pt-BR', { month: 'long' }),
    }
  })()

  // Ordens visíveis conforme papel (técnico só enxerga as suas; admin enxerga todas)
  const visibleOrders = orders.filter((o) => {
    if (!isAdmin && user?.id && o.technician_id !== user.id) return false
    return true
  })

  // Filtered orders para a grade semanal / diária
  const filteredOrders = visibleOrders.filter((o) => {
    if (filterStatus !== 'all' && o.status !== filterStatus) return false
    if (isAdmin && filterTech !== 'all' && o.technician_id !== filterTech) return false
    return true
  })

  // Datas com atividade para o mini-calendário (respeitando visibilidade do técnico)
  const activityDates = new Set(
    visibleOrders.map((o) => o.scheduled_date).filter((d): d is string => Boolean(d)),
  )

  const hasActiveFilters = filterStatus !== 'all' || filterTech !== 'all'
  const clearFilters = () => {
    setFilterStatus('all')
    setFilterTech('all')
  }

  return (
    <div className="space-y-5">
      {/* Cabeçalho estilo Field: título + Atualizar / Filtrar / Nova OS */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <h1 className="text-2xl font-bold tracking-tight text-white">Calendário de atividades</h1>
          <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#81C64D]/15 text-[#81C64D] border border-[#81C64D]/30 font-semibold flex items-center gap-1">
            <span className="w-1.5 h-1.5 rounded-full bg-[#81C64D] animate-pulse" />
            Ao Vivo
          </span>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            onClick={loadData}
            disabled={loading}
            className="border-slate-700 bg-[#121926] text-slate-200 hover:bg-slate-800 hover:text-white text-xs h-9"
          >
            <RefreshCw className={`w-4 h-4 mr-1.5 ${loading ? 'animate-spin' : ''}`} />
            Atualizar
          </Button>

          {/* Filtros por estado e técnico (dropdown) */}
          <div className="relative">
            <Button
              variant="outline"
              onClick={() => setFiltersOpen((v) => !v)}
              className={`border-slate-700 bg-[#121926] text-slate-200 hover:bg-slate-800 hover:text-white text-xs h-9 ${
                hasActiveFilters ? 'border-[#81C64D]/60 text-[#81C64D]' : ''
              }`}
            >
              <SlidersHorizontal className="w-4 h-4 mr-1.5" />
              Filtrar
              {hasActiveFilters && <span className="ml-1 w-1.5 h-1.5 rounded-full bg-[#81C64D]" />}
            </Button>

            {filtersOpen && (
              <>
                {/* Camada de fechamento ao clicar fora */}
                <div className="fixed inset-0 z-30" onClick={() => setFiltersOpen(false)} />
                <div className="absolute right-0 top-11 z-40 w-64 bg-[#121926] border border-slate-800 rounded-xl shadow-2xl p-3 space-y-3">
                  <div className="space-y-1.5">
                    <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wide">
                      Situação
                    </span>
                    <select
                      value={filterStatus}
                      onChange={(e) => setFilterStatus(e.target.value)}
                      className="w-full bg-slate-900 border border-slate-700 text-xs rounded-lg px-2.5 py-2 text-slate-200 focus:outline-none focus:border-[#81C64D] h-9"
                    >
                      <option value="all">Todos os Estados</option>
                      <option value="open">Aberto</option>
                      <option value="in_progress">Executando</option>
                      <option value="paused">Pausado</option>
                      <option value="finished">Finalizado</option>
                      <option value="delayed">Atrasado</option>
                      <option value="canceled">Cancelado</option>
                    </select>
                  </div>
                  {isAdmin && (
                    <div className="space-y-1.5">
                      <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wide">
                        Técnico
                      </span>
                      <select
                        value={filterTech}
                        onChange={(e) => setFilterTech(e.target.value)}
                        className="w-full bg-slate-900 border border-slate-700 text-xs rounded-lg px-2.5 py-2 text-slate-200 focus:outline-none focus:border-[#81C64D] h-9"
                      >
                        <option value="all">Todos os Técnicos</option>
                        {technicians.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                  {hasActiveFilters && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={clearFilters}
                      className="w-full text-[11px] text-slate-300 hover:text-white h-8"
                    >
                      Limpar filtros
                    </Button>
                  )}
                </div>
              </>
            )}
          </div>

          {canCreateOS && (
            <Button
              onClick={() => navigate('/servicos/novo')}
              className="bg-[#81C64D] hover:bg-[#71b142] text-[#121926] font-semibold text-xs h-9 shadow-md shadow-[#81C64D]/20"
            >
              <Plus className="w-4 h-4 mr-1.5" />
              Nova OS
            </Button>
          )}
        </div>
      </div>

      {/* Corpo: coluna lateral (mini-calendário + pendentes) e calendário principal */}
      <div className="grid grid-cols-1 lg:grid-cols-[240px_1fr] gap-5 items-start">
        {/* Lateral estilo Field */}
        <div className="space-y-5 order-2 lg:order-1">
          <MiniMonthCalendar
            todayIso={todayIso}
            selectedDayIso={selectedDayIso}
            activityDates={activityDates}
            onSelectDay={selectDay}
          />
          <PendingActivities
            orders={visibleOrders}
            onSelectOrder={(id) => navigate(`/servicos/${id}`)}
          />
        </div>

        {/* Calendário principal */}
        <div className="bg-[#121926] border border-slate-800 rounded-2xl p-4 space-y-4 order-1 lg:order-2">
          {/* Navegação de período + alternância Semana/Dia */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center bg-slate-900 border border-slate-800 rounded-lg p-0.5">
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={view === 'month' ? prevMonth : view === 'week' ? prevWeek : prevDay}
                  className="h-9 w-9 min-h-[36px] text-slate-300 hover:text-white"
                >
                  <ChevronLeft className="w-4 h-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={resetToCurrentPeriod}
                  className="h-9 min-h-[36px] px-3 text-xs text-slate-300 hover:text-white"
                >
                  {view === 'month' ? 'Mês Atual' : view === 'week' ? 'Semana Atual' : 'Hoje'}
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={view === 'month' ? nextMonth : view === 'week' ? nextWeek : nextDay}
                  className="h-9 w-9 min-h-[36px] text-slate-300 hover:text-white"
                >
                  <ChevronRight className="w-4 h-4" />
                </Button>
              </div>

              <span className="text-xs font-semibold text-slate-300 capitalize">
                {view === 'month'
                  ? currentMonthDate.toLocaleDateString('pt-BR', {
                      month: 'long',
                      year: 'numeric',
                    })
                  : view === 'week'
                    ? `${weekDays[0].dayNumber} ${weekDays[0].monthName} — ${weekDays[6].dayNumber} ${weekDays[6].monthName} ${weekDays[6].date.getFullYear()}`
                    : `${selectedDayLabel.dayName}, ${selectedDayLabel.dayNumber} de ${selectedDayLabel.monthName}`}
              </span>

              {/* Mês / Semana / Dia toggle */}
              <div className="flex items-center bg-slate-900 border border-slate-800 rounded-lg p-0.5 ml-1">
                <button
                  onClick={() => setView('month')}
                  className={`px-3 py-2 min-h-[36px] text-xs rounded-md font-semibold transition-colors ${
                    view === 'month'
                      ? 'bg-[#81C64D] text-[#121926]'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  Mês
                </button>
                <button
                  onClick={() => setView('week')}
                  className={`px-3 py-2 min-h-[36px] text-xs rounded-md font-semibold transition-colors ${
                    view === 'week'
                      ? 'bg-[#81C64D] text-[#121926]'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  Semana
                </button>
                <button
                  onClick={() => setView('day')}
                  className={`px-3 py-2 min-h-[36px] text-xs rounded-md font-semibold transition-colors ${
                    view === 'day'
                      ? 'bg-[#81C64D] text-[#121926]'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  Dia
                </button>
              </div>
            </div>

            {/* Indicador de filtro ativo */}
            {hasActiveFilters && (
              <button
                onClick={clearFilters}
                className="text-[11px] text-[#81C64D] hover:underline font-semibold"
              >
                Filtros ativos — limpar
              </button>
            )}
          </div>

          {/* Dicas contextuais conforme a visão ativa */}
          {view === 'month' && (
            <div className="flex items-center gap-2 text-[11px] text-slate-400 bg-slate-900/60 rounded-lg px-3 py-1.5 border border-slate-800">
              <Sparkles className="w-3.5 h-3.5 text-[#81C64D] shrink-0" />
              <span>
                <strong>Visão Mês:</strong> clique em qualquer dia para selecioná-lo ou clique
                diretamente no chip de uma OS para abrir sua ficha.
                {isAdmin
                  ? ' No desktop, você pode arrastar qualquer OS para outro dia para reagendar.'
                  : ''}
              </span>
            </div>
          )}

          {view !== 'month' && (
            <>
              {/* Drag Hint — dica de arrastar só faz sentido em desktop (mouse); no mobile, toque */}
              <div className="flex sm:hidden items-center gap-2 text-[11px] text-slate-400 bg-slate-900/60 rounded-lg px-3 py-1.5 border border-slate-800">
                <Sparkles className="w-3.5 h-3.5 shrink-0 text-[#81C64D]" />
                <span>
                  <strong>Dica:</strong> deslize a semana para o lado e toque em um dia para ver a
                  grade de horas.
                  {isAdmin ? ' No desktop, arraste uma ordem para reagendar.' : ''}
                </span>
              </div>
              <div className="hidden sm:flex items-center gap-2 text-[11px] text-slate-400 bg-slate-900/60 rounded-lg px-3 py-1.5 border border-slate-800">
                <Sparkles className="w-3.5 h-3.5 text-[#81C64D]" />
                <span>
                  {isAdmin ? (
                    <>
                      <strong>Dica:</strong> Arraste e solte qualquer ordem para outro dia ou
                      horário para reagendar automaticamente. Clique em um dia para ver a grade de
                      horas do dia.
                    </>
                  ) : (
                    <>
                      <strong>Modo leitura:</strong> apenas administradores podem alterar o
                      agendamento (arrastar ou trocar data/hora) das ordens de serviço.
                    </>
                  )}
                </span>
              </div>
            </>
          )}

          {/* Content: monthly grid */}
          {view === 'month' && (
            <MonthGrid
              currentMonthDate={currentMonthDate}
              orders={filteredOrders}
              ops={isAdmin ? ops : []}
              todayIso={todayIso}
              selectedDayIso={selectedDayIso}
              isAdmin={isAdmin}
              onDragStart={handleDragStart}
              onDragOver={handleDragOver}
              onDrop={handleDrop}
              onSelectDay={(iso) => {
                selectDay(iso)
                setView('day')
              }}
              onSelectOrder={(id) => navigate(`/servicos/${id}`)}
            />
          )}

          {/* Content: weekly grid or daily hour grid.
              Mobile: rolagem horizontal com snap por dia + botões de navegação de dia,
              para não depender de drag (que é exclusivo do admin/desktop). */}
          {view === 'week' && (
            <div className="flex md:grid md:grid-cols-7 gap-3 overflow-x-auto md:overflow-visible pb-2 md:pb-0 -mx-1 px-1 md:mx-0 md:px-0 snap-x snap-mandatory scroll-smooth">
              {weekDays.map((day) => {
                const dayOrders = filteredOrders.filter((o) => o.scheduled_date === day.iso)

                return (
                  <div
                    key={day.iso}
                    onDragOver={handleDragOver}
                    onDrop={(e) => handleDrop(e, day.iso)}
                    className={`min-h-[280px] md:min-h-[380px] w-[85vw] sm:w-[230px] md:w-auto max-w-[300px] shrink-0 md:shrink snap-start flex flex-col rounded-xl border p-2.5 transition-colors ${
                      day.isToday
                        ? 'bg-[#1b263b]/70 border-[#81C64D]/50 shadow-sm shadow-[#81C64D]/10'
                        : 'bg-[#0f1624] border-slate-800/80 hover:border-slate-700'
                    }`}
                  >
                    {/* Day Header — click opens the day view (hour grid) */}
                    <button
                      type="button"
                      onClick={() => handleDayClick(day.iso)}
                      className="flex items-center justify-between pb-2 mb-2 border-b border-slate-800 w-full text-left hover:opacity-80 transition-opacity"
                    >
                      <div className="flex items-baseline gap-1.5">
                        <span className="font-extrabold text-base text-white">{day.dayNumber}</span>
                        <span className="text-xs font-medium text-slate-400">{day.dayName}</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {day.isToday && (
                          <Badge className="bg-[#81C64D] text-[#121926] text-[9px] px-1.5 py-0 font-bold hover:bg-[#81C64D]">
                            Hoje
                          </Badge>
                        )}
                        {dayOrders.length > 0 && (
                          <span className="text-[10px] text-slate-400 font-semibold bg-slate-800 rounded-full px-1.5 py-0.2">
                            {dayOrders.length}
                          </span>
                        )}
                      </div>
                    </button>
                    {/* Day Orders Container */}
                    <div className="flex-1 space-y-2 overflow-y-auto">
                      {dayOrders.length === 0 ? (
                        <div className="h-full flex items-center justify-center p-3 text-center border-2 border-dashed border-slate-800/60 rounded-lg text-slate-500 text-[10px]">
                          Sem ordens
                        </div>
                      ) : (
                        dayOrders.map((order) => {
                          const cfg = STATUS_CONFIG[order.status] || STATUS_CONFIG.open
                          return (
                            <div
                              key={order.id}
                              draggable={isAdmin}
                              onDragStart={(e) => handleDragStart(e, order.id)}
                              onClick={() => navigate(`/servicos/${order.id}`)}
                              className={`p-2.5 rounded-lg border ${cfg.border} ${cfg.bg} hover:brightness-110 transition-all text-left space-y-1.5 shadow-sm group ${
                                isAdmin ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-1">
                                <span className="text-[10px] font-bold text-white font-mono truncate">
                                  {order.order_number}
                                </span>
                                <span className={`text-[9px] font-semibold ${cfg.color}`}>
                                  {cfg.label}
                                </span>
                              </div>

                              <div className="text-xs font-semibold text-slate-100 line-clamp-2 leading-tight">
                                {order.title}
                              </div>

                              <div className="text-[10px] text-slate-300 truncate flex items-center gap-1">
                                <span className="text-slate-400">👤</span>
                                <span>{order.expand?.client_id?.name || 'Cliente'}</span>
                              </div>

                              <div className="pt-1.5 border-t border-white/10 flex items-center justify-between text-[11px] text-slate-400">
                                <span className="flex items-center gap-1">
                                  <Clock className="w-3 h-3 text-slate-400" />
                                  {order.scheduled_time || 'Horário livre'}
                                </span>
                                <span className="truncate max-w-[80px] font-medium text-slate-300">
                                  {order.expand?.technician_id?.name?.split(' ')[0] || 'Sem téc.'}
                                </span>
                              </div>
                            </div>
                          )
                        })
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          )}

          {/* Content: daily hour grid (Field-style day agenda) */}
          {view === 'day' && (
            <DayHourGrid
              orders={filteredOrders}
              isAdmin={isAdmin}
              selectedDayIso={selectedDayIso}
              onNavigate={(path) => navigate(path)}
              onDragStart={handleDragStart}
              onDragOver={handleDragOver}
              onDrop={handleDrop}
              onNewOrderAt={handleOpenNewOrderAt}
            />
          )}

          {/* Legenda de situações (rodapé, estilo Field) */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 pt-3 border-t border-slate-800">
            <span className="text-[11px] font-bold text-white">Situações das atividades:</span>
            {STATUS_LEGEND_ORDER.map((status: ServiceOrderStatus) => {
              const cfg = STATUS_CONFIG[status]
              return (
                <span key={status} className="flex items-center gap-1.5">
                  <span className={`w-2 h-2 rounded-full ${cfg.dot}`} />
                  <span className="text-[11px] text-slate-300">{cfg.label}</span>
                </span>
              )
            })}

            {/* Feriados: só aparecem quando o mês exibido tem algum, para não
                poluir a legenda em meses sem feriado. */}
            {feriadosDoMes.length > 0 && (
              <>
                <span className="w-px h-4 bg-slate-700 mx-1" />
                <span className="flex items-center gap-1.5">
                  <span
                    className="w-3 h-3 rounded-sm border border-slate-500"
                    style={{
                      backgroundImage:
                        'repeating-linear-gradient(45deg, rgba(148,163,184,0.45) 0 2px, transparent 2px 4px)',
                      backgroundColor: '#0f1624',
                    }}
                  />
                  <span className="text-[11px] text-slate-300">Feriado nacional</span>
                </span>
                {feriadosDoMes.some((f) => f.tipo === 'facultativo') && (
                  <span className="flex items-center gap-1.5">
                    <span
                      className="w-3 h-3 rounded-sm border border-dashed border-slate-500"
                      style={{
                        backgroundImage:
                          'repeating-linear-gradient(45deg, rgba(148,163,184,0.22) 0 2px, transparent 2px 4px)',
                        backgroundColor: '#0f1624',
                      }}
                    />
                    <span className="text-[11px] text-slate-300">Ponto facultativo</span>
                  </span>
                )}
              </>
            )}
          </div>

          {/* Lista dos feriados do mês: nome por extenso, já que no quadradinho
              do dia o nome aparece abreviado. */}
          {feriadosDoMes.length > 0 && (
            <div className="mt-2 text-[11px] text-slate-400 flex flex-wrap gap-x-4 gap-y-1">
              <span className="font-semibold text-slate-300">Feriados do mês:</span>
              {feriadosDoMes.map((f) => (
                <span
                  key={f.data}
                  className={f.tipo === 'nacional' ? 'text-slate-200' : 'text-slate-400'}
                >
                  {f.data.slice(8, 10)}/{f.data.slice(5, 7)} — {f.nome}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

/** Segunda-feira da semana que contém a data informada (00:00) */
function mondayOf(d: Date): Date {
  const day = d.getDay()
  const diff = d.getDate() - day + (day === 0 ? -6 : 1)
  const monday = new Date(d)
  monday.setDate(diff)
  monday.setHours(0, 0, 0, 0)
  return monday
}
