// Grade de horas do dia selecionado (estilo agenda do Field): 07h às 19h
import React from 'react'
import { Clock, Plus } from 'lucide-react'
import type { ServiceOrder } from '@/types/database'
import { STATUS_CONFIG, minutesToLabel, parseTimeToMinutes, SLOT_HOURS } from '@/lib/schedule'

interface DayHourGridProps {
  orders: ServiceOrder[]
  isAdmin: boolean
  selectedDayIso: string
  onNavigate: (path: string) => void
  onDragStart: (e: React.DragEvent, orderId: string) => void
  onDragOver: (e: React.DragEvent) => void
  onDrop: (e: React.DragEvent, dateIso: string, time?: string | null) => void
  onNewOrderAt: (dateIso: string, hourMin: number) => void
}

export function DayHourGrid({
  orders,
  isAdmin,
  selectedDayIso,
  onNavigate,
  onDragStart,
  onDragOver,
  onDrop,
  onNewOrderAt,
}: DayHourGridProps) {
  const dayOrders = orders.filter((o) => o.scheduled_date === selectedDayIso)

  return (
    <div className="bg-[#0f1624] border border-slate-800 rounded-xl p-4">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2 text-xs text-slate-400">
          <Clock className="w-3.5 h-3.5 text-[#81C64D]" />
          <span>
            {dayOrders.length} ordem(ns) neste dia •{' '}
            {isAdmin ? 'clique num horário vazio para agendar' : 'somente admin altera horários'}
          </span>
        </div>
        {isAdmin && (
          <button
            onClick={() => onNewOrderAt(selectedDayIso, 8 * 60)}
            className="flex items-center gap-1 text-[11px] font-semibold text-[#81C64D] hover:underline"
          >
            <Plus className="w-3.5 h-3.5" /> Nova OS neste dia
          </button>
        )}
      </div>

      {SLOT_HOURS.map((hourMin) => {
        const label = minutesToLabel(hourMin)
        const slotOrders = dayOrders.filter((o) => {
          const m = parseTimeToMinutes(o.scheduled_time)
          return m !== null && m >= hourMin && m < hourMin + 60
        })
        const isDropTarget = isAdmin
        return (
          <div
            key={hourMin}
            className="flex gap-1.5 sm:gap-2 border-b border-slate-800/70 last:border-b-0"
          >
            <div className="w-10 sm:w-14 text-right pr-1 pt-2.5 text-[10px] font-mono text-slate-400 shrink-0">
              {label}
            </div>
            <div
              onDragOver={isDropTarget ? onDragOver : undefined}
              onDrop={isDropTarget ? (e) => onDrop(e, selectedDayIso, label) : undefined}
              onClick={isAdmin ? () => onNewOrderAt(selectedDayIso, hourMin) : undefined}
              className={`flex-1 min-w-0 min-h-[52px] rounded-lg p-1.5 flex flex-col sm:flex-row sm:flex-wrap gap-1.5 content-start transition-colors ${
                isAdmin
                  ? 'border border-dashed border-slate-800 hover:border-[#81C64D]/60 hover:bg-slate-900/40 cursor-pointer'
                  : 'border border-transparent'
              }`}
            >
              {slotOrders.length === 0 && (
                <span className="text-[10px] text-slate-600 self-center pl-1">
                  {isAdmin ? '+ agendar' : ''}
                </span>
              )}
              {slotOrders.map((order) => (
                <OrderChip
                  key={order.id}
                  order={order}
                  isAdmin={isAdmin}
                  onNavigate={onNavigate}
                  onDragStart={onDragStart}
                />
              ))}
            </div>
          </div>
        )
      })}
    </div>
  )
}

function OrderChip({
  order,
  isAdmin,
  onNavigate,
  onDragStart,
}: {
  order: ServiceOrder
  isAdmin: boolean
  onNavigate: (path: string) => void
  onDragStart: (e: React.DragEvent, orderId: string) => void
}) {
  const cfg = STATUS_CONFIG[order.status] || STATUS_CONFIG.open
  return (
    <div
      draggable={isAdmin}
      onDragStart={(e) => onDragStart(e, order.id)}
      onClick={(e) => {
        e.stopPropagation()
        onNavigate(`/servicos/${order.id}`)
      }}
      className={`p-2 rounded-lg border ${cfg.border} ${cfg.bg} hover:brightness-110 transition-all text-left space-y-0.5 shadow-sm w-full sm:w-auto sm:min-w-[190px] sm:max-w-[260px] ${
        isAdmin ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'
      }`}
    >
      <div className="flex items-center justify-between gap-1">
        <span className="text-[10px] font-bold text-white font-mono truncate">
          {order.order_number}
        </span>
        <span className={`text-[9px] font-semibold ${cfg.color}`}>{cfg.label}</span>
      </div>
      <div className="text-xs font-semibold text-slate-100 line-clamp-2 leading-tight">
        {order.title}
      </div>
      <div className="text-[10px] text-slate-300 truncate">
        {order.expand?.client_id?.name || 'Cliente'} · {order.scheduled_time || '—'}
      </div>
      <div className="text-[10px] text-slate-400 truncate">
        {order.expand?.technician_id?.name?.split(' ')[0] || 'Sem téc.'}
      </div>
    </div>
  )
}
