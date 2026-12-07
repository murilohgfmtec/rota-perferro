/**
 * Ordens de produção do Bling, para o painel do Rota.
 *
 * O calendário NÃO chama o Bling: ele lê o espelho `bling_ops` pela rota
 * `/producao/ops`. O Bling só é consultado em `sincronizar()`, que roda quando
 * o administrador abre o painel ou aperta "Atualizar".
 *
 * Por que essa separação: desenhar um mês inteiro chamando o Bling gastaria a
 * cota da conta (3 req/s, 120 mil/dia) a cada troca de mês, por cada usuário.
 * O espelho responde em milissegundos e continua funcionando com o Bling fora
 * do ar — que é justamente quando alguém quer olhar a produção.
 */
import { pb } from '@/lib/pocketbase/client'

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
  ultima_sincronizacao: string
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
   * Vai ao Bling e atualiza o espelho.
   * `completo` relê até as finalizadas — mais lento, use quando desconfiar do
   * cache. Sem ele, só as abertas são visitadas.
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
