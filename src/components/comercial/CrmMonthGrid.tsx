import React from 'react'
import { STATUS_CONFIG } from '@/lib/schedule'
import { mapaDeFeriados, nomeCurto } from '@/lib/feriados'
import { PartyPopper, CheckSquare } from 'lucide-react'
import type { OsAgenda, TarefaAgenda } from '@/services/crm'

/**
 * Calendário do comercial — mesmo desenho do calendário do Rota.
 *
 * Decisão de propósito: NÃO criar um componente novo com outra cara. Quem usa
 * o Rota já conhece este calendário: semana começando na segunda, quadradinho
 * do dia, chips coloridos por status, feriado marcado por TEXTURA (hachura
 * diagonal) e não por cor. O vendedor abre e reconhece o lugar.
 *
 * O que muda em relação ao do Rota:
 *  - os itens vêm de `OsAgenda` (resposta enxuta da rota /crm/agenda), não da
 *    coleção de OS — assim o vendedor vê o horário e não o relatório técnico;
 *  - além das OS, o dia mostra as TAREFAS do vendedor (lembrete de ligar,
 *    visitar), que no Rota não existem.
 */

interface MonthGridProps {
  currentMonthDate: Date
  os: OsAgenda[]
  tarefas: TarefaAgenda[]
  todayIso: string
  selectedDayIso: string
  onSelectDay: (iso: string) => void
  onSelectOs: (id: string) => void
  onSelectTarefa?: (id: string) => void
  isAdmin?: boolean
  onDragStart?: (e: React.DragEvent, osId: string) => void
  onDragOver?: (e: React.DragEvent) => void
  onDrop?: (e: React.DragEvent, targetDateIso: string) => void
}

function toIso(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function CrmMonthGrid({
  currentMonthDate,
  os,
  tarefas,
  todayIso,
  selectedDayIso,
  onSelectDay,
  onSelectOs,
  onSelectTarefa,
  isAdmin = false,
  onDragStart,
  onDragOver,
  onDrop,
}: MonthGridProps) {
  const year = currentMonthDate.getFullYear()
  const month = currentMonthDate.getMonth()

  const firstDay = new Date(year, month, 1)
  // Semana começa na segunda, igual ao Rota: 0 = segunda ... 6 = domingo.
  const firstDayOfWeek = (firstDay.getDay() + 6) % 7
  const startDate = new Date(firstDay)
  startDate.setDate(firstDay.getDate() - firstDayOfWeek)

  const lastDayOfMonth = new Date(year, month + 1, 0)
  const totalDaysInMonth = lastDayOfMonth.getDate()
  const totalCells = Math.ceil((firstDayOfWeek + totalDaysInMonth) / 7) * 7

  const days = Array.from({ length: totalCells }, (_, i) => {
    const d = new Date(startDate)
    d.setDate(startDate.getDate() + i)
    const iso = toIso(d)
    return {
      date: d,
      iso,
      dayNumber: d.getDate(),
      isCurrentMonth: d.getMonth() === month,
      isToday: iso === todayIso,
      isSelected: iso === selectedDayIso,
    }
  })

  // Feriados também nos anos vizinhos: a grade mostra dias do mês anterior e
  // do seguinte, e um feriado deles precisa aparecer igual.
  const feriados = {
    ...mapaDeFeriados(year - 1),
    ...mapaDeFeriados(year),
    ...mapaDeFeriados(year + 1),
  }

  const weekHeaderLabels = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom']
  const MAX_VISIBLE = 3

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-7 gap-1 sm:gap-2 text-center text-xs font-semibold text-slate-400 py-1.5 border-b border-slate-800">
        {weekHeaderLabels.map((lbl) => (
          <div key={lbl} className="uppercase tracking-wider text-[11px]">
            {lbl}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-7 gap-1 sm:gap-2">
        {days.map((day) => {
          const osDoDia = os.filter((o) => o.data === day.iso)
          const tarefasDoDia = tarefas.filter((t) => (t.prazo || '').slice(0, 10) === day.iso)
          const feriado = feriados[day.iso]
          const visible = osDoDia.slice(0, MAX_VISIBLE)
          const extra = osDoDia.length - MAX_VISIBLE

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
                      ? 'border-dashed border-slate-600 hover:border-slate-500'
                      : day.isCurrentMonth
                        ? 'bg-[#0f1624] border-slate-800/80 hover:border-slate-700'
                        : 'bg-slate-950/40 border-slate-900/60 opacity-40 hover:opacity-70'
              }`}
              style={
                feriado && day.isCurrentMonth
                  ? {
                      // FERIADO NÃO USA COR: a paleta de status já ocupa azul,
                      // âmbar, verde, cinza, vermelho e violeta. Usa TEXTURA.
                      backgroundImage:
                        feriado.tipo === 'nacional'
                          ? 'repeating-linear-gradient(45deg, rgba(148,163,184,0.14) 0 6px, transparent 6px 12px)'
                          : 'repeating-linear-gradient(45deg, rgba(148,163,184,0.07) 0 6px, transparent 6px 12px)',
                      backgroundColor: '#0f1624',
                    }
                  : undefined
              }
            >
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

                <div className="flex items-center gap-1">
                  {tarefasDoDia.length > 0 && (
                    <span
                      className="text-[9px] font-bold text-sky-300 bg-sky-500/15 border border-sky-500/30 rounded-full px-1"
                      title={`${tarefasDoDia.length} tarefa(s)`}
                    >
                      {tarefasDoDia.length}
                    </span>
                  )}
                  {osDoDia.length > 0 && (
                    <span className="text-[10px] text-slate-400 font-semibold bg-slate-800/90 rounded-full px-1.5">
                      {osDoDia.length}
                    </span>
                  )}
                </div>
              </div>

              {feriado && (
                <div
                  className={`mb-1 flex items-center gap-1 rounded px-1 py-0.5 text-[9px] font-semibold leading-tight ${
                    feriado.tipo === 'nacional'
                      ? 'bg-slate-700/80 text-slate-100 border border-slate-500/60'
                      : 'bg-slate-800/60 text-slate-300 border border-dashed border-slate-500/60'
                  }`}
                >
                  <PartyPopper className="w-2.5 h-2.5 shrink-0" />
                  <span className="truncate">{nomeCurto(feriado.nome)}</span>
                </div>
              )}

              <div className="flex-1 space-y-1 overflow-hidden">
                {visible.map((o) => {
                  const cfg = STATUS_CONFIG[o.status] || STATUS_CONFIG.open
                  return (
                    <div
                      key={o.id}
                      draggable={isAdmin}
                      onDragStart={(e) => {
                        if (isAdmin && onDragStart) onDragStart(e, o.id)
                      }}
                      onClick={(e) => {
                        e.stopPropagation()
                        onSelectOs(o.id)
                      }}
                      className={`px-1.5 py-0.5 rounded text-[10px] font-medium border truncate transition-transform hover:scale-[1.02] flex items-center gap-1 ${cfg.bg} ${cfg.border} ${cfg.color} ${
                        isAdmin ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'
                      }`}
                      title={`${o.numero} — ${o.cliente} (${cfg.label})${o.hora ? ' às ' + o.hora : ''}`}
                    >
                      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${cfg.dot}`} />
                      <span className="font-mono font-bold shrink-0">
                        {o.hora ? o.hora : o.numero.replace(/^OS-?/, '')}
                      </span>
                      <span className="truncate text-slate-200 text-[9px]">{o.cliente}</span>
                    </div>
                  )
                })}

                {/* Tarefas do vendedor: aparecem depois das OS, com ícone
                    próprio, para não confundir com ordem de serviço. */}
                {tarefasDoDia.slice(0, 2).map((t) => (
                  <div
                    key={t.id}
                    onClick={(e) => {
                      e.stopPropagation()
                      if (onSelectTarefa) onSelectTarefa(t.id)
                    }}
                    className={`px-1.5 py-0.5 rounded text-[9px] border truncate flex items-center gap-1 cursor-pointer ${
                      t.concluida
                        ? 'bg-slate-800/50 border-slate-700 text-slate-500 line-through'
                        : 'bg-sky-500/10 border-sky-500/30 text-sky-200'
                    }`}
                    title={`${t.titulo}${t.concluida ? ' (concluída)' : ''}`}
                  >
                    <CheckSquare className="w-2.5 h-2.5 shrink-0" />
                    <span className="truncate">{t.titulo}</span>
                  </div>
                ))}

                {extra > 0 && (
                  <div className="text-[9px] font-semibold text-slate-400 hover:text-slate-200 pl-1">
                    + {extra} {extra === 1 ? 'outra OS' : 'outras OS'}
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
