/// <reference path="../pb_data/types.d.ts" />

/**
 * 0026 — O agente passa a enxergar os pedidos do Bling.
 *
 * O agente de Skip só fala com COLEÇÕES, nunca com API externa. Então ele lê o
 * cache `bling_pedidos` (que o hook mantém sincronizado), não o Bling direto.
 * Isso é intencional:
 *  - respeita os limites do Bling (3 req/s, 120 mil/dia por conta);
 *  - o assistente responde mesmo se o Bling estiver fora do ar;
 *  - nenhum token do Bling chega perto do modelo.
 *
 * Também libera `create` em equipamentos: para criar a OS de um pedido de
 * cliente NOVO, o agente precisa cadastrar os equipamentos. Sem isso ele
 * conseguiria ler o pedido mas não montar a OS.
 *
 * Os tokens do Bling NÃO ficam em coleção: vivem nos secrets do sistema.
 */
migrate(
  (app) => {
    $ai.agents.putTools(app, 'assistente-rota', [
      { collection: 'bling_pedidos', perms: { list: true, read: true } },
      { collection: 'equipments', perms: { list: true, read: true, create: true } },
    ])
  },
  (app) => {
    // Remove só o que esta migration adicionou, devolvendo o estado anterior.
    $ai.agents.deleteTools(app, 'assistente-rota', ['bling_pedidos'])
    $ai.agents.putTools(app, 'assistente-rota', [
      { collection: 'equipments', perms: { list: true, read: true } },
    ])
  },
)
