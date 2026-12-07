/**
 * Ordens de produção do Bling, para o painel do Rota.
 *
 * O calendário NÃO chama o Bling: ele lê o espelho `bling_ops` pela rota
 * `/producao/ops`. O Bling é consultado de dois jeitos:
 *  - automaticamente 4x ao dia (07h, 11h, 15h e 19h), pelo cron do backend —
 *    é isso que impede o Rota de mostrar etapa de ontem;
 *  - sob demanda, quando o administrador aperta "Atualizar do Bling".
 *
 * Por que essa separação: desenhar um mês inteiro chamando o Bling gastaria a
 * cota da conta (3 req/s, 120 mil/dia) a cada troca de mês, por cada usuário.
 * O espelho responde em milissegundos e continua funcionando com o Bling fora
 * do ar — que é justamente quando alguém quer olhar a produção.
 */
import pb from '@/lib/pocketbase/client'

const baseUrl = import.meta.env.VITE_POCKETBASE_URL || ''

/** Os três grupos que o painel usa. É o vocabulário do pedido do dono. */
export type GrupoOp = 'aberta' | 'execucao' | 'finalizada' | 'pausada' | 'cancelada'

export interface OrdemProducao {
  id: string
  bling_id: string
  numero: number
  situacao: string
  grupo: GrupoOp
  responsavel: string
  cliente: string
  /** Data em que a OP é desenhada no calendário. Ver comentário na rota. */
  data: string
  prev_inicio: string
  prev_fim: string
  ini_real: string
  fim_real: string
  qtd_itens: number
  observacoes: string
  sincronizado_em: string
}

export interface ResumoProducao {
  abertas: number
  execucao: number
  finalizadas: number
  pausadas: number
  canceladas: number
}

export interface RespostaOps {
  total: number
  resumo: ResumoProducao
  /** Carimbo da conferência mais recente no Bling. */
  ultima_sincronizacao: string
  /** Conferência mais antiga entre as OPs do espelho. */
  conferencia_mais_antiga: string
  /** Minutos desde a última conferência. null = nunca sincronizou. */
  idade_minutos: number | null
  ops: OrdemProducao[]
}

export interface ResultadoSincronizacao {
  ok: boolean
  lidas_do_bling: number
  criadas: number
  atualizadas: number
  inalteradas: number
  removidas: number
  sincronizado_em: string
}

export const producaoService = {
  /** Lê o espelho. Rápido, não toca no Bling. */
  async ops(de?: string, ate?: string): Promise<RespostaOps> {
    const p = new URLSearchParams()
    if (de) p.set('de', de)
    if (ate) p.set('ate', ate)
    const qs = p.toString()
    const res = await fetch(`${baseUrl}/backend/v1/producao/ops${qs ? '?' + qs : ''}`, {
      headers: { Authorization: pb.authStore.token },
    })
    if (res.status === 403) {
      throw new Error('Apenas administradores veem as ordens de produção.')
    }
    if (!res.ok) {
      throw new Error('Não foi possível carregar as ordens de produção.')
    }
    return (await res.json()) as RespostaOps
  },

  /**
   * Vai ao Bling agora e atualiza o espelho.
   * `completo` relê inclusive as finalizadas — mais lento, útil quando o
   * administrador desconfia do cache. Sem ele, a leitura normal.
   */
  async sincronizar(completo = false): Promise<ResultadoSincronizacao> {
    const res = await fetch(
      `${baseUrl}/backend/v1/producao/sincronizar${completo ? '?completo=1' : ''}`,
      { method: 'POST', headers: { Authorization: pb.authStore.token } },
    )
    const corpo = (await res.json().catch(() => ({}))) as {
      error?: string
      dica?: string
    } & Partial<ResultadoSincronizacao>
    if (!res.ok) {
      throw new Error(corpo.error || corpo.dica || 'Não foi possível sincronizar com o Bling.')
    }
    return corpo as ResultadoSincronizacao
  },
}

/** Rótulo curto do grupo, para chip e legenda. */
export const GRUPO_OP: Record<GrupoOp, { label: string; curto: string }> = {
  aberta: { label: 'Aberta', curto: 'aberta' },
  execucao: { label: 'Em execução', curto: 'produção' },
  finalizada: { label: 'Finalizada', curto: 'finalizada' },
  pausada: { label: 'Pausada', curto: 'pausada' },
  cancelada: { label: 'Cancelada', curto: 'cancelada' },
}

/**
 * Quão velho é o dado, em português curto.
 * A régua vem da frequência real do cron (4x ao dia, de 4 em 4 horas):
 * até 5 h é normal; passou disso, a verificação automática provavelmente
 * falhou ou o horário caiu num intervalo que não rodou.
 */
export function idadeDoDado(min: number | null): { texto: string; alerta: boolean } {
  if (min === null || min === undefined) return { texto: 'nunca sincronizado', alerta: true }
  if (min < 2) return { texto: 'agora mesmo', alerta: false }
  if (min < 60) return { texto: `há ${min} min`, alerta: false }
  const horas = Math.round(min / 60)
  // O cron roda de 4 em 4 horas: até 5 h é o normal entre duas verificações.
  if (horas <= 5) return { texto: `há ${horas} h`, alerta: false }
  if (horas < 24) return { texto: `há ${horas} h — verifique o Bling`, alerta: true }
  const dias = Math.round(horas / 24)
  return { texto: `há ${dias} dia(s) — verifique o Bling`, alerta: true }
}
