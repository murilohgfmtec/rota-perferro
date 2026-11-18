/// <reference path="../pb_data/types.d.ts" />

/**
 * 0021 — Fecha as regras de acesso abertas.
 *
 * Achados na auditoria de 18/11/2026. Nenhum dado é alterado aqui: só regra.
 *
 * 1) users.updateRule era `@request.auth.id != ''`, ou seja QUALQUER usuário
 *    logado editava QUALQUER usuário — inclusive o próprio `role` para admin.
 *    Agora: admin edita todos; cada um edita só o próprio registro, e nunca os
 *    campos que dão poder (`role`, `permissions`, `active`).
 * 2) users.createRule/deleteRule também estavam abertas a qualquer logado:
 *    qualquer um criava usuário admin. Ficam para admin.
 * 3) users.viewRule/listRule expunham a lista inteira de usuários (com
 *    permissions) para qualquer logado. Ficam para admin, e cada um enxerga a
 *    si mesmo (as telas que precisam do próprio perfil continuam funcionando).
 * 4) equipments.listRule/viewRule eram null (público): 79 equipamentos visíveis
 *    sem login. A página de histórico por QR precisa ler equipamento, OS e
 *    relatório SEM login, então o acesso público passa a ser pelo hook
 *    /backend/v1/publico/equipamento/{codigo}, que devolve campos escolhidos,
 *    em vez da coleção inteira.
 * 5) clients.viewRule era público: agora exige login.
 * 6) service_reports estava com listRule/viewRule públicos e create/update/
 *    delete abertos a qualquer logado. Passa a exigir login e a respeitar a
 *    permissão de OS de cada um.
 */
migrate(
  (app) => {
    // ---------- users ----------
    const usersCol = app.findCollectionByNameOrId('users')
    usersCol.createRule = "@request.auth.role = 'admin'"
    usersCol.deleteRule = "@request.auth.role = 'admin'"
    usersCol.listRule =
      "@request.auth.id != '' && (@request.auth.role = 'admin' || id = @request.auth.id)"
    usersCol.viewRule =
      "@request.auth.id != '' && (@request.auth.role = 'admin' || id = @request.auth.id)"
    // Cada um edita o próprio registro, mas não o que concede poder.
    usersCol.updateRule =
      "@request.auth.id != '' && " +
      "((@request.auth.role = 'admin') || " +
      '(id = @request.auth.id && @request.body.role:changed = false && ' +
      '@request.body.permissions:changed = false && @request.body.active:changed = false))'
    app.save(usersCol)

    // ---------- clients ----------
    const clientsCol = app.findCollectionByNameOrId('clients')
    clientsCol.listRule = "@request.auth.id != ''"
    clientsCol.viewRule = "@request.auth.id != ''"
    app.save(clientsCol)

    // ---------- equipments ----------
    // Sem leitura pública na coleção: o histórico por QR usa o hook público.
    const eqCol = app.findCollectionByNameOrId('equipments')
    eqCol.listRule = "@request.auth.id != ''"
    eqCol.viewRule = "@request.auth.id != ''"
    app.save(eqCol)

    // ---------- service_reports ----------
    // O acesso ao relatório acompanha o acesso à OS: admin, quem tem a
    // permissão de ver OS, ou o técnico responsável pela OS do relatório.
    const repCol = app.findCollectionByNameOrId('service_reports')
    repCol.listRule =
      "@request.auth.id != '' && (@request.auth.role = 'admin' || " +
      '@request.auth.permissions.service_orders.view = true || ' +
      'service_order_id.technician_id = @request.auth.id)'
    repCol.viewRule =
      "@request.auth.id != '' && (@request.auth.role = 'admin' || " +
      '@request.auth.permissions.service_orders.view = true || ' +
      'service_order_id.technician_id = @request.auth.id)'
    repCol.createRule =
      "@request.auth.id != '' && (@request.auth.role = 'admin' || " +
      '@request.auth.permissions.service_orders.edit = true || ' +
      'service_order_id.technician_id = @request.auth.id)'
    repCol.updateRule =
      "@request.auth.id != '' && (@request.auth.role = 'admin' || " +
      '@request.auth.permissions.service_orders.edit = true || ' +
      'service_order_id.technician_id = @request.auth.id)'
    repCol.deleteRule =
      "@request.auth.id != '' && (@request.auth.role = 'admin' || " +
      '@request.auth.permissions.service_orders.delete = true)'
    app.save(repCol)

    // ---------- service_orders: incluir permissions.view ----------
    // Antes a tela liberava o perfil personalizado e o banco barrava.
    const soCol = app.findCollectionByNameOrId('service_orders')
    soCol.listRule =
      "@request.auth.id != '' && (@request.auth.role = 'admin' || " +
      'technician_id = @request.auth.id || @request.auth.permissions.service_orders.view = true)'
    soCol.viewRule =
      "@request.auth.id != '' && (@request.auth.role = 'admin' || " +
      'technician_id = @request.auth.id || @request.auth.permissions.service_orders.view = true)'
    app.save(soCol)
  },
  (app) => {
    // Volta ao estado anterior (não recomendado — reabre as falhas).
    const usersCol = app.findCollectionByNameOrId('users')
    usersCol.createRule = "@request.auth.id != ''"
    usersCol.deleteRule = "@request.auth.id != ''"
    usersCol.listRule = "@request.auth.id != ''"
    usersCol.viewRule = "@request.auth.id != ''"
    usersCol.updateRule = "@request.auth.id != ''"
    app.save(usersCol)

    const clientsCol = app.findCollectionByNameOrId('clients')
    clientsCol.viewRule = ''
    app.save(clientsCol)

    const eqCol = app.findCollectionByNameOrId('equipments')
    eqCol.listRule = null
    eqCol.viewRule = null
    app.save(eqCol)

    const repCol = app.findCollectionByNameOrId('service_reports')
    repCol.listRule = ''
    repCol.viewRule = ''
    repCol.createRule = "@request.auth.id != ''"
    repCol.updateRule = "@request.auth.id != ''"
    repCol.deleteRule = "@request.auth.id != ''"
    app.save(repCol)

    const soCol = app.findCollectionByNameOrId('service_orders')
    soCol.listRule =
      "@request.auth.id != '' && (@request.auth.role = 'admin' || technician_id = @request.auth.id)"
    soCol.viewRule =
      "@request.auth.id != '' && (@request.auth.role = 'admin' || technician_id = @request.auth.id)"
    app.save(soCol)
  },
)
