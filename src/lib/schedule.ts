// Shared schedule helpers and status colors (used by Dashboard and DayHourGrid)
import type { ServiceOrderStatus } from '@/types/database'

export const STATUS_CONFIG: Record<
  ServiceOrderStatus,
  { label: string; color: string; bg: string; border: string; dot: string }
> = {
  open: {
    label: 'Aberto',
    color: 'text-sky-400',
    bg: 'bg-sky-500/15',
    border: 'border-sky-500/30',
    dot: 'bg-sky-400',
  },
  in_progress: {
    label: 'Executando',
    color: 'text-amber-400',
    bg: 'bg-amber-500/15',
    border: 'border-amber-500/30',
    dot: 'bg-amber-400',
  },
  finished: {
    label: 'Finalizado',
    color: 'text-emerald-400',
    bg: 'bg-emerald-500/15',
    border: 'border-emerald-500/30',
    dot: 'bg-emerald-400',
  },
  canceled: {
    label: 'Cancelado',
    color: 'text-slate-400',
    bg: 'bg-slate-500/15',
    border: 'border-slate-500/30',
    dot: 'bg-slate-400',
  },
  delayed: {
    label: 'Atrasado',
    color: 'text-rose-400',
    bg: 'bg-rose-500/15',
    border: 'border-rose-500/30',
    dot: 'bg-rose-400',
  },
  paused: {
    label: 'Pausado',
    color: 'text-violet-400',
    bg: 'bg-violet-500/15',
    border: 'border-violet-500/30',
    dot: 'bg-violet-400',
  },
}

/** Ordem dos estados na legenda "Situações das atividades" do rodapé do painel */
export const STATUS_LEGEND_ORDER: ServiceOrderStatus[] = [
  'canceled',
  'finished',
  'in_progress',
  'open',
  'delayed',
  'paused',
]

/** Minutos da meia-noite para rótulo "HH:MM" */
export function minutesToLabel(min: number): string {
  const h = Math.floor(min / 60)
  const m = min % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

/** Parseia "HH:MM" para minutos; aceita também "09" e "9h" */
export function parseTimeToMinutes(value?: string | null): number | null {
  if (!value) return null
  const m = value.match(/^(\d{1,2})(?::(\d{1,2}))?/)
  if (!m) return null
  const h = parseInt(m[1], 10)
  const min = m[2] ? parseInt(m[2], 10) : 0
  if (h > 23 || min > 59) return null
  return h * 60 + min
}

/** Grade exibida: 07:00 às 19:00, em blocos de 1h */
export const DAY_START_MIN = 7 * 60
export const DAY_END_MIN = 19 * 60
export const SLOT_HOURS: number[] = Array.from({ length: 13 }, (_, i) => DAY_START_MIN + i * 60)
