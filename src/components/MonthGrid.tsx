import React from 'react'
import type { ServiceOrder, ServiceOrderStatus } from '@/types/database'
import { STATUS_CONFIG } from '@/lib/schedule'
import { mapaDeFeriados, nomeCurto } from '@/lib/feriados'
import { Clock, PartyPopper } from 'lucide-react'

interface MonthGridProps {
  currentMonthDate: Date
  orders: ServiceOrder[]
  todayIso: string
  selectedDayIso: string
  onSelectDay: (iso: string) => void
  onSelectOrder: (orderId: string) => void
  isAdmin?: boolean
  onDragStart?: (e: React.DragEvent, orderId: string) => void
  onDragOver?: (e: React.DragEvent) => void
  onDrop?: (e: React.DragEvent, targetDateIso: string) => void
}

/** Formata Date como YYYY-MM-DD */
function toIso(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function MonthGrid({
  currentMonthDate,
  orders,
  todayIso,
  selectedDayIso,
  onSelectDay,
  onSelectOrder,
  isAdmin = false,
  onDragStart,
  onDragOver,
  onDrop,
}: MonthGridProps) {
  const year = currentMonthDate.getFullYear()
  const month = currentMonthDate.getMonth()

  // Primeiro dia do mês
  const firstDay = new Date(year, month, 1)
  // Dia da semana do primeiro dia (0=domingo, 1=segunda...)
  // Vamos usar segunda-feira como início da semana (0=segunda ... 6=domingo)
  const firstDayOfWeek = (firstDay.getDay() + 6) % 7

  // Data inicial da grade (segunda-feira anterior ou o próprio dia 1)
  const startDate = new Date(firstDay)
  startDate.setDate(firstDay.getDate() - firstDayOfWeek)

  // Total de dias da grade: semanas completas necessárias (geralmente 5 ou 6 semanas = 35 ou 42 dias)
  const lastDayOfMonth = new Date(year, month + 1, 0)
  const totalDaysInMonth = lastDayOfMonth.getDate()
  const totalCells = Math.ceil((firstDayOfWeek + totalDaysInMonth) / 7) * 7

  const days = Array.from({ length: totalCells }, (_, i) => {
    const d = new Date(startDate)
    d.setDate(startDate.getDate() + i)
    const iso = toIso(d)
    const isCurrentMonth = d.getMonth() === month
    const isToday = iso === todayIso
    const isSelected = iso === selectedDayIso
    return {
      date: d,
      iso,
      dayNumber: d.getDate(),
      isCurrentMonth,
      isToday,
      isSelected,
    }
  })

  // Feriados do mês exibido. Passa pelo ano anterior e seguinte porque a grade
  // mostra dias vizinhos, e um feriado deles também precisa aparecer.
  const feriados = {
    ...mapaDeFeriados(year - 1),
    ...mapaDeFeriados(year),
    ...mapaDeFeriados(year + 1),
  }

  const weekHeaderLabels = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom']

  return (
    <div className="space-y-2">
      {/* Cabeçalho dos dias da semana */}
      <div className="grid grid-cols-7 gap-1 sm:gap-2 text-center text-xs font-semibold text-slate-400 py-1.5 border-b border-slate-800">
        {weekHeaderLabels.map((lbl) => (
          <div key={lbl} className="uppercase tracking-wider text-[11px]">
            {lbl}
          </div>
        ))}
      </div>

      {/* Grade do Mês */}
      <div className="grid grid-cols-7 gap-1 sm:gap-2">
        {days.map((day) => {
          const dayOrders = orders.filter((o) => o.scheduled_date === day.iso)
          const feriado = feriados[day.iso]
          const MAX_VISIBLE_CHIPS = 3
          const visibleChips = dayOrders.slice(0, MAX_VISIBLE_CHIPS)
          const extraCount = dayOrders.length - MAX_VISIBLE_CHIPS

          return (
            <div
              key={day.iso}
              onClick={() => onSelectDay(day.iso)}
              onDragOver={(e) => {
                if (isAdmin && onDragOver) onDragOver(e)
              }}
              onDrop={(e) => {
                if (isAdmin && onDrop) {
                  e.stopPropagation()
                  onDrop(e, day.iso)
                }
              }}
              title={
                feriado
                  ? `${feriado.nome}${feriado.tipo === 'facultativo' ? ' (ponto facultativo)' : ' (feriado nacional)'}`
                  : undefined
              }
              className={`min-h-[90px] sm:min-h-[120px] rounded-xl border p-1.5 sm:p-2 flex flex-col justify-between transition-all cursor-pointer ${
                day.isToday
                  ? 'bg-[#1b263b]/70 border-[#81C64D]/60 shadow-sm shadow-[#81C64D]/15'
                  : day.isSelected
                    ? 'bg-[#151f30] border-slate-600'
                    : feriado?.tipo === 'nacional' && day.isCurrentMonth
                      ? // TEAL, de propósito: vermelho (rose) já é "Atrasado" e âmbar já
                        // é "Executando" na legenda de status. Feriado é sobre o DIA,
                        // não sobre a OS, então precisa de cor que nenhum status use.
                        'bg-teal-950/40 border-teal-800/50 hover:border-teal-700/70'
                      : day.isCurrentMonth
                        ? 'bg-[#0f1624] border-slate-800/80 hover:border-slate-700'
                        : 'bg-slate-950/40 border-slate-900/60 opacity-40 hover:opacity-70'
              }`}
            >
              {/* Número do dia */}
              <div className="flex items-center justify-between mb-1">
                <span
                  className={`text-xs font-bold ${
                    day.isToday
                      ? 'text-[#81C64D] bg-[#81C64D]/15 px-1.5 py-0.5 rounded'
                      : feriado?.tipo === 'nacional'
                        ? 'text-teal-300'
                        : day.isCurrentMonth
                          ? 'text-slate-200'
                          : 'text-slate-500'
                  }`}
                >
                  {day.dayNumber}
                </span>

                {dayOrders.length > 0 && (
                  <span className="text-[10px] text-slate-400 font-semibold bg-slate-800/90 rounded-full px-1.5 py-0.2">
                    {dayOrders.length}
                  </span>
                )}
              </div>

              {/* Feriado: nome curto, dentro do quadradinho do dia */}
              {feriado && (
                <div
                  className={`mb-1 flex items-center gap-1 rounded px-1 py-0.5 text-[9px] font-semibold leading-tight ${
                    feriado.tipo === 'nacional'
                      ? 'bg-teal-500/20 text-teal-200 border border-teal-500/40'
                      : // tracejado diferencia do âmbar cheio de "Executando"
                        'bg-yellow-500/10 text-yellow-200/90 border border-dashed border-yellow-600/50'
                  }`}
                >
                  <PartyPopper className="w-2.5 h-2.5 shrink-0" />
                  <span className="truncate">{nomeCurto(feriado.nome)}</span>
                </div>
              )}

              {/* Lista de chips resumidos */}
              <div className="flex-1 space-y-1 overflow-hidden">
                {visibleChips.map((order) => {
                  const cfg = STATUS_CONFIG[order.status] || STATUS_CONFIG.open
                  return (
                    <div
                      key={order.id}
                      draggable={isAdmin}
                      onDragStart={(e) => {
                        if (isAdmin && onDragStart) {
                          onDragStart(e, order.id)
                        }
                      }}
                      onClick={(e) => {
                        e.stopPropagation()
                        onSelectOrder(order.id)
                      }}
                      className={`px-1.5 py-0.5 rounded text-[10px] font-medium border truncate transition-transform hover:scale-[1.02] flex items-center gap-1 ${cfg.bg} ${cfg.border} ${cfg.color} ${
                        isAdmin ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'
                      }`}
                      title={`${order.order_number}: ${order.title} (${cfg.label})`}
                    >
                      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${cfg.dot}`} />
                      <span className="font-mono font-bold shrink-0">
                        {order.order_number.replace(/^OS-?/, '')}
                      </span>
                      <span className="truncate text-slate-200 text-[9px]">{order.title}</span>
                    </div>
                  )
                })}

                {extraCount > 0 && (
                  <div className="text-[9px] font-semibold text-slate-400 hover:text-slate-200 pl-1">
                    + {extraCount} {extraCount === 1 ? 'outra OS' : 'outras OS'}
                  </div>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
