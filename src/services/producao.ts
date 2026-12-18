/**
 * Ordens de produção, para o painel do Rota.
 *
 * DUAS ORIGENS, UM PAINEL (08/12/2026)
 *  - `bling`: espelho do Bling, só leitura. A sincronização é a dona do dado.
 *  - `rota` : OP criada aqui (manual ou pela venda de instalação). É a única
 *             que a tela pode editar e apagar — editar o espelho seria mentira,
 *             porque a próxima verificação do Bling sobrescreve.
 *
 * O calendário NÃO chama o Bling: lê o espelho. O Bling é consultado pelo cron
 * (4x ao dia), pelo botão "Verificar agora" e pelo detalhe em lote pequeno.
 */
import pb from '@/lib/pocketbase/client'

const baseUrl = import.meta.env.VITE_POCKETBASE_URL || ''

/** Grupos do painel. É o vocabulário do pedido do dono. */
export type GrupoOp = 'aberta' | 'execucao' | 'finalizada' | 'pausada' | 'cancelada'

/** De onde a ordem veio. Muda o que a tela pode fazer com ela. */
export type OrigemOp = 'bling' | 'rota'

export interface OrdemProducao {
  id: string
  origem: OrigemOp
  /** Só OP do Rota pode ser editada/apagada pela tela. */
  editavel: boolean
  bling_id: string
  /** Número quando numérico (Bling); 0 nas do Rota. */
  numero: number
  /** Rótulo do número: `1234` no Bling, `OP-0001` no Rota. */
  numero_label: string
  situacao: string
  grupo: GrupoOp
  responsavel: string
  cliente: string
  data: string
  prev_inicio: string
  prev_fim: string
  ini_real: string
  fim_real: string
  qtd_itens: number
  observacoes: string
  modelo: string
  modelo_codigo: string
  modelo_descricao: string
  detalhe_em: string
  sincronizado_em: string
  /** Dias previstos de fabricação (só OP do Rota). */
  dias?: number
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
  conferencia_mais_antiga: string
  idade_minutos: number | null
  sem_detalhe: number
  ops: OrdemProducao[]
}

/** Indicadores de tempo de produção — recalculados a cada leitura. */
export interface MediaProducao {
  amostra: number
  media_dias: number | null
  mediana_dias: number | null
  rota: { amostra: number; media_dias: number | null }
  bling: { amostra: number; media_dias: number | null }
  abertas_atrasadas: number
  por_responsavel: Array<{ nome: string; media: number; qtd: number }>
  por_mes: Array<{ mes: string; media: number; qtd: number }>
  calculado_em: string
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

export interface ResultadoDetalhes {
  ok: boolean
  buscadas: number
  com_modelo: number
  com_observacao: number
  ainda_sem_detalhe: number
  concluido?: boolean
  ultimo_erro?: string
}

export interface DadosNovaOrdem {
  modelo: string
  descricao: string
  observacoes?: string
  responsavel?: string
  qtd?: number
  dias?: number
  prev_inicio?: string
  client_id?: string
  negociacao_id?: string
}

async function erro(res: Response, padrao: string): Promise<Error> {
  const corpo = (await res.json().catch(() => ({}))) as { error?: string }
  return new Error(corpo.error || padrao)
}

export const producaoService = {
  /** Lê o espelho + as OP do Rota. Rápido, não toca no Bling. */
  async ops(de?: string, ate?: string, empresa?: string): Promise<RespostaOps> {
    const p = new URLSearchParams()
    if (de) p.set('de', de)
    if (ate) p.set('ate', ate)
    /**
     * FILTRO POR EMPRESA (dono, 18/12/2026): "aplique o filtro em todas as telas".
     *
     * REGRA DO DONO: só o Bling da Perferro gera OP. Medido: 107 OP, todas na
     * Perferro. Então nas GF o painel vem vazio — e é o correto. A tela mostra
     * um aviso explicando isso, em vez de esconder o painel e parecer quebrado.
     */
    if (empresa) p.set('empresa', empresa)
    const qs = p.toString()
    const res = await fetch(`${baseUrl}/backend/v1/producao/ops${qs ? '?' + qs : ''}`, {
      headers: { Authorization: pb.authStore.token },
    })
    if (res.status === 403) throw new Error('Apenas administradores veem as ordens de produção.')
    if (!res.ok) throw new Error('Não foi possível carregar as ordens de produção.')
    return (await res.json()) as RespostaOps
  },

  /** Tempo médio de produção, calculado na hora pelo servidor. */
  async media(): Promise<MediaProducao> {
    const res = await fetch(`${baseUrl}/backend/v1/producao/media`, {
      headers: { Authorization: pb.authStore.token },
    })
    if (!res.ok) throw await erro(res, 'Não foi possível calcular o tempo de produção.')
    return (await res.json()) as MediaProducao
  },

  /** Vai ao Bling agora e atualiza o espelho. */
  async sincronizar(completo = false): Promise<ResultadoSincronizacao> {
    const res = await fetch(
      `${baseUrl}/backend/v1/producao/sincronizar${completo ? '?completo=1' : ''}`,
      { method: 'POST', headers: { Authorization: pb.authStore.token } },
    )
    if (!res.ok) throw await erro(res, 'Não foi possível sincronizar com o Bling.')
    return (await res.json()) as ResultadoSincronizacao
  },

  /**
   * Completa modelo/descrição/observações das ordens do Bling.
   * Uma ordem por chamada (o servidor não espera entre elas) — a tela chama
   * algumas vezes em sequência.
   */
  async detalhes(limite = 1): Promise<ResultadoDetalhes> {
    const res = await fetch(`${baseUrl}/backend/v1/producao/detalhes?lote=${limite}`, {
      method: 'POST',
      headers: { Authorization: pb.authStore.token },
    })
    if (!res.ok) throw await erro(res, 'Não foi possível buscar os detalhes das ordens.')
    return (await res.json()) as ResultadoDetalhes
  },

  // ---------- CRUD das OP do Rota ----------

  async criar(dados: DadosNovaOrdem): Promise<{
    ordem: { id: string; numero: string; prev_inicio: string; prev_fim: string; dias: number }
  }> {
    const res = await fetch(`${baseUrl}/backend/v1/producao/ordem`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: pb.authStore.token },
      body: JSON.stringify(dados),
    })
    if (!res.ok) throw await erro(res, 'Não foi possível criar a ordem de produção.')
    return res.json()
  },

  async editar(id: string, dados: Partial<DadosNovaOrdem> & { status?: string }): Promise<void> {
    const res = await fetch(`${baseUrl}/backend/v1/producao/ordem/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: pb.authStore.token },
      body: JSON.stringify(dados),
    })
    if (!res.ok) throw await erro(res, 'Não foi possível salvar a ordem de produção.')
  },

  async apagar(id: string): Promise<void> {
    const res = await fetch(`${baseUrl}/backend/v1/producao/ordem/${id}`, {
      method: 'DELETE',
      headers: { Authorization: pb.authStore.token },
    })
    if (!res.ok) throw await erro(res, 'Não foi possível apagar a ordem de produção.')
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
 * A régua vem da frequência do cron (4x ao dia): até 5 h é normal.
 */
export function idadeDoDado(min: number | null): { texto: string; alerta: boolean } {
  if (min === null || min === undefined) return { texto: 'nunca sincronizado', alerta: true }
  if (min < 2) return { texto: 'agora mesmo', alerta: false }
  if (min < 60) return { texto: `há ${min} min`, alerta: false }
  const horas = Math.round(min / 60)
  if (horas <= 5) return { texto: `há ${horas} h`, alerta: false }
  if (horas < 24) return { texto: `há ${horas} h — verifique o Bling`, alerta: true }
  const dias = Math.round(horas / 24)
  return { texto: `há ${dias} dia(s) — verifique o Bling`, alerta: true }
}

/** Data BR curta a partir de YYYY-MM-DD. '' quando não há data. */
export function dataBr(iso: string): string {
  if (!iso || iso.length < 10) return ''
  const p = iso.slice(0, 10).split('-')
  if (p.length !== 3) return ''
  return `${p[2]}/${p[1]}`
}

/**
 * Limpa a observação crua do Bling para exibição.
 * O padrão da Perferro é "CLIENTE: NOME" + "N° DE SÉRIE: XXX", que já aparecem
 * nos campos próprios. O que sobra é a informação real.
 */
export function observacaoUtil(obs: string): string {
  if (!obs) return ''
  const linhas = obs.split('\n')
  const restantes: string[] = []
  for (let i = 0; i < linhas.length; i++) {
    const l = linhas[i].trim()
    if (!l) continue
    const baixa = l.toLowerCase()
    if (baixa.indexOf('cliente:') === 0) continue
    if (baixa.indexOf('n° de série') === 0 || baixa.indexOf('nº de série') === 0) continue
    if (baixa.indexOf('numero de serie') === 0 || baixa.indexOf('número de série') === 0) continue
    restantes.push(l)
  }
  return restantes.join(' · ').trim()
}

/** "2,4 dias" — com vírgula decimal, que é como se lê em português. */
export function diasTexto(v: number | null): string {
  if (v === null || v === undefined) return '—'
  return v.toFixed(1).replace('.', ',')
}
