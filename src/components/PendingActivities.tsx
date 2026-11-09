// Cartão "Atividades pendentes" (estilo Field): OS em aberto ainda não concluídas
import { Clock, ClipboardList } from 'lucide-react'
import type { ServiceOrder } from '@/types/database'
import { STATUS_CONFIG } from '@/lib/schedule'

interface PendingActivitiesProps {
  orders: ServiceOrder[]
  onSelectOrder: (id: string) => void
}

export function PendingActivities({ orders, onSelectOrder }: PendingActivitiesProps) {
  const pending = orders.filter((o) => o.status === 'open' || o.status === 'delayed')

  return (
    <div className="bg-[#121926] border border-slate-800 rounded-2xl p-4 flex flex-col">
      <div className="flex items-center justify-between mb-3">
        <span className="text-xs font-bold text-white">Atividades pendentes</span>
        <span className="text-[10px] font-semibold text-slate-400 bg-slate-800 rounded-full px-2 py-0.5">
          {pending.length}
        </span>
      </div>

      {pending.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2 py-8 text-center">
          <ClipboardList className="w-6 h-6 text-slate-600" />
          <span className="text-[11px] text-slate-500">Não há atividades pendentes.</span>
        </div>
      ) : (
        <div className="space-y-1.5 overflow-y-auto max-h-[280px]">
          {pending.map((order) => {
            const cfg = STATUS_CONFIG[order.status] || STATUS_CONFIG.open
            return (
              <button
                key={order.id}
                type="button"
                onClick={() => onSelectOrder(order.id)}
                className="w-full text-left p-2.5 rounded-lg bg-slate-900/70 border border-slate-800 hover:border-[#81C64D]/50 transition-colors space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-bold font-mono text-white truncate">
                    {order.order_number}
                  </span>
                  <span className={`text-[9px] font-semibold shrink-0 ${cfg.color}`}>
                    {cfg.label}
                  </span>
                </div>
                <div className="text-[11px] font-semibold text-slate-200 line-clamp-2 leading-tight">
                  {order.title}
                </div>
                <div className="flex items-center gap-1 text-[10px] text-slate-400">
                  <Clock className="w-3 h-3 shrink-0" />
                  <span className="truncate">
                    {order.scheduled_date
                      ? order.scheduled_date.split('-').reverse().join('/')
                      : 'Sem data'}
                    {order.scheduled_time ? ` · ${order.scheduled_time}` : ''}
                  </span>
                </div>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
