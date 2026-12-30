// Service orders API service
import pb from '@/lib/pocketbase/client'
import { empresaAtivaIdSincrono } from '@/lib/empresaAtiva'
import { comPrazo } from '@/lib/prazoRequisicao'
import type { ServiceOrder } from '@/types/database'

const EXPAND_FIELDS = 'client_id,equipment_id,equipment_ids,technician_id'

/**
 * FILTRO POR EMPRESA ATIVA (dono, 18/12/2026).
 *
 * PEDIDO: "ao selecionar a empresa (perferro, gf matri ou gf filiarl) todo o
 * rota muda, mostrando apenas as OS, OP, negociações e vendas daquela empresa
 * sem mostrar das outras."
 *
 * POR QUE AQUI, NO SERVIÇO, E NÃO EM CADA TELA:
 * a lista de OS é lida pelo Painel, pela Lista de Serviços, pela Agenda, pelo
 * histórico do equipamento e pelo cliente. Filtrar em cada tela significaria
 * cinco lugares para esquecer um — e o que esquece mostra OS da empresa errada.
 * No serviço, o recorte vale para todos de uma vez.
 *
 * POR QUE NÃO FILTRO A OS INDIVIDUAL (`getById`):
 * abrir `/servicos/:id` por link direto e pelo QR do equipamento tem de
 * continuar funcionando. Quem tem o link já tem o número da OS; esconder o
 * documento não protege nada e quebraria o trabalho do técnico em campo.
 *
 * REGISTRO SEM EMPRESA: some da lista. Foi por isso que a Fase 0 classificou os
 * órfãos ANTES de ligar este filtro — sumir dado é pior que mostrar dado na
 * empresa errada, e a classificação foi feita com o dono.
 */
function clausulaEmpresa(): string {
  const id = empresaAtivaIdSincrono()
  if (!id) return ''
  return `empresa_id = "${id}"`
}

/** Junta a condição da empresa com a condição própria da consulta. */
function comEmpresa(extra?: string): string {
  const emp = clausulaEmpresa()
  if (!emp) return extra || ''
  if (!extra) return emp
  return `(${emp}) && (${extra})`
}

/**
 * NOME DO TÉCNICO RESOLVIDO À PARTE (15/12/2026).
 *
 * RELATO DO DONO, com print: "Para o perfil de vendedor, as OS aparecem sem o
 * técnico que foi atribuído."
 *
 * CAUSA MEDIDA: o `technician_id` da OS está certo — conferi pela API com a
 * sessão do vendedor. O que faltava era o NOME: a tela pedia
 * `expand=technician_id` e o PocketBase só expande relação se quem pede puder
 * LER o registro relacionado. A regra de `users` é `admin || id = você`, então
 * para o vendedor o expand volta `null` e a tela escrevia "Não atribuído".
 *
 * POR QUE NÃO ABRIR `users`: ela guarda hash de senha, permissões e situação de
 * acesso. Aberta, qualquer logado leria as permissões dos colegas.
 *
 * A SOLUÇÃO: a rota `/backend/v1/equipe/nomes` devolve { id, name } de quem pode
 * receber OS. Busco uma vez por carga e preencho `expand.technician_id` com um
 * objeto mínimo que a tela já sabe ler — assim NENHUMA tela precisa mudar:
 * lista de OS, Painel, Agenda e detalhe continuam lendo o mesmo caminho.
 */

/** Cache em memória: o nome do colega não muda entre dois cliques. */
let cacheNomes: Record<string, string> | null = null
let cacheQuando = 0

export async function nomesDaEquipe(): Promise<Record<string, string>> {
  const agora = Date.now()
  // 5 minutos: tempo de vida suficiente para a tela, curto para refletir
  // técnico novo sem obrigar a recarregar a página.
  if (cacheNomes && agora - cacheQuando < 5 * 60 * 1000) return cacheNomes
  const mapa: Record<string, string> = {}
  try {
    const baseUrl = import.meta.env.VITE_POCKETBASE_URL || ''
    const corpo = await comPrazo(async (signal) => {
      const res = await fetch(`${baseUrl}/backend/v1/equipe/nomes`, {
        headers: { Authorization: pb.authStore.token },
        signal,
      })
      return res.ok ? res.json() : null
    })
    if (corpo) {
      for (const it of corpo.items || []) {
        if (it?.id) mapa[it.id] = String(it.name || '')
      }
      cacheNomes = mapa
      cacheQuando = agora
    }
  } catch {
    /* sem rede: a OS continua legível, só o nome do técnico fica sem resolver */
  }
  return mapa
}

/**
 * Preenche `expand.technician_id` quando o PocketBase não conseguiu expandir.
 *
 * Não sobrescreve expand que já veio: se o usuário PODE ler `users` (admin, ou
 * o próprio técnico logado), o dado do PocketBase é mais completo e manda.
 */
function comTecnicoResolvido<T extends ServiceOrder>(ordem: T, mapa: Record<string, string>): T {
  const id = (ordem as unknown as { technician_id?: string }).technician_id
  if (!id) return ordem
  const expand = (ordem.expand || {}) as Record<string, unknown>
  if (expand.technician_id) return ordem
  const nome = mapa[id]
  if (!nome) return ordem
  return {
    ...ordem,
    expand: {
      ...expand,
      // Objeto mínimo: só o que as telas leem é `name`.
      technician_id: { id, name: nome },
    },
  } as T
}

export const serviceOrdersService = {
  /**
   * Todas as OS da empresa ativa.
   *
   * `empresaId` pode ser passado pela tela para forçar um recorte; sem ele vale
   * a empresa ativa do seletor.
   */
  async getAll(
    empresaId?: string,
    { resolverTecnicos = true }: { resolverTecnicos?: boolean } = {},
  ): Promise<ServiceOrder[]> {
    const mapa = resolverTecnicos ? await nomesDaEquipe() : {}
    const id = empresaId !== undefined ? empresaId : empresaAtivaIdSincrono()
    const filtro = id ? `empresa_id = "${id}"` : ''
    const lista = await pb.collection('service_orders').getFullList<ServiceOrder>({
      ...(filtro ? { filter: filtro } : {}),
      expand: EXPAND_FIELDS,
      sort: '-scheduled_date,-created',
    })
    return lista.map((o) => comTecnicoResolvido(o, mapa))
  },

  /**
   * OS de um técnico — dentro da empresa ativa.
   *
   * O filtro do técnico vem do SERVIDOR quando quem chama não é admin; aqui o
   * recorte por empresa é somado a ele, nunca o substitui.
   */
  async getByTechnician(technicianId: string): Promise<ServiceOrder[]> {
    const mapa = await nomesDaEquipe()
    const lista = await pb.collection('service_orders').getFullList<ServiceOrder>({
      filter: comEmpresa(`technician_id = "${technicianId}"`),
      expand: EXPAND_FIELDS,
      sort: '-scheduled_date',
    })
    return lista.map((o) => comTecnicoResolvido(o, mapa))
  },

  /**
   * Histórico do equipamento — NÃO filtra por empresa, de propósito.
   *
   * O QR do aparelho é lido por quem está na frente dele, muitas vezes sem
   * sessão e sem escolher empresa. Esconder parte do histórico do mesmo
   * aparelho daria um documento incompleto sem ninguém entender por quê.
   */
  async getByEquipment(equipmentId: string): Promise<ServiceOrder[]> {
    const mapa = await nomesDaEquipe()
    const lista = await pb.collection('service_orders').getFullList<ServiceOrder>({
      filter: `equipment_id = "${equipmentId}" || equipment_ids ~ "${equipmentId}"`,
      expand: EXPAND_FIELDS,
      sort: '-scheduled_date',
    })
    return lista.map((o) => comTecnicoResolvido(o, mapa))
  },

  async getById(id: string, signal?: AbortSignal): Promise<ServiceOrder> {
    const mapa = signal ? {} : await nomesDaEquipe()
    const o = await pb.collection('service_orders').getOne<ServiceOrder>(id, {
      expand: EXPAND_FIELDS,
      signal,
    })
    return comTecnicoResolvido(o, mapa)
  },

  async isOrderNumberTaken(orderNumber: string): Promise<boolean> {
    const cleanNumber = orderNumber.trim()
    if (!cleanNumber) return false
    try {
      const existing = await pb
        .collection('service_orders')
        .getFirstListItem<ServiceOrder>(`order_number = "${cleanNumber.replace(/"/g, '\\"')}"`)
      return !!existing?.id
    } catch (err: unknown) {
      // 404 significa que não existe registro com este número, logo está livre
      const pbErr = err as { status?: number }
      if (pbErr?.status === 404) return false
      // Se for outro erro, lançamos para não silenciar falhas graves de rede/permissão
      throw err
    }
  },

  /**
   * Consulta se o técnico já tem OS no mesmo dia/horário (02/12/2026).
   *
   * O dono liberou mais de uma OS no mesmo horário do mesmo técnico, mas quer
   * VER a mensagem. Recusar com 400 não serve (recusar = não salvar), então a
   * checagem virou consulta: a tela pergunta antes e a pessoa decide.
   *
   * Falha de rede NUNCA impede de salvar: devolve sem conflito.
   */
  async checarConflito(params: {
    technicianId?: string
    date?: string
    time?: string
    ignorarId?: string
  }): Promise<{ conflito: boolean; mensagem: string; quantidade: number }> {
    try {
      if (!params.technicianId || !params.date || !params.time) {
        return { conflito: false, mensagem: '', quantidade: 0 }
      }
      const q = new URLSearchParams({
        technician_id: params.technicianId,
        date: params.date,
        time: params.time,
      })
      if (params.ignorarId) q.set('id', params.ignorarId)
      const resp = await fetch(`${pb.baseURL}/backend/v1/os/conflito?${q.toString()}`, {
        headers: { Authorization: pb.authStore.token },
      })
      if (!resp.ok) return { conflito: false, mensagem: '', quantidade: 0 }
      const data = await resp.json()
      return {
        conflito: !!data?.conflito,
        mensagem: String(data?.mensagem || ''),
        quantidade: Number(data?.quantidade || 0),
      }
    } catch {
      return { conflito: false, mensagem: '', quantidade: 0 }
    }
  },

  async generateOrderNumber(): Promise<string> {
    const year = new Date().getFullYear()
    // Tenta gerar um código aleatório no padrão OS-YYYY-XXXX garantindo que não colida
    for (let attempts = 0; attempts < 10; attempts++) {
      const candidate = `OS-${year}-${Math.floor(1000 + Math.random() * 9000)}`
      const taken = await this.isOrderNumberTaken(candidate)
      if (!taken) {
        return candidate
      }
    }
    // Fallback com timestamp caso haja muitas colisões
    return `OS-${year}-${Date.now().toString().slice(-4)}`
  },

  async create(data: Partial<ServiceOrder>): Promise<ServiceOrder> {
    const mapa = await nomesDaEquipe()
    /**
     * A OS NASCE COM A EMPRESA ATIVA (18/12/2026).
     *
     * Mesmo defeito dos clientes: o `beforeSend` não aplicava o `empresa_id` e o
     * registro nascia sem empresa, sumindo da lista filtrada. Aqui a empresa vai
     * explícita, e a escolha da tela (se veio) continua mandando.
     */
    let empresaId = data.empresa_id || ''
    if (!empresaId) {
      empresaId = empresaAtivaIdSincrono()
      if (!empresaId) {
        try {
          const { empresaAtivaId } = await import('@/lib/empresaAtiva')
          empresaId = await empresaAtivaId()
        } catch {
          empresaId = ''
        }
      }
    }
    const corpo = empresaId ? { ...data, empresa_id: empresaId } : data
    const o = await pb.collection('service_orders').create<ServiceOrder>(corpo, {
      expand: EXPAND_FIELDS,
    })
    return comTecnicoResolvido(o, mapa)
  },

  async update(id: string, data: Partial<ServiceOrder>, signal?: AbortSignal): Promise<ServiceOrder> {
    const mapa = signal ? {} : await nomesDaEquipe()
    const o = await pb.collection('service_orders').update<ServiceOrder>(id, data, {
      expand: EXPAND_FIELDS,
      signal,
      ...(data.status === 'canceled' ? { query: { movimentar_estoque: '1' } } : {}),
    })
    return comTecnicoResolvido(o, mapa)
  },

  async updateDate(id: string, newDate: string, newTime?: string | null): Promise<ServiceOrder> {
    const mapa = await nomesDaEquipe()
    const o = await pb.collection('service_orders').update<ServiceOrder>(
      id,
      {
        scheduled_date: newDate,
        ...(newTime !== undefined ? { scheduled_time: newTime ?? '' } : {}),
      },
      {
        expand: EXPAND_FIELDS,
      },
    )
    return comTecnicoResolvido(o, mapa)
  },

  async delete(id: string): Promise<boolean> {
    return await pb.collection('service_orders').delete(id)
  },
}
