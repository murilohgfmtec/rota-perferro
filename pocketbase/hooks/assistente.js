/// <reference path="../pb_data/types.d.ts" />

/**
 * Chat do Assistente Rota dentro do sistema.
 *
 * O agente roda como o usuário logado (actAs: 'user' na migration 0019), então
 * cada ferramenta obedece as regras de acesso das coleções: um técnico não
 * alcança a OS de outro técnico, mesmo pedindo ao assistente.
 *
 * Rotas:
 *  POST /backend/v1/assistente/chat           — conversa (streaming SSE)
 *  GET  /backend/v1/assistente/conversas      — lista as conversas do usuário
 *  GET  /backend/v1/assistente/conversas/:id  — histórico de uma conversa
 *
 * A exclusão NÃO é feita pelo agente: ele só orienta. Assim um pedido mal
 * interpretado não apaga dado real sem o usuário clicar em confirmar na tela.
 */

const AGENT_SLUG = 'assistente-rota'

routerAdd(
  'POST',
  '/backend/v1/assistente/chat',
  (e) => {
    const body = e.requestInfo().body || {}
    const userId = e.auth?.id
    if (!userId) return e.unauthorizedError('auth required')
    if (!body.message || !String(body.message).trim()) {
      return e.badRequestError('message is required')
    }

    const conversationId = body.conversation_id || null
    const agent = $ai.agent(AGENT_SLUG)

    try {
      const conv = agent.getOrCreateConversation({
        user_id: userId,
        id: conversationId,
      })
      const iter = agent.chat({
        user_id: userId,
        conversation_id: conv.id,
        message: String(body.message),
        stream: true,
      })
      e.response.header().set('Content-Type', 'text/event-stream')
      e.response.header().set('Cache-Control', 'no-cache')
      e.response.header().set('X-Conversation-Id', conv.id)
      $response.stream(e, iter)
    } catch (err) {
      if (err instanceof SkipAiConfigError) {
        return e.json(503, { error: 'Assistente indisponível no momento.' })
      }
      if (err instanceof SkipAiAgentsError) {
        const status = err.status || 500
        return e.json(status, {
          error: status >= 500 ? 'Falha ao consultar o assistente.' : err.message,
        })
      }
      if (err instanceof SkipAiError) {
        const status = err.status || 502
        return e.json(status, {
          error: status >= 500 ? 'Assistente indisponível no momento.' : err.message,
        })
      }
      throw err
    }
  },
  $apis.requireAuth(),
)

routerAdd(
  'GET',
  '/backend/v1/assistente/conversas',
  (e) => {
    const userId = e.auth?.id
    if (!userId) return e.unauthorizedError('auth required')
    const list = $ai.agent(AGENT_SLUG).listConversations({ user_id: userId, limit: 30 })
    return e.json(200, { items: list })
  },
  $apis.requireAuth(),
)

routerAdd(
  'GET',
  '/backend/v1/assistente/conversas/{id}',
  (e) => {
    const userId = e.auth?.id
    if (!userId) return e.unauthorizedError('auth required')
    const id = e.request.pathValue('id')
    const messages = $ai.agent(AGENT_SLUG).listMessages({
      conversation_id: id,
      user_id: userId,
      limit: 100,
    })
    return e.json(200, { items: messages })
  },
  $apis.requireAuth(),
)
