migrate(
  (app) => {
    const relatorios = app.findCollectionByNameOrId('service_reports')
    relatorios.fields.add(new JSONField({ name: 'stock_movement_receipt', hidden: true }))
    app.save(relatorios)
  },
  (app) => {
    const relatorios = app.findCollectionByNameOrId('service_reports')
    relatorios.fields.removeByName('stock_movement_receipt')
    app.save(relatorios)
  },
)
