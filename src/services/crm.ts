import pb from '@/lib/pocketbase/client'
import { empresaAtivaIdSincrono } from '@/lib/empresaAtiva'
import { comPrazo, PRAZO_GRAVACAO } from '@/lib/prazoRequisicao'

export interface FechamentoVenda {
  referencia_orcamento?: string
  criar_equipamentos?: boolean
  equipamentos_ids?: string[]
  novo_equipamento?: { nome: string; tipo?: string; marca?: string; modelo?: string; serie?: string; local?: string }
  usar_equipamentos_da_venda?: boolean
}

export interface DadosFechamentoVenda {
  referencia_orcamento: string
  produtos: Array<{ indice: number; nome: string; quantidade: number }>
  tem_servico: boolean
  equipamentos: Array<{ id: string; nome: string; codigo: string }>
  selecionados: string[]
}

export type EstadoPedidoVenda = 'aberto' | 'pendente' | 'atencao'

interface ConfirmacaoVenda {
  id: string
  etapa_id: string
  status: Negociacao['status']
  fluxo_confirmado: boolean
  pedido_bling: string
  pedido_estado: EstadoPedidoVenda
}

interface ResultadoMovimento {
  ok: boolean
  erro?: string
  exigeMotivo?: boolean
  incerto?: boolean
  confirmacao?: ConfirmacaoVenda
  envioBling?: Promise<unknown>
}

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

export interface EtapaFunil {
  id: string
  nome: string
  ordem: number
  cor: string
  probabilidade: number
  dias_alerta: number
  eh_ganho: boolean
  eh_perdido: boolean
  descricao: string
}

export interface Negociacao {
  id: string
  titulo: string
  client_id: string
  cliente: string
  etapa_id: string
  etapa: string
  responsavel_id: string
  responsavel: string
  valor: number
  status: 'aberta' | 'ganha' | 'perdida'
  tipo_servico: string
  contato_nome: string
  contato_telefone: string
  descricao: string
  previsao_fechamento: string
  ultima_interacao: string
  os_id: string
  pedido_bling: string
  motivo_perda_id: string
  motivo_perda: string
  motivo_perda_texto: string
  /** Revendedor/parceiro que trouxe o negócio (07/12/2026). */
  revendedor_id: string
  revendedor: string
  /**
   * Data em que o ORÇAMENTO foi gerado (15/12/2026).
   * Vem do orçamento da negociação, não dela própria: o cartão do funil conta
   * os dias a partir daqui. Vazio quando a negociação ainda não tem orçamento.
   */
  proposta_criada_em?: string
  /**
   * Tipo do negócio, calculado dos itens do orçamento (17/12/2026).
   *
   * O dono pediu "mostrar no card qual tipo de negociação é: só serviços,
   * revendas ou vendas de equipamentos". Não sai de `tipo_servico` (aquele é
   * preventiva/corretiva/laudo) e sim do que foi orçado: o `type` de cada item
   * no catálogo. Verbo no servidor, em crm_negociacoes.js.
   */
  /**
   * EMPRESA DA NEGOCIAÇÃO (18/12/2026).
   *
   * A rota passou a devolver este campo para a tela do funil poder filtrar.
   * Era o que faltava: sem ele, "só as negociações da empresa selecionada" não
   * tinha como ser feito — e o recorte não pode ser adivinhado pelo cliente.
   */
  empresa_id?: string
  tipo_negocio?:
    | 'servico'
    | 'equipamento'
    | 'revenda'
    | 'peca'
    | 'servico_peca'
    | 'servico_equipamento'
    | 'equipamento_peca'
    | 'nao_identificado'
    | 'sem_orcamento'
  /** Quantos itens de cada natureza o orçamento tem. */
  itens_servico?: number
  itens_produto?: number
  itens_peca?: number
  /** Número do orçamento mais novo, para o card citar. */
  proposta_numero?: string
  criado_por_nome: string
  created: string
  updated: string
}

export interface Revendedor {
  id: string
  nome: string
  razao_social: string
  cnpj: string
  telefone: string
  email: string
  cidade: string
  representante: string
  representante_telefone: string
  representante_email: string
  logo: string
  ativo: boolean
}

export interface DadosOrcamento {
  proposta: {
    id: string
    numero: string
    validade: string
    status: string
    condicoes: string
    observacoes: string
    /** 'revendedor' = duas logos; 'interno' = só Perferro. */
    modo: 'revendedor' | 'interno'
    total: number
  }
  cliente: {
    nome: string
    documento: string
    endereco: string
    cidade: string
    telefone: string
    email: string
  }
  revendedor: Revendedor | null
  /**
   * Contato da PESSOA com quem este orçamento foi combinado (15/12/2026).
   * Diferente do contato do cliente: o mesmo cliente trata cada negócio com
   * uma pessoa. Vazio = o PDF não mostra bloco de contato.
   */
  contato?: { nome: string; telefone: string }
  representante: { nome: string; telefone: string; email: string }
  /**
   * Emitente do documento — dados da Perferro (coleção `empresa`).
   *
   * Opcional porque orçamento salvo antes de 02/12/2026 não tem esse bloco; o
   * gerador de PDF omite o cabeçalho da empresa quando ele falta, em vez de
   * imprimir linha em branco. A rota `/crm/propostas/{id}/dados` passou a
   * devolver o campo nesta data — antes ele existia só no desenho do PDF e
   * ninguém preenchia, então o documento saía sem CNPJ.
   */
  emitente?: {
    razao_social: string
    nome_fantasia: string
    cnpj: string
    inscricao_estadual: string
    endereco: string
    numero: string
    complemento: string
    bairro: string
    cidade: string
    uf: string
    cep: string
    telefone: string
    whatsapp: string
    email: string
    site: string
    logo: string
    rodape_orcamento: string
  }
  negociacao: { id: string; titulo: string; tipo_servico: string }
  itens: Array<{
    descricao: string
    quantidade: number
    valor_unitario: number
    total: number
    foto: string
    /** Todas as fotos do cadastro do catálogo (o dono pediu as três). */
    fotos?: string[]
    especificacoes: string
    observacao: string
    catalog_item_id?: string
  }>
  anexos: Array<{ nome: string; url: string }>
}

export interface Interacao {
  id: string
  tipo: string
  texto: string
  autor_nome: string
  when: string
}

export interface DetalheNegociacao {
  negociacao: Negociacao & {
    responsavel: string
    motivo_perda: string
    criado_por_nome: string
    pedido_bling_status?: 'aguardando' | 'envio' | 'indeterminado' | 'erro' | 'criado'
  }
  etapa: {
    id: string
    nome: string
    cor: string
    dias_alerta: number
    eh_ganho: boolean
    eh_perdido: boolean
  }
  cliente: {
    id: string
    nome: string
    cidade: string
    documento: string
    telefone: string
    email: string
  }
  equipamentos: Array<{
    id: string
    code: string
    name: string
    type: string
    location_area: string
  }>
  interacoes: Interacao[]
  tarefas: Array<{
    id: string
    titulo: string
    tipo: string
    prazo: string
    concluida: boolean
    criado_por_nome: string
  }>
  os: { id: string; numero: string; data: string; hora: string; status: string } | null
  aviso?: string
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
  // Data que ficou GRAVADA — pode não ser a pedida, se a fila moveu a OS.
  data: string
  hora: string
  // Data que a pessoa pediu, para mostrar quanto a fila empurrou.
  data_pedida?: string
  status: string
  cliente: string
  equipamentos: string[]
  link: string
  // Recado da fila: "a data pedida não estava livre, a OS ficou em ...".
  aviso_data?: string
}

/**
 * Chamada autenticada ao backend.
 *
 * BUG (relatado pelo dono em 02/12/2026: "tentei apagar um PDF e não consegui"):
 * esta função aceitava SÓ a URL. Quem precisasse de outro método — o DELETE do
 * histórico — não tinha como passar `method`, e o `fetch` da exclusão saía como
 * GET. A rota de DELETE existe e responde corretamente; a requisição nunca
 * chegava nela. `GET /backend/v1/crm/propostas/{id}` sem rota registrada devolve
 * 404 e a tela mostrava "não foi possível apagar", sem dizer por quê.
 *
 * Agora a função repassa as opções do `fetch`, mantendo o Authorization: assim
 * qualquer método (DELETE, POST, PATCH) usa o mesmo caminho de autenticação.
 */
async function comAuth(url: string, init?: RequestInit): Promise<Response> {
  return fetch(url, {
    ...(init || {}),
    headers: { ...((init && init.headers) || {}), Authorization: pb.authStore.token },
  })
}

async function consultarCrm(caminho: string, prazo?: number) {
  return comPrazo(async (signal) => {
    const res = await comAuth(`${baseUrl}/backend/v1/crm/${caminho}`, { signal })
    const corpo = res.ok ? await res.json() : await res.json().catch(() => ({}))
    return { ok: res.ok, corpo }
  }, prazo)
}

async function gravarCrm(caminho: string, dados: unknown) {
  return comPrazo(async (signal) => {
    const res = await comAuth(`${baseUrl}/backend/v1/crm/${caminho}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(dados),
      signal,
    })
    if (res.status >= 500) throw new Error('Resposta do servidor indisponível.')
    const corpo = res.ok ? await res.json() : await res.json().catch(() => ({}))
    return { ok: res.ok, corpo, status: res.status }
  }, PRAZO_GRAVACAO)
}

function esperarConsultaDeVenda(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.resolve()
  return new Promise((resolve) => {
    function encerrar() {
      clearTimeout(timer)
      signal.removeEventListener('abort', encerrar)
      resolve()
    }
    const timer = setTimeout(encerrar, ms)
    signal.addEventListener('abort', encerrar, { once: true })
  })
}

async function lerConfirmacaoDeVenda(id: string, signal: AbortSignal) {
  const leitura = new AbortController()
  const interromper = () => leitura.abort()
  signal.addEventListener('abort', interromper, { once: true })
  const tempo = setTimeout(interromper, 3_000)
  try {
    if (signal.aborted) return null
    const res = await comAuth(
      `${baseUrl}/backend/v1/crm/negociacoes/${encodeURIComponent(id)}/confirmacao`,
      { signal: leitura.signal, cache: 'no-store' },
    )
    if ([401, 403, 404].includes(res.status)) return 'indisponivel'
    return res.ok ? await res.json() as ConfirmacaoVenda : null
  } catch {
    return null
  } finally {
    clearTimeout(tempo)
    signal.removeEventListener('abort', interromper)
  }
}

async function gravarEConfirmarVenda(
  id: string,
  etapaId: string,
  fechamento: FechamentoVenda,
  tela?: AbortSignal,
): Promise<ResultadoMovimento> {
  const controle = new AbortController()
  const interromper = () => controle.abort()
  tela?.addEventListener('abort', interromper, { once: true })
  const prazo = setTimeout(interromper, 20_000)
  const pendente: ResultadoMovimento = {
    ok: false,
    incerto: true,
    erro: 'A confirmação ainda não chegou. Confira a etapa no funil antes de tentar novamente.',
  }
  const identidade = pb.authStore.record?.id
  const observar = async () => {
    let intervalo = 500
    while (!controle.signal.aborted && pb.authStore.record?.id === identidade) {
      await esperarConsultaDeVenda(intervalo, controle.signal)
      if (controle.signal.aborted || pb.authStore.record?.id !== identidade) break
      const venda = await lerConfirmacaoDeVenda(id, controle.signal)
      if (venda === 'indisponivel') {
        await esperarConsultaDeVenda(20_000, controle.signal)
        break
      }
      if (venda?.id === id && venda.etapa_id === etapaId && venda.status === 'ganha' && venda.fluxo_confirmado) {
        return { ok: true, confirmacao: venda }
      }
      intervalo = Math.min(intervalo + 500, 2_500)
    }
    return pendente
  }
  try {
    if (tela?.aborted) return pendente
    // O POST começa uma única vez. Confirmar por leitura encerra a espera na
    // tela, mas não interrompe o envio ao Bling que está em curso no servidor.
    const gravacao = gravarCrm(`negociacoes/${encodeURIComponent(id)}/mover`, {
      etapa_id: etapaId,
      fechamento,
    }).then(({ ok, corpo, status }) => {
      if (ok && corpo.ok === true) return { ok: true }
      if ([408, 429].includes(status)) return null
      if (!ok) return { ok: false, erro: corpo.error || corpo.message || 'Não foi possível confirmar a venda.' }
      return null
    }).catch(() => null)
    const leitura = observar().then((resultado) =>
      resultado.ok ? { ...resultado, envioBling: gravacao } : resultado,
    )
    return await Promise.race([leitura, gravacao.then((resultado) => resultado ?? leitura)])
  } finally {
    clearTimeout(prazo)
    controle.abort()
    tela?.removeEventListener('abort', interromper)
  }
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
    | { ok: true; os: OsAgendada; aviso_data?: string }
    | { ok: false; erro: string; conflito?: ConflitoAgenda }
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
    return {
      ok: true,
      os: corpo.os as OsAgendada,
      aviso_data: (corpo.aviso_data as string) || '',
    }
  },

  async revendedores(): Promise<Revendedor[]> {
    const { ok, corpo } = await consultarCrm('revendedores')
    return ok ? corpo.revendedores || [] : []
  },

  /** Tudo que o orçamento em PDF precisa. */
  async dadosOrcamento(propostaId: string): Promise<DadosOrcamento> {
    const { ok, corpo } = await consultarCrm(`propostas/${propostaId}/dados`)
    if (!ok) throw new Error(corpo.error || 'Não foi possível abrir o orçamento.')
    return corpo as DadosOrcamento
  },

  /**
   * APAGA uma versão do histórico do orçamento (02/12/2026).
   *
   * Passa pela ROTA, não direto na coleção: assim a regra de quem pode apagar
   * fica num lugar só (admin ou quem criou o orçamento) e a exclusão é
   * registrada em log. DELETE direto na coleção dependeria da RLS, e a RLS de
   * `crm_propostas` hoje deixa o vendedor atualizar — apagar é outro assunto.
   */
  async excluirOrcamento(propostaId: string): Promise<void> {
    const res = await comAuth(`${baseUrl}/backend/v1/crm/propostas/${propostaId}`, {
      method: 'DELETE',
    })
    if (!res.ok) {
      /**
       * Mensagem com o STATUS.
       *
       * "Não foi possível apagar esta versão" não ajudou em nada quando a
       * exclusão falhou: não dava para saber se era permissão, sessão vencida
       * ou rota ausente. O status resolve isso em um olhar.
       */
      const corpo = await res.json().catch(() => ({}))
      const motivo = corpo && corpo.error ? corpo.error : 'erro ' + res.status
      throw new Error(`Não foi possível apagar (${res.status}): ${motivo}`)
    }
  },

  async salvarOrcamento(
    dados: {
      negociacao_id: string
      /** Código digitado pelo vendedor. Vazio = gera automático. */
      numero?: string
      itens: Array<{
        catalog_item_id?: string
        descricao: string
        quantidade: number
        valor_unitario: number
        observacao?: string
      }>
      revendedor_id?: string | null
      validade?: string
      condicoes?: string
      observacoes?: string
      representante_nome?: string
      representante_telefone?: string
      representante_email?: string
      /**
       * CONTATO DO CLIENTE NESTE ORÇAMENTO (dono, 15/12/2026).
       *
       * Nome e telefone de quem atende do lado do cliente — muitas vezes não é o
       * dono do estabelecimento. Fica no ORÇAMENTO, não no cadastro do cliente:
       * o mesmo cliente pode tratar cada negócio com uma pessoa diferente, e o
       * cadastro é do cliente, não do negócio.
       *
       * Opcional: vazio = o PDF não mostra bloco de contato nenhum.
       */
      contato_nome?: string
      contato_telefone?: string
    },
    propostaExistenteId?: string,
  ): Promise<{
    ok: boolean
    erro?: string
    incerto?: boolean
    confirmadoPorLeitura?: boolean
    id?: string
    numero?: string
    codigoDuplicado?: boolean
    /** true quando o servidor ATUALIZOU o orçamento único da negociação. */
    atualizado?: boolean
  }> {
    try {
      const { ok, corpo } = await gravarCrm('propostas', dados)
      if (!ok) {
        return {
          ok: false,
          erro: corpo.error || 'Não foi possível salvar.',
          codigoDuplicado: corpo.codigo_duplicado === true,
        }
      }
      if (corpo.proposta?.id) {
        return {
          ok: true,
          id: corpo.proposta.id,
          numero: corpo.proposta.numero,
          atualizado: corpo.atualizado === true,
        }
      }
    } catch {
      // Uma resposta perdida é compatível com uma gravação concluída.
    }

    try {
      const { ok, corpo } = await consultarCrm(
        `negociacoes/${dados.negociacao_id}/propostas`,
        10_000,
      )
      const propostas = corpo.propostas as Array<{ id: string; versao?: number }> | undefined
      const atual = propostas?.slice().sort((a, b) => (b.versao || 1) - (a.versao || 1))[0]
      if (ok && atual && (!propostaExistenteId || atual.id === propostaExistenteId)) {
        const registro = await comPrazo(
          (signal) => pb.collection('crm_propostas').getOne(atual.id, { signal }),
          10_000,
        )
        const { itens, ...campos } = dados
        const vistos = registro.itens as typeof itens | undefined
        const itensIguais =
          Array.isArray(vistos) &&
          vistos.length === itens.length &&
          itens.every((item, index) => {
            const salvo = vistos[index]
            return (
              salvo.descricao === item.descricao &&
              Number(salvo.quantidade) === item.quantidade &&
              Number(salvo.valor_unitario) === item.valor_unitario &&
              (salvo.catalog_item_id || '') === (item.catalog_item_id || '') &&
              (salvo.observacao || '') === (item.observacao || '')
            )
          })
        const camposIguais = Object.entries(campos).every(([campo, valor]) => {
          if (valor === undefined) return true
          const salvo = String(registro[campo] ?? '')
          return (campo === 'validade' ? salvo.slice(0, 10) : salvo) === String(valor ?? '')
        })
        if (itensIguais && camposIguais && registro.negociacao_id === dados.negociacao_id) {
          return {
            ok: true,
            id: registro.id,
            numero: String(registro.numero || ''),
            atualizado: !!propostaExistenteId,
            confirmadoPorLeitura: true,
          }
        }
      }
    } catch {
      // A leitura também pode falhar. Preserve o formulário e a incerteza.
    }
    return {
      ok: false,
      incerto: true,
      erro: 'Não foi possível confirmar o orçamento. Confira o registro antes de salvar novamente.',
    }
  },

  /** Dossiê completo de uma negociação. */
  async detalheNegociacao(id: string, prazo?: number): Promise<DetalheNegociacao> {
    const { ok, corpo } = await consultarCrm(`negociacoes/${id}`, prazo)
    if (!ok) throw new Error(corpo.error || 'Não foi possível abrir a negociação.')
    return corpo as DetalheNegociacao
  },

  /** Exclui uma tarefa. Só a própria ou admin. */
  async excluirTarefa(id: string): Promise<{ ok: boolean; erro?: string }> {
    const res = await fetch(`${baseUrl}/backend/v1/crm/tarefas/${id}`, {
      method: 'DELETE',
      headers: { Authorization: pb.authStore.token },
    })
    const corpo = await res.json().catch(() => ({}))
    if (!res.ok) return { ok: false, erro: corpo.error || 'Não foi possível apagar.' }
    return { ok: true }
  },

  /**
   * Exclui uma negociação.
   *
   * O servidor recusa quando existe OS ligada: a OS é serviço real, com técnico
   * marcado, e sem a negociação ela ficaria sem origem.
   */
  async excluirNegociacao(
    id: string,
  ): Promise<{ ok: boolean; erro?: string; osLigada?: boolean; osNumero?: string }> {
    const res = await fetch(`${baseUrl}/backend/v1/crm/negociacoes/${id}`, {
      method: 'DELETE',
      headers: { Authorization: pb.authStore.token },
    })
    const corpo = await res.json().catch(() => ({}))
    if (!res.ok) {
      return {
        ok: false,
        erro: corpo.error || 'Não foi possível apagar.',
        osLigada: corpo.os_ligada === true,
        osNumero: corpo.os_numero,
      }
    }
    return { ok: true }
  },

  /** Registra nota, ligação, e-mail ou visita no histórico. */
  async registrarInteracao(
    negociacaoId: string,
    texto: string,
    tipo = 'nota',
  ): Promise<{ ok: boolean; erro?: string; incerto?: boolean }> {
    try {
      const { ok, corpo } = await gravarCrm(`negociacoes/${negociacaoId}/interacao`, {
        texto,
        tipo,
      })
      return ok ? { ok: true } : { ok: false, erro: corpo.error || 'Não foi possível registrar.' }
    } catch {
      return {
        ok: false,
        incerto: true,
        erro: 'Não foi possível confirmar a anotação. Confira o histórico antes de registrar novamente.',
      }
    }
  },

  /** Etapas do funil, na ordem. */
  async etapas(): Promise<EtapaFunil[]> {
    const { ok, corpo } = await consultarCrm('etapas')
    if (!ok) throw new Error('Não foi possível carregar o funil.')
    return corpo.etapas || []
  },

  async motivosPerda(): Promise<Array<{ id: string; nome: string }>> {
    const { ok, corpo } = await consultarCrm('motivos-perda')
    return ok ? corpo.motivos || [] : []
  },

  /** Negociações. Vendedor recebe só as dele — o filtro é do servidor. */
  async negociacoes(filtros?: {
    status?: string
    etapa?: string
    q?: string
    /** Empresa ativa (id) — o servidor filtra por ela. */
    empresa?: string
  }): Promise<Negociacao[]> {
    const p = new URLSearchParams()
    if (filtros?.status) p.set('status', filtros.status)
    if (filtros?.etapa) p.set('etapa', filtros.etapa)
    if (filtros?.q) p.set('q', filtros.q)
    /**
     * EMPRESA ATIVA (dono, 18/12/2026): "aplique o filtro em todas as telas".
     *
     * Vai como PARÂMETRO e o servidor filtra — não é recorte de tela. Assim o
     * total do funil e as contagens por coluna já vêm da empresa certa.
     */
    if (filtros?.empresa) p.set('empresa', filtros.empresa)
    const { ok, corpo } = await consultarCrm(`negociacoes?${p.toString()}`)
    if (!ok) {
      throw new Error(corpo.error || 'Não foi possível carregar as negociações.')
    }
    return corpo.negociacoes || []
  },

  async criarNegociacao(dados: {
    titulo: string
    client_id: string
    valor?: number
    tipo_servico?: string
    origem_id?: string
    contato_nome?: string
    contato_telefone?: string
    descricao?: string
    previsao_fechamento?: string
    responsavel_id?: string
    /** Revendedor/parceiro do negócio (07/12/2026). Vazio = venda direta. */
    revendedor_id?: string
    /**
     * Empresa dona da negociação (R-03, 19/12/2026). Sem ela a negociação nasce
     * órfã e some do funil, que lista por `?empresa=`. A tela manda a empresa
     * ativa; o servidor recusa (400) se não vier e não conseguir deduzir.
     */
    empresa_id?: string
  }): Promise<{ ok: boolean; erro?: string; id?: string; incerto?: boolean }> {
    try {
      const { ok, corpo } = await gravarCrm('negociacoes', {
        ...dados,
        empresa_id: dados.empresa_id || empresaAtivaIdSincrono(),
      })
      if (!ok) return { ok: false, erro: corpo.error || 'Não foi possível criar.' }
      if (corpo.negociacao?.id) return { ok: true, id: corpo.negociacao.id }
    } catch {
      // Sem o ID de retorno, procurar pelo título não comprova a criação.
    }
    return {
      ok: false,
      incerto: true,
      erro: 'Não foi possível confirmar a criação. Confira o funil antes de tentar novamente.',
    }
  },

  async dadosFechamento(id: string): Promise<DadosFechamentoVenda> {
    const { ok, corpo } = await consultarCrm(`negociacoes/${encodeURIComponent(id)}/fechamento`, 15_000)
    if (!ok) throw new Error(corpo.error || corpo.message || 'Não foi possível preparar a venda.')
    if (!Array.isArray(corpo.produtos) || !Array.isArray(corpo.equipamentos) ||
        !Array.isArray(corpo.selecionados) || typeof corpo.tem_servico !== 'boolean' ||
        typeof corpo.referencia_orcamento !== 'string') {
      throw new Error('A resposta de fechamento da venda está incompleta.')
    }
    return corpo as DadosFechamentoVenda
  },

  /** Move de etapa. O histórico é registrado pelo servidor. */
  async moverNegociacao(
    id: string,
    etapaId: string,
    extra?: { motivo_perda_id?: string; motivo_perda_texto?: string; fechamento?: FechamentoVenda },
    tela?: AbortSignal,
  ): Promise<ResultadoMovimento> {
    if (extra?.fechamento) return gravarEConfirmarVenda(id, etapaId, extra.fechamento, tela)
    try {
      const { ok, corpo } = await gravarCrm(`negociacoes/${id}/mover`, {
        etapa_id: etapaId,
        ...extra,
      })
      if (ok && corpo.ok === true) return { ok: true }
      if (!ok) {
        return {
          ok: false,
          erro: corpo.error || 'Não foi possível mover.',
          exigeMotivo: corpo.exige_motivo === true,
        }
      }
    } catch {
      // A etapa pode ter sido gravada antes de a conexão falhar.
    }
    try {
      const atual = await crmService.detalheNegociacao(id, 10_000)
      if (atual.negociacao.id === id && atual.etapa.id === etapaId) {
        if (!extra?.motivo_perda_id && !extra?.motivo_perda_texto) return { ok: true }
        return {
          ok: false,
          incerto: true,
          erro: 'A etapa mudou. Confira o motivo da perda antes de tentar novamente.',
        }
      }
    } catch {
      // Resposta indisponível também na leitura de confirmação.
    }
    return {
      ok: false,
      incerto: true,
      erro: 'Não foi possível confirmar a mudança de etapa. Confira a negociação antes de tentar novamente.',
    }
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
