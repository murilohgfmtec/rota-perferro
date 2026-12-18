/**
 * CONSERTO INTERNO — serviço do funil de bancada (15/12/2026).
 *
 * É uma coleção própria (`consertos`), não `crm_negociacoes`: o conserto é uma
 * ordem de serviço de bancada — o aparelho entra na empresa, fica parado e sai.
 * A venda comercial tem outra vida (funil, proposta, Bling), e misturar faria o
 * funil contar conserto como venda.
 *
 * O dono pediu, porém, que a VISUALIZAÇÃO fique no funil comercial. Isso é
 * resolvido na tela: `ComercialFunil.tsx` ganha o seletor "Consertos".
 *
 * Sem ligação com o Bling — decisão explícita do dono.
 */
import pb from '@/lib/pocketbase/client'

const baseUrl = import.meta.env.VITE_POCKETBASE_URL || ''
/** As cinco etapas pedidas pelo dono. A ordem é a do fluxo. */
export type EtapaConserto =
  | 'em_avaliacao'
  | 'avaliacao_finalizada'
  | 'pronto_retirada'
  | 'concerto_finalizado'
  | 'sem_concerto'

/**
 * Quem vê a coluna.
 *
 * Está repetido aqui e no servidor DE PROPÓSITO: o servidor é a regra (a coleção
 * tem `listRule`), e esta cópia é só para a tela montar as colunas certas sem
 * esperar a resposta. Se divergirem, o servidor ganha — nunca o contrário.
 */
export interface EtapaConsertoDef {
  chave: EtapaConserto
  nome: string
  ordem: number
  cor: 'sky' | 'amber' | 'emerald' | 'slate' | 'rose'
  descricao: string
  visivel_para: 'todos' | 'admin'
  rotulo_acao: string
}

export const ETAPAS_CONSERTO: EtapaConsertoDef[] = [
  {
    chave: 'em_avaliacao',
    nome: 'Em avaliação',
    ordem: 1,
    cor: 'sky',
    descricao: 'O técnico está avaliando o aparelho.',
    visivel_para: 'todos',
    rotulo_acao: '',
  },
  {
    chave: 'avaliacao_finalizada',
    nome: 'Avaliação finalizada',
    ordem: 2,
    cor: 'amber',
    descricao: 'Orçamento pronto. O vendedor envia ao cliente.',
    visivel_para: 'todos',
    rotulo_acao: 'Finalizar avaliação',
  },
  {
    chave: 'pronto_retirada',
    nome: 'Pronto para retirada',
    ordem: 3,
    cor: 'emerald',
    descricao: 'Consertado e montado. O cliente pode buscar.',
    visivel_para: 'todos',
    rotulo_acao: 'Aprovado — consertar',
  },
  {
    chave: 'concerto_finalizado',
    nome: 'Concerto finalizado',
    ordem: 4,
    cor: 'slate',
    descricao: 'Conserto feito e aparelho entregue ao cliente.',
    visivel_para: 'admin',
    rotulo_acao: 'Entregue ao cliente',
  },
  {
    chave: 'sem_concerto',
    nome: 'Sem concerto',
    ordem: 5,
    cor: 'rose',
    descricao: 'Não tem reparo. O aparelho volta ou é descartado.',
    visivel_para: 'admin',
    rotulo_acao: 'Sem conserto',
  },
]

/** Cor de cada etapa — mesma paleta das OS (nada de cor nova inventada). */
export const COR_ETAPA_CONSERTO: Record<
  EtapaConsertoDef['cor'],
  { chip: string; dot: string; borda: string }
> = {
  sky: {
    chip: 'bg-sky-500/15 border-sky-500/40 text-sky-200',
    dot: 'bg-sky-400',
    borda: 'border-sky-500/40',
  },
  amber: {
    chip: 'bg-amber-500/15 border-amber-500/40 text-amber-200',
    dot: 'bg-amber-400',
    borda: 'border-amber-500/40',
  },
  emerald: {
    chip: 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200',
    dot: 'bg-emerald-400',
    borda: 'border-emerald-500/40',
  },
  slate: {
    chip: 'bg-slate-600/25 border-slate-500/50 text-slate-200',
    dot: 'bg-slate-400',
    borda: 'border-slate-500/50',
  },
  rose: {
    chip: 'bg-rose-500/15 border-rose-500/40 text-rose-200',
    dot: 'bg-rose-400',
    borda: 'border-rose-500/40',
  },
}

export interface Conserto {
  id: string
  numero: string
  status: EtapaConserto
  cliente: string
  cliente_telefone: string
  equipamento: string
  marca_modelo: string
  /** Empresa que emite o relatório (18/12/2026) — define o CNPJ do papel. */
  empresa_id?: string
  numero_serie: string
  problema_cliente: string
  relato_recebimento: string
  diagnostico: string
  servicos_realizados: string
  pecas_utilizadas: string
  valor: number
  motivo_sem_concerto: string
  tecnico: string
  tecnico_id: string
  criado_por_nome: string
  entrada_em: string
  avaliado_em: string
  aprovado_em: string
  entregue_em: string
  fotos_antes: string[]
  fotos_depois: string[]
}

export interface RespostaConsertos {
  itens: Conserto[]
  por_etapa: Record<string, number>
  pode: boolean
  total?: number
}

/** Um aviso: o conserto que está esperando esta pessoa numa etapa. */
export interface AvisoConserto {
  id: string
  numero: string
  equipamento: string
  cliente: string
  valor: number
  entrada_em: string
  avaliado_em: string
  etapa: EtapaConserto
}

export interface RespostaAvisos {
  papel: string
  etapa: string
  total: number
  itens: AvisoConserto[]
}

export interface DadosAbertura {
  client_id: string
  cliente_nome?: string
  cliente_telefone?: string
  equipamento: string
  marca_modelo?: string
  numero_serie?: string
  problema_cliente?: string
  tecnico_id?: string
  tecnico_nome?: string
}

export const consertosService = {
  /** Tudo o que o funil precisa numa chamada, com os nomes já resolvidos. */
  async lista(empresa?: string): Promise<RespostaConsertos> {
    const qs = empresa ? `?empresa=${encodeURIComponent(empresa)}` : ''
    const res = await fetch(`${baseUrl}/backend/v1/consertos/lista${qs}`, {
      headers: { Authorization: pb.authStore.token },
    })
    if (!res.ok) {
      if (res.status === 403) return { itens: [], por_etapa: {}, pode: false }
      throw new Error('Não foi possível carregar os consertos.')
    }
    return (await res.json()) as RespostaConsertos
  },
  /**
   * QUANTOS AVISOS ESTA PESSOA TEM — é o número do contador.
   *
   * "Novo" = o conserto está na etapa que interessa ao papel dela (o admin: em
   * avaliação; o vendedor: avaliação finalizada) E ela ainda não abriu.
   *
   * Falha de rede devolve zero em vez de estourar: o contador é um aviso, não
   * pode derrubar o funil de vendas que está aberto.
   */
  async avisos(empresa?: string): Promise<RespostaAvisos> {
    try {
      const qs = empresa ? `?empresa=${encodeURIComponent(empresa)}` : ''
      const res = await fetch(`${baseUrl}/backend/v1/consertos/avisos${qs}`, {
        headers: { Authorization: pb.authStore.token },
      })
      if (!res.ok) return { papel: '', etapa: '', total: 0, itens: [] }
      return (await res.json()) as RespostaAvisos
    } catch {
      return { papel: '', etapa: '', total: 0, itens: [] }
    }
  },

  /**
   * MARCA COMO VISTO — chamado ao abrir o conserto.
   *
   * É o que faz o contador baixar. Falha em silêncio: se não marcar, o número
   * continua lá, o que é melhor que um erro na cara de quem só abriu um cartão.
   */
  async marcarVisto(consertoId: string, etapa?: EtapaConserto): Promise<void> {
    try {
      await fetch(`${baseUrl}/backend/v1/consertos/visto`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: pb.authStore.token },
        body: JSON.stringify({ conserto_id: consertoId, etapa }),
      })
    } catch {
      /* o contador tenta de novo na próxima abertura */
    }
  },

  async criar(dados: DadosAbertura): Promise<Conserto> {
    return await pb.collection('consertos').create<Conserto>({
      ...dados,
      status: 'em_avaliacao',
    })
  },

  /** Mudança de etapa. As validações (valor, diagnóstico, motivo) são do servidor. */
  async mover(id: string, status: EtapaConserto, extras?: Record<string, unknown>): Promise<void> {
    await pb.collection('consertos').update(id, { status, ...(extras || {}) })
  },

  async atualizar(id: string, dados: Record<string, unknown>): Promise<void> {
    await pb.collection('consertos').update(id, dados)
  },

  async apagar(id: string): Promise<void> {
    await pb.collection('consertos').delete(id)
  },

  /** URL da foto: o PocketBase serve o arquivo da coleção. */
  urlFoto(c: Conserto, campo: 'fotos_antes' | 'fotos_depois', arquivo: string): string {
    return `${pb.baseURL}/api/files/consertos/${c.id}/${arquivo}`
  },
}

/** Dias parados desde a entrada (ou desde que foi enviado ao cliente). */
export function diasDesde(iso: string): number {
  if (!iso) return 0
  const d = new Date(iso.replace(' ', 'T'))
  if (isNaN(d.getTime())) return 0
  return Math.floor((Date.now() - d.getTime()) / 86400000)
}
