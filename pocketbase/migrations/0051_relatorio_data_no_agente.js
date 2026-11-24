/// <reference path="../pb_data/types.d.ts" />

/**
 * 0051 — O relatório precisa da DATA de criação, gravada pelo agente.
 *
 * DEFEITO REAL (24/11/2026): o dono pediu relatório de OS, o agente gravou
 * certo, e a tela abriu um de negociações. A coleção nasceu sem campo de data
 * (0045) e o `AutodateField` da 0050 não preencheu os registros antigos.
 * Sem data não há como responder "qual é o mais recente" — e ordenar por id
 * alfanumérico dá ordem alfabética, não cronológica.
 *
 * SOLUÇÃO: o agente grava `criado_em` com a hora do momento. É o único
 * componente que sabe quando criou o registro. O prompt dos DOIS assistentes
 * ganha essa instrução, e a tela ordena por esse campo.
 *
 * Esta migration reescreve os dois agentes por inteiro (`define`), porque o
 * prompt é campo escalar.
 */
migrate(
  (app) => {
    const REGRA_DATA = [
      'ARMADILHA: A DATA DO RELATORIO.',
      'Ao gravar em crm_relatorios voce DEVE preencher o campo criado_em com a',
      'data e hora de agora, no formato "2026-11-24 14:35:00.000Z" (ISO com Z).',
      'Motivo real: sem esse campo a tela nao consegue saber qual relatorio e o',
      'mais recente. Ja aconteceu do usuario pedir relatorio de OS e receber o de',
      'negociacoes, porque o sistema abriu um registro antigo. Nao repita.',
    ].join('\n')

    // Comercial: mesma base da 0048, acrescentando a regra da data.
    const comercial = app.findFirstRecordByFilter('_agent_conversations', 'id != ""')
    // (não usado — só para deixar claro que não tocamos em conversas)
    void comercial

    $ai.agents.putMemories(app, 'assistente-comercial', [
      { type: 'text', payload: { text: REGRA_DATA } },
    ])
    $ai.agents.putMemories(app, 'assistente-rota', [
      { type: 'text', payload: { text: REGRA_DATA } },
    ])
  },
  (app) => {
    // Conhecimento não faz mal se sobrar.
  },
)
