migrate(
  (app) => {
    const serviceOrdersCol = app.findCollectionByNameOrId('service_orders')
    const usersCol = app.findCollectionByNameOrId('users')

    // Relatório de execução da OS
    const reports = new Collection({
      name: 'service_reports',
      type: 'base',
      listRule: '', // Public read for public QR code / report view
      viewRule: '', // Public read
      createRule: "@request.auth.id != ''",
      updateRule: "@request.auth.id != ''",
      deleteRule: "@request.auth.id != ''",
      fields: [
        {
          name: 'service_order_id',
          type: 'relation',
          required: true,
          collectionId: serviceOrdersCol.id,
          cascadeDelete: true,
          maxSelect: 1,
        },
        {
          name: 'technician_id',
          type: 'relation',
          required: false,
          collectionId: usersCol.id,
          cascadeDelete: false,
          maxSelect: 1,
        },
        { name: 'started_at', type: 'text', required: false },
        { name: 'completed_at', type: 'text', required: false },
        { name: 'checklist_data', type: 'json', required: false }, // [{ question, answer, notes, isOk }]
        { name: 'items_used', type: 'json', required: false }, // [{ catalogItemId, name, quantity, unit, price, deductedFromStock }]
        { name: 'technical_summary', type: 'text', required: false },
        { name: 'customer_name', type: 'text', required: false },
        { name: 'customer_document', type: 'text', required: false },
        { name: 'customer_signature', type: 'text', required: false }, // Data URL or SVG string
        { name: 'photos', type: 'file', required: false, maxSelect: 10, maxSize: 10485760 },
        { name: 'rating', type: 'number', required: false },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: ['CREATE INDEX idx_report_so ON service_reports (service_order_id)'],
    })
    app.save(reports)
  },
  (app) => {
    try {
      const reports = app.findCollectionByNameOrId('service_reports')
      app.delete(reports)
    } catch (_) {}
  },
)
