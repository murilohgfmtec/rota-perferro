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
                    : feriado && day.isCurrentMonth
                      ? // FERIADO NÃO USA COR. A legenda de status já ocupa azul,
                        // âmbar, verde, cinza, vermelho e violeta; verde-água ficou
                        // parecido com "Finalizado". Então feriado é marcado por
                        // TEXTURA: hachura diagonal cinza + borda tracejada. Não
                        // pertence a nenhuma paleta, e a leitura é imediata:
                        // "este dia não é um dia comum de trabalho".
                        'border-dashed border-slate-600 hover:border-slate-500'
                      : day.isCurrentMonth
                        ? 'bg-[#0f1624] border-slate-800/80 hover:border-slate-700'
                        : 'bg-slate-950/40 border-slate-900/60 opacity-40 hover:opacity-70'
              }`}
              style={
                feriado && day.isCurrentMonth
                  ? {
                      backgroundImage:
                        feriado.tipo === 'nacional'
                          ? 'repeating-linear-gradient(45deg, rgba(148,163,184,0.14) 0 6px, transparent 6px 12px)'
                          : 'repeating-linear-gradient(45deg, rgba(148,163,184,0.07) 0 6px, transparent 6px 12px)',
                      backgroundColor: '#0f1624',
                    }
                  : undefined
              }
            >
              {/* Número do dia */}
              <div className="flex items-center justify-between mb-1">
                <span
                  className={`text-xs font-bold ${
                    day.isToday
                      ? 'text-[#81C64D] bg-[#81C64D]/15 px-1.5 py-0.5 rounded'
                      : feriado
                        ? 'text-slate-100 bg-slate-700/70 px-1.5 py-0.5 rounded'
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
                      ? // cinza sólido: cor neutra, não disputa com nenhum status
                        'bg-slate-700/80 text-slate-100 border border-slate-500/60'
                      : 'bg-slate-800/60 text-slate-300 border border-dashed border-slate-500/60'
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
