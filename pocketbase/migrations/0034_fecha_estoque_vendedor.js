/// <reference path="../pb_data/types.d.ts" />

/**
 * 0034 — Fecha um vazamento achado no teste do perfil de vendedor.
 *
 * O QUE ACONTECEU
 * Criei um usuário `sales` (vendedor) e testei o que ele alcançava. Ele viu:
 *   - clientes (correto: vendedor precisa ver cliente)
 *   - negociações (correto)
 *   - **estoque** (ERRADO: 7 registros visíveis)
 *   - OS de todo mundo (ERRADO: 0 aqui só porque não havia OS no momento, mas
 *     a regra permitia)
 *
 * A CAUSA
 * `stock_items` tinha `listRule: "@request.auth.id != ''"` — qualquer usuário
 * logado lê o estoque inteiro, inclusive os valores de custo dos itens
 * relacionados. O técnico precisa ler (ele usa o estoque do veículo), o
 * vendedor não.
 *
 * A correção é a regra, não a tela: mesmo que alguém peça ao assistente ou
 * chame a API direto, a resposta vem vazia.
 *
 * Também vale para `service_orders`: a regra já limitava o técnico ao dele,
 * mas não previu o papel `sales`, que não deve ver OS de campo — só a OS que
 * nasceu de uma negociação dele. Por isso o vendedor não tem permissão de OS.
 */
migrate(
  (app) => {
    // ---------- stock_items ----------
    const stock = app.findCollectionByNameOrId('stock_items')
    // Técnico vê (usa no veículo). Admin vê. Quem tem permissão explícita vê.
    // Vendedor e qualquer outro papel: nada.
    stock.listRule =
      "@request.auth.id != '' && (@request.auth.role = 'admin' || @request.auth.role = 'technician' || @request.auth.permissions.stock.view = true)"
    stock.viewRule =
      "@request.auth.id != '' && (@request.auth.role = 'admin' || @request.auth.role = 'technician' || @request.auth.permissions.stock.view = true)"
    app.save(stock)

    // ---------- service_orders ----------
    // Inclui a permissão de ver OS (que já existia) e mantém o técnico restrito
    // às dele. O papel `sales` fica de fora por não ter `service_orders.view`.
    const os = app.findCollectionByNameOrId('service_orders')
    os.listRule =
      "@request.auth.id != '' && (@request.auth.role = 'admin' || @request.auth.role = 'technician' && technician_id = @request.auth.id || @request.auth.permissions.service_orders.view = true)"
    os.viewRule =
      "@request.auth.id != '' && (@request.auth.role = 'admin' || @request.auth.role = 'technician' && technician_id = @request.auth.id || @request.auth.permissions.service_orders.view = true)"
    app.save(os)

    // ---------- service_reports ----------
    // Relatório tem parecer técnico e foto: só admin, técnico da OS ou quem
    // pode ver OS.
    const rep = app.findCollectionByNameOrId('service_reports')
    rep.listRule =
      "@request.auth.id != '' && (@request.auth.role = 'admin' || @request.auth.permissions.service_orders.view = true)"
    rep.viewRule =
      "@request.auth.id != '' && (@request.auth.role = 'admin' || @request.auth.permissions.service_orders.view = true)"
    app.save(rep)
  },
  (app) => {
    // Volta as regras anteriores (qualquer usuário logado lê).
    for (const nome of ['stock_items', 'service_orders', 'service_reports']) {
      try {
        const col = app.findCollectionByNameOrId(nome)
        if (nome === 'service_orders') {
          col.listRule =
            "@request.auth.id != '' && (@request.auth.role = 'admin' || technician_id = @request.auth.id || @request.auth.permissions.service_orders.view = true)"
          col.viewRule = col.listRule
        } else {
          col.listRule = "@request.auth.id != ''"
          col.viewRule = "@request.auth.id != ''"
        }
        app.save(col)
      } catch (_) {}
    }
  },
)
