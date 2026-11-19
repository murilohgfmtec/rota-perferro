import pb from '@/lib/pocketbase/client'
import { streamAgentChat, type DisplayMessage, type AgentMessage } from '@/lib/skipAi'

/**
 * Cliente do chat do Assistente Rota.
 *
 * O agente roda no backend (pocketbase/hooks/assistente.js), sempre como o
 * usuário logado — é o mesmo token desta sessão que vai no cabeçalho, então o
 * assistente enxerga exatamente o que o usuário enxerga no app.
 */

const baseUrl = import.meta.env.VITE_POCKETBASE_URL || ''

export interface ChatResult {
  conversation_id: string
  message_id: string
  content: string
}

export const assistenteService = {
  /**
   * Envia a mensagem e devolve o texto conforme chega (streaming).
   * `onChunk` recebe (pedaço, textoAcumulado) para a tela ir escrevendo.
   */
  async enviar(params: {
    message: string
    conversationId?: string | null
    /** 'assistente-rota' (campo) ou 'assistente-comercial' (vendas). */
    agent?: string
    onChunk?: (pedaco: string, acumulado: string) => void
    onToolCall?: (nome: string) => void
    signal?: AbortSignal
  }): Promise<ChatResult> {
    const { message, conversationId, agent, onChunk, onToolCall, signal } = params

    const res = await fetch(`${baseUrl}/backend/v1/assistente/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: pb.authStore.token,
      },
      body: JSON.stringify({
        message,
        conversation_id: conversationId || null,
        agent: agent || 'assistente-rota',
      }),
      signal,
    })

    if (res.status === 401) {
      throw new Error('Sua sessão expirou. Entre novamente para falar com o assistente.')
    }

    const result = await streamAgentChat(res, {
      onChunk,
      onToolCallStart: ({ name }) => onToolCall?.(name),
      signal,
    })

    return {
      conversation_id: result.conversation_id,
      message_id: result.message_id,
      content: result.content,
    }
  },

  async listarConversas(
    agent?: string,
  ): Promise<Array<{ id: string; title?: string; updated?: string }>> {
    const res = await fetch(
      `${baseUrl}/backend/v1/assistente/conversas?agent=${encodeURIComponent(agent || 'assistente-rota')}`,
      { headers: { Authorization: pb.authStore.token } },
    )
    if (!res.ok) return []
    const data = await res.json()
    return Array.isArray(data.items) ? data.items : []
  },

  /** Histórico de uma conversa, já filtrado para o que a tela mostra. */
  async historico(conversationId: string, agent?: string): Promise<DisplayMessage[]> {
    const res = await fetch(
      `${baseUrl}/backend/v1/assistente/conversas/${encodeURIComponent(conversationId)}?agent=${encodeURIComponent(agent || 'assistente-rota')}`,
      { headers: { Authorization: pb.authStore.token } },
    )
    if (!res.ok) return []
    const data = await res.json()
    const items: AgentMessage[] = Array.isArray(data.items) ? data.items : []
    return items
      .filter((m) => m.role === 'user' || (m.role === 'assistant' && m.content))
      .map((m) => ({
        id: m.id,
        role: m.role === 'user' ? 'user' : 'assistant',
        content: m.content,
        created: m.created,
      }))
  },
}
