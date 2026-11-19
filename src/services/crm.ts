import pb from '@/lib/pocketbase/client'

/**
 * Serviço do módulo comercial (CRM).
 *
 * A agenda e a disponibilidade NÃO vêm da coleção `service_orders`: vêm de
 * rotas próprias do backend. Motivo: o vendedor precisa do horário, não do
 * conteúdo da OS (parecer, foto, peça, valor). O PocketBase não esconde campo
 * por linha, então abrir a coleção para o papel `sales` vazaria o relatório.
 */

const baseUrl = import.meta.env.VITE_POCKETBASE_URL || ''

export interface OsAgenda {
  id: string
  numero: string
  data: string
  hora: string
  status: 'open' | 'in_progress' | 'finished' | 'canceled' | 'delayed' | 'paused'
  tipo: string
  tecnico_id: string
  tecnico: string
  cliente_id: string
  cliente: string
  sem_tecnico: boolean
}

export interface TarefaAgenda {
  id: string
  titulo: string
  tipo: string
  prazo: string
  concluida: boolean
  negociacao_id: string
}

export interface ResumoDia {
  total: number
  abertas: number
  executando: number
  finalizadas: number
  canceladas: number
  tarefas?: number
}

export interface Agenda {
  periodo: { de: string; ate: string }
  os: OsAgenda[]
  tarefas: TarefaAgenda[]
  por_dia: Record<string, ResumoDia>
}

/** Uma linha da grade: quem está livre e quem está em qual OS, por hora. */
export interface TecnicoNaHora {
  tecnico_id: string
  tecnico: string
  livre: boolean
  os_numero?: string
  os_id?: string
  os_status?: string
  cliente?: string
}

export interface OsSemTecnico {
  os_numero: string
  os_id: string
  os_status: string
  cliente: string
}

export interface HorarioLivre {
  hora: string
  por_tecnico: TecnicoNaHora[]
  tecnicos_livres: string[]
  tecnicos_ocupados: string[]
  /** true quando existe AO MENOS UM técnico disponível nessa hora. */
  livre: boolean
  os_sem_tecnico: OsSemTecnico[]
}

export interface Disponibilidade {
  data: string
  tecnicos: Array<{ id: string; nome: string }>
  grade: HorarioLivre[]
  vagas_no_dia: number
  total_horarios: number
  os_no_dia: number
  horarios_livres: number
}

async function comAuth(url: string): Promise<Response> {
  return fetch(url, { headers: { Authorization: pb.authStore.token } })
}

export const crmService = {
  /** OS e tarefas do período, para o calendário. */
  async agenda(de: string, ate: string): Promise<Agenda> {
    const res = await comAuth(
      `${baseUrl}/backend/v1/crm/agenda?de=${encodeURIComponent(de)}&ate=${encodeURIComponent(ate)}`,
    )
    if (!res.ok) {
      throw new Error(
        res.status === 401
          ? 'Sua sessão expirou. Entre novamente para ver a agenda.'
          : 'Não foi possível carregar a agenda.',
      )
    }
    return (await res.json()) as Agenda
  },

  /** Grade de horários livres de um dia, usada ao agendar. */
  async disponibilidade(data: string): Promise<Disponibilidade> {
    const res = await comAuth(
      `${baseUrl}/backend/v1/crm/disponibilidade?data=${encodeURIComponent(data)}`,
    )
    if (!res.ok) throw new Error('Não foi possível consultar os horários.')
    return (await res.json()) as Disponibilidade
  },
}
