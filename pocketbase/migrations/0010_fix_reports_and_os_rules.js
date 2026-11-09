migrate(
  (app) => {
    // 1. Atualizar a coleção service_reports:
    // Aumentar o max length de customer_signature para suportar Data URLs base64 completos de assinatura de canvas,
    // e garantir maxSize adequado para campos text e json.
    const reportsCol = app.findCollectionByNameOrId('service_reports')

    const sigField = reportsCol.fields.getByName('customer_signature')
    if (sigField) {
      // 2MB de texto é suficiente para qualquer canvas PNG data URL
      sigField.max = 2000000
    }

    const summaryField = reportsCol.fields.getByName('technical_summary')
    if (summaryField) {
      summaryField.max = 100000
    }

    const checklistField = reportsCol.fields.getByName('checklist_data')
    if (checklistField) {
      checklistField.maxSize = 2000000
    }

    const itemsField = reportsCol.fields.getByName('items_used')
    if (itemsField) {
      itemsField.maxSize = 2000000
    }

    app.save(reportsCol)

    // 2. Atualizar as regras de acesso da coleção service_orders:
    // Técnico só vê ordens atribuídas a ele (@request.auth.id = technician_id),
    // enquanto admin (@request.auth.role = 'admin') vê todas.
    const soCol = app.findCollectionByNameOrId('service_orders')
    const rule =
      "@request.auth.id != '' && (@request.auth.role = 'admin' || technician_id = @request.auth.id)"
    soCol.listRule = rule
    soCol.viewRule = rule
    app.save(soCol)
  },
  (app) => {
    try {
      const soCol = app.findCollectionByNameOrId('service_orders')
      soCol.listRule = ''
      soCol.viewRule = ''
      app.save(soCol)
    } catch (_) {}
  },
)
