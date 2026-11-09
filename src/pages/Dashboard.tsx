import React, { useEffect, useState } from 'react'
import { serviceOrdersService } from '@/services/serviceOrders'
import { usersService } from '@/services/users'
import type { ServiceOrder, User } from '@/types/database'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { ChevronLeft, ChevronRight, Plus, Clock, Sparkles, Lock } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '@/contexts/AuthContext'
import { STATUS_CONFIG, minutesToLabel } from '@/lib/schedule'
import { DayHourGrid } from '@/components/DayHourGrid'
import { toast } from 'sonner'

export default function Dashboard() {
  const navigate = useNavigate()
  const { isAdmin } = useAuth()
  const [orders, setOrders] = useState<ServiceOrder[]>([])
  const [technicians, setTechnicians] = useState<User[]>([])
  const [loading, setLoading] = useState(true)
  const [currentWeekStart, setCurrentWeekStart] = useState<Date>(() => {
    const now = new Date()
    // Monday of current week
    const day = now.getDay()
    const diff = now.getDate() - day + (day === 0 ? -6 : 1)
    const monday = new Date(now.setDate(diff))
    monday.setHours(0, 0, 0, 0)
    return monday
  })

  const [filterStatus, setFilterStatus] = useState<string>('all')
  const [filterTech, setFilterTech] = useState<string>('all')
  const [view, setView] = useState<'week' | 'day'>('week')
  const [draggedOrderId, setDraggedOrderId] = useState<string | null>(null)
  const [selectedDayIso, setSelectedDayIso] = useState<string>(() => {
    const now = new Date()
    return now.toISOString().slice(0, 10)
  })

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

  // Compute 7 days of the currently viewed week (Monday through Sunday)
  const weekDays = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(currentWeekStart)
    d.setDate(currentWeekStart.getDate() + i)
    const isoString = d.toISOString().slice(0, 10)
    const dayName = d.toLocaleDateString('pt-BR', { weekday: 'short' })
    const isToday = new Date().toISOString().slice(0, 10) === isoString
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

  const nextDay = () => {
    const next = new Date(selectedDayIso + 'T12:00:00')
    next.setDate(next.getDate() + 1)
    setSelectedDayIso(next.toISOString().slice(0, 10))
  }

  const prevDay = () => {
    const prev = new Date(selectedDayIso + 'T12:00:00')
    prev.setDate(prev.getDate() - 1)
    setSelectedDayIso(prev.toISOString().slice(0, 10))
  }

  const resetToCurrentPeriod = () => {
    const now = new Date()
    const todayIso = now.toISOString().slice(0, 10)
    setSelectedDayIso(todayIso)
    resetToCurrentWeek()
  }

  const prevWeek = () => {
    const prev = new Date(currentWeekStart)
    prev.setDate(prev.getDate() - 7)
    setCurrentWeekStart(prev)
  }

  const resetToCurrentWeek = () => {
    const now = new Date()
    const day = now.getDay()
    const diff = now.getDate() - day + (day === 0 ? -6 : 1)
    const monday = new Date(now.setDate(diff))
    monday.setHours(0, 0, 0, 0)
    setCurrentWeekStart(monday)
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
    setSelectedDayIso(iso)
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

  // Filtered orders
  const filteredOrders = orders.filter((o) => {
    if (filterStatus !== 'all' && o.status !== filterStatus) return false
    if (filterTech !== 'all' && o.technician_id !== filterTech) return false
    return true
  })

  // KPI Metrics
  const totalCount = orders.length
  const inProgressCount = orders.filter((o) => o.status === 'in_progress').length
  const openCount = orders.filter((o) => o.status === 'open').length
  const finishedCount = orders.filter((o) => o.status === 'finished').length
  const delayedCount = orders.filter((o) => o.status === 'delayed').length

  return (
    <div className="space-y-6">
      {/* Top Banner & Action */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white flex items-center gap-2">
            <span>Dashboard</span>
            <span className="text-xs px-2.5 py-0.5 rounded-full bg-[#81C64D]/20 text-[#81C64D] border border-[#81C64D]/30 font-semibold">
              Ao Vivo
            </span>
          </h1>
        </div>

        <div className="flex items-center gap-2">
          <Button
            onClick={() => navigate('/servicos/novo')}
            className="bg-[#81C64D] hover:bg-[#71b142] text-[#121926] font-semibold text-xs h-9 shadow-md shadow-[#81C64D]/20"
          >
            <Plus className="w-4 h-4 mr-1.5" />
            Nova Ordem de Serviço
          </Button>
        </div>
      </div>

      {/* KPI Counters */}
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3">
        <div className="bg-[#121926] border border-slate-800 rounded-xl p-3">
          <div className="text-[11px] text-slate-400 font-medium">Total de Ordens</div>
          <div className="text-xl font-bold text-white mt-1">{totalCount}</div>
        </div>
        <div className="bg-[#121926] border border-sky-500/20 rounded-xl p-3">
          <div className="text-[11px] text-sky-400 font-medium">Abertas</div>
          <div className="text-xl font-bold text-sky-300 mt-1">{openCount}</div>
        </div>
        <div className="bg-[#121926] border border-amber-500/20 rounded-xl p-3">
          <div className="text-[11px] text-amber-400 font-medium">Em Execução</div>
          <div className="text-xl font-bold text-amber-300 mt-1">{inProgressCount}</div>
        </div>
        <div className="bg-[#121926] border border-emerald-500/20 rounded-xl p-3">
          <div className="text-[11px] text-emerald-400 font-medium">Finalizadas</div>
          <div className="text-xl font-bold text-emerald-300 mt-1">{finishedCount}</div>
        </div>
        <div className="bg-[#121926] border border-rose-500/20 rounded-xl p-3 col-span-2 sm:col-span-1">
          <div className="text-[11px] text-rose-400 font-medium">Atrasadas</div>
          <div className="text-xl font-bold text-rose-300 mt-1">{delayedCount}</div>
        </div>
      </div>

      {/* Calendar Navigation & Filters */}
      <div className="bg-[#121926] border border-slate-800 rounded-2xl p-4 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          {/* Week Selector */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center bg-slate-900 border border-slate-800 rounded-lg p-0.5">
              <Button
                variant="ghost"
                size="icon"
                onClick={view === 'week' ? prevWeek : prevDay}
                className="h-8 w-8 text-slate-300 hover:text-white"
              >
                <ChevronLeft className="w-4 h-4" />
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={resetToCurrentPeriod}
                className="h-8 px-2.5 text-xs text-slate-300 hover:text-white"
              >
                {view === 'week' ? 'Semana Atual' : 'Hoje'}
              </Button>
              <Button
                variant="ghost"
                size="icon"
                onClick={view === 'week' ? nextWeek : nextDay}
                className="h-8 w-8 text-slate-300 hover:text-white"
              >
                <ChevronRight className="w-4 h-4" />
              </Button>
            </div>

            <span className="text-xs font-semibold text-slate-300">
              {view === 'week'
                ? `${weekDays[0].dayNumber} ${weekDays[0].monthName} — ${weekDays[6].dayNumber} ${weekDays[6].monthName} ${weekDays[6].date.getFullYear()}`
                : `${selectedDayLabel.dayName}, ${selectedDayLabel.dayNumber} de ${selectedDayLabel.monthName}`}
            </span>

            {/* Semana / Dia toggle */}
            <div className="flex items-center bg-slate-900 border border-slate-800 rounded-lg p-0.5 ml-1">
              <button
                onClick={() => setView('week')}
                className={`px-3 py-1 text-xs rounded-md font-semibold transition-colors ${
                  view === 'week'
                    ? 'bg-[#81C64D] text-[#121926]'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Semana
              </button>
              <button
                onClick={() => {
                  setSelectedDayIso(currentWeekStart.toISOString().slice(0, 10))
                  setView('day')
                }}
                className={`px-3 py-1 text-xs rounded-md font-semibold transition-colors ${
                  view === 'day' ? 'bg-[#81C64D] text-[#121926]' : 'text-slate-300 hover:text-white'
                }`}
              >
                Dia
              </button>
            </div>
          </div>

          {/* Status & Tech Filters */}
          <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
            {/* Status pills */}
            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              className="flex-1 min-w-[130px] bg-slate-900 border border-slate-700 text-xs rounded-lg px-2.5 py-2 text-slate-200 focus:outline-none focus:border-[#81C64D] h-9"
            >
              <option value="all">Todos os Estados</option>
              <option value="open">Aberto</option>
              <option value="in_progress">Executando</option>
              <option value="paused">Pausado</option>
              <option value="finished">Finalizado</option>
              <option value="delayed">Atrasado</option>
              <option value="canceled">Cancelado</option>
            </select>

            {/* Tech filter */}
            <select
              value={filterTech}
              onChange={(e) => setFilterTech(e.target.value)}
              className="flex-1 min-w-[130px] bg-slate-900 border border-slate-700 text-xs rounded-lg px-2.5 py-2 text-slate-200 focus:outline-none focus:border-[#81C64D] h-9"
            >
              <option value="all">Todos os Técnicos</option>
              {technicians.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Drag Hint — dica de arrastar só faz sentido em desktop (mouse); no mobile, toque */}
        <div className="flex sm:hidden items-center gap-2 text-[11px] text-slate-400 bg-slate-900/60 rounded-lg px-3 py-1.5 border border-slate-800">
          <Sparkles className="w-3.5 h-3.5 shrink-0 text-[#81C64D]" />
          <span>
            <strong>Dica:</strong> deslize a semana para o lado e toque em um dia para ver a grade
            de horas.
            {isAdmin ? ' No desktop, arraste uma ordem para reagendar.' : ''}
          </span>
        </div>
        <div className="hidden sm:flex items-center gap-2 text-[11px] text-slate-400 bg-slate-900/60 rounded-lg px-3 py-1.5 border border-slate-800">
          <Sparkles className="w-3.5 h-3.5 text-[#81C64D]" />
          <span>
            {isAdmin ? (
              <>
                <strong>Dica:</strong> Arraste e solte qualquer ordem para outro dia ou horário para
                reagendar automaticamente. Clique em um dia para ver a grade de horas do dia.
              </>
            ) : (
              <>
                <strong>Modo leitura:</strong> apenas administradores podem alterar o agendamento
                (arrastar ou trocar data/hora) das ordens de serviço.
              </>
            )}
          </span>
        </div>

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
      </div>
    </div>
  )
}
