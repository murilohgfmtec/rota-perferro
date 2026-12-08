/**
 * Ordens de produção do Bling, para o painel do Rota.
 *
 * O calendário NÃO chama o Bling: ele lê o espelho `bling_ops` pela rota
 * `/producao/ops`. O Bling é consultado de três jeitos:
 *  - automaticamente 4x ao dia (07h, 11h, 15h e 19h), pelo cron do backend;
 *  - sob demanda, quando o administrador aperta "Verificar agora";
 *  - em `detalhes()`, que busca modelo/descrição/observações de poucas ordens
 *    por vez — a listagem do Bling não traz esses campos, só o detalhe.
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
  /**
   * Campos do DETALHE do Bling (08/12/2026). A listagem não os traz; eles são
   * buscados por `detalhes()` e ficam vazios enquanto não forem buscados.
   *  - `modelo`: nome do produto da OP (o "modelo": CP1500, CP2800...)
   *  - `modelo_codigo`: código/SKU do produto
   *  - `modelo_descricao`: descrição complementar do item
   */
  modelo: string
  modelo_codigo: string
  modelo_descricao: string
  detalhe_em: string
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
  /** Quantas ordens ainda não tiveram o detalhe (modelo/observação) buscado. */
  sem_detalhe: number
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

export interface ResultadoDetalhes {
  ok: boolean
  na_fila: number
  buscadas: number
  com_modelo: number
  com_observacao: number
  detalhe_em: string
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

  /**
   * Completa modelo/descrição/observações das ordens ABERTAS e EM EXECUÇÃO.
   *
   * Uma requisição por ordem no Bling (a listagem não traz esses dados), por
   * isso é em lote pequeno e com cache de 6 h do lado do servidor. Chamado
   * quando o painel abre e quando o administrador pede.
   */
  async detalhes(limite = 12): Promise<ResultadoDetalhes> {
    const res = await fetch(`${baseUrl}/backend/v1/producao/detalhes?limite=${limite}`, {
      method: 'POST',
      headers: { Authorization: pb.authStore.token },
    })
    const corpo = (await res.json().catch(() => ({}))) as {
      error?: string
    } & Partial<ResultadoDetalhes>
    if (!res.ok) {
      throw new Error(corpo.error || 'Não foi possível buscar os detalhes das ordens.')
    }
    return corpo as ResultadoDetalhes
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
 *
 * O padrão da Perferro é "CLIENTE: NOME" seguido de "N° DE SÉRIE: XXX" — isso
 * já é mostrado nos campos próprios (cliente), então repetir na observação só
 * gasta linha. O que sobra é a informação de verdade ("boca reduzida",
 * "Exaustor 60cm") e é isso que aparece.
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
