import type { ServiceOrderStatus, ServiceType } from '@/types/database'

/** Tradução padronizada dos tipos de serviço de climatizadores */
export const SERVICE_TYPE_LABELS: Record<string, string> = {
  preventive: 'Preventiva',
  preventiva: 'Preventiva',
  corrective: 'Corretiva',
  installation: 'Instalação',
  inspection: 'Inspeção',
}

/** Tradução padronizada dos status de ordens de serviço */
export const SERVICE_STATUS_LABELS: Record<ServiceOrderStatus | string, string> = {
  open: 'Aberto',
  in_progress: 'Executando',
  paused: 'Pausado',
  finished: 'Finalizado',
  delayed: 'Atrasado',
  canceled: 'Cancelado',
}

/** Retorna o rótulo legível em português para o tipo de serviço */
export function getServiceTypeLabel(type?: string | null): string {
  if (!type) return 'Não especificado'
  const normalized = type.toLowerCase().trim()
  return SERVICE_TYPE_LABELS[normalized] || type
}

/** Retorna o rótulo legível em português para o status da OS */
export function getServiceStatusLabel(status?: string | null): string {
  if (!status) return 'Aberto'
  const normalized = status.toLowerCase().trim()
  return SERVICE_STATUS_LABELS[normalized] || status
}

/** Configuração visual de badge por status */
export function getServiceStatusBadgeClass(status?: string | null): string {
  switch (status) {
    case 'finished':
      return 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
    case 'in_progress':
      return 'bg-amber-500/20 text-amber-400 border border-amber-500/30'
    case 'paused':
      return 'bg-violet-500/20 text-violet-400 border border-violet-500/30'
    case 'delayed':
      return 'bg-rose-500/20 text-rose-400 border border-rose-500/30'
    case 'canceled':
      return 'bg-slate-500/20 text-slate-400 border border-slate-500/30'
    case 'open':
    default:
      return 'bg-sky-500/20 text-sky-400 border border-sky-500/30'
  }
}
