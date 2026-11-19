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
  /** Quem criou a OS — técnico e outros vendedores precisam saber com quem falar. */
  criado_por_nome?: string
  sem_tecnico: boolean
}

export interface TarefaAgenda {
  id: string
  titulo: string
  tipo: string
  prazo: string
  concluida: boolean
  negociacao_id: string
  responsavel_id?: string
  responsavel?: string
  criado_por_nome?: string
  observacoes?: string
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

export interface TarefaCrm {
  id: string
  titulo: string
  tipo: string
  prazo: string
  concluida: boolean
  concluida_em: string
  negociacao_id: string
  client_id: string
  observacoes: string
  responsavel_id: string
  responsavel: string
  criado_por: string
  criado_por_nome: string
}

/** Conflito devolvido pelo servidor quando o técnico já tem serviço na hora. */
export interface ConflitoAgenda {
  os_numero: string
  os_id: string
  hora: string
  data: string
}

export interface OsAgendada {
  id: string
  numero: string
  data: string
  hora: string
  status: string
  cliente: string
  equipamentos: string[]
  link: string
}

async function comAuth(url: string): Promise<Response> {
  return fetch(url, { headers: { Authorization: pb.authStore.token } })
}

export const crmService = {
  /** Técnicos ativos, para o seletor de agendamento. */
  async tecnicos(): Promise<Array<{ id: string; nome: string; telefone: string }>> {
    const res = await comAuth(`${baseUrl}/backend/v1/crm/tecnicos`)
    if (!res.ok) throw new Error('Não foi possível carregar os técnicos.')
    const d = (await res.json()) as {
      tecnicos: Array<{ id: string; nome: string; telefone: string }>
    }
    return d.tecnicos || []
  },

  /**
   * Cria a OS validando tudo no servidor.
   *
   * A validação NÃO fica na tela: conflito de horário do técnico, equipamento
   * que não é do cliente e cliente inexistente são barrados no backend. Regra
   * que só existe no navegador é contornável.
   */
  async agendar(dados: {
    client_id: string
    equipment_ids: string[]
    scheduled_date: string
    scheduled_time?: string
    technician_id?: string
    service_type: string
    title?: string
    description?: string
    valor?: number
    negociacao_id?: string
    forcar?: boolean
  }): Promise<
    { ok: true; os: OsAgendada } | { ok: false; erro: string; conflito?: ConflitoAgenda }
  > {
    const res = await fetch(`${baseUrl}/backend/v1/crm/agendar`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: pb.authStore.token,
      },
      body: JSON.stringify(dados),
    })
    const corpo = await res.json().catch(() => ({}))
    if (res.status === 409) {
      return {
        ok: false,
        erro: corpo.error || 'Esse técnico já tem serviço nesse horário.',
        conflito: corpo.conflito,
      }
    }
    if (!res.ok) {
      return { ok: false, erro: corpo.error || 'Não foi possível agendar.' }
    }
    return { ok: true, os: corpo.os as OsAgendada }
  },

  /** Tarefas do período. Admin vê todas; os demais veem a equipe. */
  async tarefas(de?: string, ate?: string, responsavel?: string): Promise<TarefaCrm[]> {
    const p = new URLSearchParams()
    if (de) p.set('de', de)
    if (ate) p.set('ate', ate)
    if (responsavel) p.set('responsavel', responsavel)
    const res = await comAuth(`${baseUrl}/backend/v1/crm/tarefas?${p.toString()}`)
    if (!res.ok) throw new Error('Não foi possível carregar as tarefas.')
    const d = (await res.json()) as { tarefas: TarefaCrm[] }
    return d.tarefas || []
  },

  /** Cria tarefa. Só o admin (ou quem tem crm.edit) cria para outra pessoa. */
  async criarTarefa(dados: {
    titulo: string
    prazo: string
    tipo?: string
    responsavel_id?: string
    negociacao_id?: string
    client_id?: string
    observacoes?: string
  }): Promise<{ ok: boolean; erro?: string }> {
    const res = await fetch(`${baseUrl}/backend/v1/crm/tarefas`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: pb.authStore.token },
      body: JSON.stringify(dados),
    })
    const corpo = await res.json().catch(() => ({}))
    if (!res.ok) return { ok: false, erro: corpo.error || 'Não foi possível criar a tarefa.' }
    return { ok: true }
  },

  async concluirTarefa(id: string): Promise<{ ok: boolean; erro?: string }> {
    const res = await fetch(`${baseUrl}/backend/v1/crm/tarefas/${id}/concluir`, {
      method: 'POST',
      headers: { Authorization: pb.authStore.token },
    })
    const corpo = await res.json().catch(() => ({}))
    if (!res.ok) return { ok: false, erro: corpo.error || 'Não foi possível concluir.' }
    return { ok: true }
  },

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
