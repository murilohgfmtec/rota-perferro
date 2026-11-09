// Mini-calendário lateral de mês (estilo Field): navegável, com dia selecionado
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'

interface MiniMonthCalendarProps {
  /** "YYYY-MM-DD" do dia atual do sistema */
  todayIso: string
  /** "YYYY-MM-DD" do dia selecionado no painel */
  selectedDayIso: string
  /** Datas ("YYYY-MM-DD") que têm atividades — recebem um pontinho verde */
  activityDates: Set<string>
  onSelectDay: (iso: string) => void
}

/** "YYYY-MM-DD" gerado em horário de meio-dia, imune a fuso */
export function toIsoDate(d: Date): string {
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
}

export function MiniMonthCalendar({
  todayIso,
  selectedDayIso,
  activityDates,
  onSelectDay,
}: MiniMonthCalendarProps) {
  const selected = new Date(selectedDayIso + 'T12:00:00')
  const today = new Date(todayIso + 'T12:00:00')
  const monthRef = new Date(selected.getFullYear(), selected.getMonth(), 1)
  const year = monthRef.getFullYear()
  const month = monthRef.getMonth()

  const monthLabel = monthRef
    .toLocaleDateString('pt-BR', { month: 'short', year: 'numeric' })
    .replace('.', '')
    .replace(/^(\w)/, (c) => c.toUpperCase())

  // Grade começando no domingo, com semanas completas
  const firstDow = monthRef.getDay()
  const daysInMonth = new Date(year, month + 1, 0).getDate()
  const cells: (number | null)[] = []
  for (let i = 0; i < firstDow; i++) cells.push(null)
  for (let d = 1; d <= daysInMonth; d++) cells.push(d)
  while (cells.length % 7 !== 0) cells.push(null)

  const shiftMonth = (delta: number) => {
    const next = new Date(selected.getFullYear(), selected.getMonth() + delta, 1)
    const anchor = todayIso.slice(0, 8) + String(next.getDate()).padStart(2, '0')
    // Navegar de mês seleciona o mesmo dia-numero no novo mês (limitado ao último dia)
    const lastDay = new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate()
    const dayNum = Math.min(selected.getDate(), lastDay)
    const iso = toIsoDate(new Date(next.getFullYear(), next.getMonth(), dayNum, 12))
    onSelectDay(iso)
    void anchor
  }

  return (
    <div className="bg-[#121926] border border-slate-800 rounded-2xl p-3.5">
      {/* Cabeçalho: mês + navegação */}
      <div className="flex items-center justify-between mb-3 px-0.5">
        <button
          type="button"
          onClick={() => shiftMonth(-1)}
          className="h-7 w-7 flex items-center justify-center rounded-md text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
          aria-label="Mês anterior"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
        <span className="text-xs font-bold text-white">{monthLabel}</span>
        <button
          type="button"
          onClick={() => shiftMonth(1)}
          className="h-7 w-7 flex items-center justify-center rounded-md text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
          aria-label="Próximo mês"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>

      {/* Dias da semana (Dom — Sáb) */}
      <div className="grid grid-cols-7 gap-y-1 mb-1">
        {['D', 'S', 'T', 'Q', 'Q', 'S', 'S'].map((d, i) => (
          <span key={i} className="text-center text-[9px] font-semibold text-slate-500 uppercase">
            {d}
          </span>
        ))}
      </div>

      {/* Grade de dias */}
      <div className="grid grid-cols-7 gap-y-1">
        {cells.map((dayNum, i) => {
          if (dayNum === null) return <span key={i} className="h-7" />
          const iso = toIsoDate(new Date(year, month, dayNum, 12))
          const isSelected = iso === selectedDayIso
          const isToday = iso === todayIso
          const hasActivity = activityDates.has(iso)
          return (
            <button
              key={i}
              type="button"
              onClick={() => onSelectDay(iso)}
              className={cn(
                'relative h-7 w-full max-w-[28px] mx-auto flex items-center justify-center rounded-full text-[11px] font-medium transition-colors',
                isSelected
                  ? 'bg-[#81C64D] text-[#121926] font-bold'
                  : isToday
                    ? 'text-[#81C64D] font-bold hover:bg-slate-800'
                    : 'text-slate-300 hover:bg-slate-800',
              )}
            >
              {dayNum}
              {hasActivity && !isSelected && (
                <span className="absolute bottom-0.5 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-[#81C64D]" />
              )}
            </button>
          )
        })}
      </div>
    </div>
  )
}
