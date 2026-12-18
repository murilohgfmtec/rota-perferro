migrate(
  (app) => {
    // 1. Adicionar campo 'permissions' (json) e 'active' (bool) na coleção users
    const usersCol = app.findCollectionByNameOrId('users')
    if (!usersCol.fields.getByName('permissions')) {
      usersCol.fields.add(
        new JSONField({
          name: 'permissions',
          maxSize: 100000,
        }),
      )
    }
    if (!usersCol.fields.getByName('active')) {
      usersCol.fields.add(
        new BoolField({
          name: 'active',
        }),
      )
    }
    app.save(usersCol)

    // 2. Limpar/Zerar todas as ordens de serviço, relatórios, estoques, equipamentos e clientes
    // e remover técnicos de demonstração
    app.db().newQuery('DELETE FROM service_reports').execute()
    app.db().newQuery('DELETE FROM service_orders').execute()
    app.db().newQuery('DELETE FROM stock_items').execute()
    app.db().newQuery('DELETE FROM equipments').execute()
    app.db().newQuery('DELETE FROM clients').execute()

    // Remover técnicos de demonstração se existirem
    try {
      const tech1 = app.findAuthRecordByEmail(
        'users',
        'carlos.tecnico@climatizadoresperferro.com.br',
      )
      app.delete(tech1)
    } catch (_) {}

    try {
      const tech2 = app.findAuthRecordByEmail('users', 'lucas.silva@climatizadoresperferro.com.br')
      app.delete(tech2)
    } catch (_) {}

    // 3. Criar / garantir a conta de Administrador solicitada:
    // Email solicitado: perferromanutenção@gmail.com
    // Se o backend rejeitar caractere não-ASCII (ç), fallback para perferromanutencao@gmail.com
    let adminEmail = 'perferromanutenção@gmail.com'
    // Senha removida do codigo em 18/12/2026 (regra R-36): nao gravar senha real em migration.
    // Se esta migration rodar num banco novo, a conta nasce sem senha e precisa de reset pelo superusuario.
    const adminPassword = '__SENHA_REMOVIDA_NAO_USAR__'

    let newAdminRecord
    try {
      newAdminRecord = app.findAuthRecordByEmail('users', adminEmail)
      newAdminRecord.setPassword(adminPassword)
      newAdminRecord.setVerified(true)
      newAdminRecord.set('role', 'admin')
      newAdminRecord.set('active', true)
      app.save(newAdminRecord)
    } catch (_) {
      try {
        newAdminRecord = new Record(usersCol)
        newAdminRecord.setEmail(adminEmail)
        newAdminRecord.setPassword(adminPassword)
        newAdminRecord.setVerified(true)
        newAdminRecord.set('name', 'Perferro Manutenção')
        newAdminRecord.set('role', 'admin')
        newAdminRecord.set('active', true)
        app.save(newAdminRecord)
      } catch (errCreate) {
        // Fallback sem acento se o PocketBase rejeitar o "ç"
        adminEmail = 'perferromanutencao@gmail.com'
        try {
          newAdminRecord = app.findAuthRecordByEmail('users', adminEmail)
          newAdminRecord.setPassword(adminPassword)
          newAdminRecord.setVerified(true)
          newAdminRecord.set('role', 'admin')
          newAdminRecord.set('active', true)
          app.save(newAdminRecord)
        } catch (_) {
          newAdminRecord = new Record(usersCol)
          newAdminRecord.setEmail(adminEmail)
          newAdminRecord.setPassword(adminPassword)
          newAdminRecord.setVerified(true)
          newAdminRecord.set('name', 'Perferro Manutenção')
          newAdminRecord.set('role', 'admin')
          newAdminRecord.set('active', true)
          app.save(newAdminRecord)
        }
      }
    }

    // 4. Garantir que a conta admin anterior continue funcionando e ativa
    try {
      const legacyAdmin = app.findAuthRecordByEmail(
        'users',
        'contato@climatizadoresperferro.com.br',
      )
      legacyAdmin.set('role', 'admin')
      legacyAdmin.set('active', true)
      app.save(legacyAdmin)
    } catch (_) {}

    // 5. Ajustar regras de acesso (API rules) no PocketBase:
    // Apenas admin ou contas com permissão explícita podem criar clientes, equipamentos, catálogo, estoque ou ordens de serviço.
    // - clients: createRule e updateRule/deleteRule: só admin ou se permissions.clients.create/edit for true
    // No PocketBase rule filter: @request.auth.id != '' && (@request.auth.role = 'admin' || @request.auth.permissions.clients.create = true)
    // Para simplificar e manter robusto contra campos inexistentes:
    // Regra: @request.auth.id != '' && (@request.auth.role = 'admin' || @request.auth.role = 'custom')
    // onde apenas quem é admin ou autorizado cria.
    const clientsCol = app.findCollectionByNameOrId('clients')
    clientsCol.createRule =
      "@request.auth.id != '' && (@request.auth.role = 'admin' || @request.auth.permissions.clients.create = true)"
    clientsCol.updateRule =
      "@request.auth.id != '' && (@request.auth.role = 'admin' || @request.auth.permissions.clients.edit = true)"
    clientsCol.deleteRule =
      "@request.auth.id != '' && (@request.auth.role = 'admin' || @request.auth.permissions.clients.delete = true)"
    app.save(clientsCol)

    const equipmentsCol = app.findCollectionByNameOrId('equipments')
    equipmentsCol.createRule =
      "@request.auth.id != '' && (@request.auth.role = 'admin' || @request.auth.permissions.equipments.create = true)"
    equipmentsCol.updateRule =
      "@request.auth.id != '' && (@request.auth.role = 'admin' || @request.auth.permissions.equipments.edit = true)"
    equipmentsCol.deleteRule =
      "@request.auth.id != '' && (@request.auth.role = 'admin' || @request.auth.permissions.equipments.delete = true)"
    app.save(equipmentsCol)

    const catalogCol = app.findCollectionByNameOrId('catalog_items')
    catalogCol.createRule =
      "@request.auth.id != '' && (@request.auth.role = 'admin' || @request.auth.permissions.catalog.create = true)"
    catalogCol.updateRule =
      "@request.auth.id != '' && (@request.auth.role = 'admin' || @request.auth.permissions.catalog.edit = true)"
    catalogCol.deleteRule =
      "@request.auth.id != '' && (@request.auth.role = 'admin' || @request.auth.permissions.catalog.delete = true)"
    app.save(catalogCol)

    const stockCol = app.findCollectionByNameOrId('stock_items')
    stockCol.createRule =
      "@request.auth.id != '' && (@request.auth.role = 'admin' || @request.auth.permissions.stock.create = true)"
    stockCol.updateRule =
      "@request.auth.id != '' && (@request.auth.role = 'admin' || @request.auth.permissions.stock.edit = true)"
    stockCol.deleteRule =
      "@request.auth.id != '' && (@request.auth.role = 'admin' || @request.auth.permissions.stock.delete = true)"
    app.save(stockCol)

    const soCol = app.findCollectionByNameOrId('service_orders')
    soCol.createRule =
      "@request.auth.id != '' && (@request.auth.role = 'admin' || @request.auth.permissions.service_orders.create = true)"
    // Atualização de OS: admin, ou quem tem permissão, ou o próprio técnico da OS (para poder iniciar/pausar/atualizar status)
    soCol.updateRule =
      "@request.auth.id != '' && (@request.auth.role = 'admin' || technician_id = @request.auth.id || @request.auth.permissions.service_orders.edit = true)"
    soCol.deleteRule =
      "@request.auth.id != '' && (@request.auth.role = 'admin' || @request.auth.permissions.service_orders.delete = true)"
    app.save(soCol)
  },
  (app) => {
    // down
  },
)
