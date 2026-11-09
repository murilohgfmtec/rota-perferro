migrate(
  (app) => {
    const clientsCol = app.findCollectionByNameOrId('clients')
    const equipmentsCol = app.findCollectionByNameOrId('equipments')
    const usersCol = app.findCollectionByNameOrId('users')

    // Services / Ordens de Serviço
    const services = new Collection({
      name: 'service_orders',
      type: 'base',
      listRule: '', // Public read allowed for QR historical page
      viewRule: '', // Public read allowed for QR historical page
      createRule: "@request.auth.id != ''",
      updateRule: "@request.auth.id != ''",
      deleteRule: "@request.auth.id != ''",
      fields: [
        { name: 'order_number', type: 'text', required: true },
        { name: 'title', type: 'text', required: true },
        {
          name: 'service_type',
          type: 'select',
          required: true,
          values: ['preventive', 'corrective', 'installation', 'inspection'],
          maxSelect: 1,
        },
        {
          name: 'status',
          type: 'select',
          required: true,
          values: ['open', 'in_progress', 'finished', 'canceled', 'delayed'],
          maxSelect: 1,
        },
        {
          name: 'client_id',
          type: 'relation',
          required: true,
          collectionId: clientsCol.id,
          cascadeDelete: false,
          maxSelect: 1,
        },
        {
          name: 'equipment_id',
          type: 'relation',
          required: false,
          collectionId: equipmentsCol.id,
          cascadeDelete: false,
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
        { name: 'scheduled_date', type: 'text', required: true }, // YYYY-MM-DD
        { name: 'scheduled_time', type: 'text', required: false }, // HH:mm
        {
          name: 'priority',
          type: 'select',
          required: false,
          values: ['low', 'medium', 'high', 'urgent'],
          maxSelect: 1,
        },
        { name: 'description', type: 'text', required: false },
        { name: 'notes', type: 'text', required: false },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE UNIQUE INDEX idx_so_number ON service_orders (order_number)',
        'CREATE INDEX idx_so_status ON service_orders (status)',
        'CREATE INDEX idx_so_date ON service_orders (scheduled_date)',
        'CREATE INDEX idx_so_equipment ON service_orders (equipment_id)',
        'CREATE INDEX idx_so_client ON service_orders (client_id)',
      ],
    })
    app.save(services)
  },
  (app) => {
    try {
      const services = app.findCollectionByNameOrId('service_orders')
      app.delete(services)
    } catch (_) {}
  },
)
