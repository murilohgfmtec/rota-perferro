migrate(
  (app) => {
    const clientsCol = app.findCollectionByNameOrId('clients')
    const catalogCol = app.findCollectionByNameOrId('catalog_items')
    const usersCol = app.findCollectionByNameOrId('users')

    // 1. Equipamentos vinculados ao cliente
    const equipments = new Collection({
      name: 'equipments',
      type: 'base',
      listRule: '', // Public read allowed for public QR scan historical page
      viewRule: '', // Public read
      createRule: "@request.auth.id != ''",
      updateRule: "@request.auth.id != ''",
      deleteRule: "@request.auth.id != ''",
      fields: [
        { name: 'code', type: 'text', required: true }, // unique identification / tag
        { name: 'name', type: 'text', required: true },
        { name: 'type', type: 'text', required: false }, // Split, Cassete, VRF, Chiller, Piso Teto...
        { name: 'brand', type: 'text', required: false },
        { name: 'model', type: 'text', required: false },
        { name: 'serial_number', type: 'text', required: false },
        { name: 'capacity_btu', type: 'text', required: false },
        { name: 'location_area', type: 'text', required: false }, // Sala de Reunião, Recepção, CPD...
        {
          name: 'client_id',
          type: 'relation',
          required: true,
          collectionId: clientsCol.id,
          cascadeDelete: true,
          maxSelect: 1,
        },
        { name: 'installation_date', type: 'text', required: false },
        { name: 'notes', type: 'text', required: false },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE UNIQUE INDEX idx_equipments_code ON equipments (code)',
        'CREATE INDEX idx_equipments_client ON equipments (client_id)',
      ],
    })
    app.save(equipments)

    // 2. Estoques (por equipe/geral ou por técnico específico)
    const stockItems = new Collection({
      name: 'stock_items',
      type: 'base',
      listRule: "@request.auth.id != ''",
      viewRule: "@request.auth.id != ''",
      createRule: "@request.auth.id != ''",
      updateRule: "@request.auth.id != ''",
      deleteRule: "@request.auth.id != ''",
      fields: [
        {
          name: 'catalog_item_id',
          type: 'relation',
          required: true,
          collectionId: catalogCol.id,
          cascadeDelete: true,
          maxSelect: 1,
        },
        {
          name: 'stock_type',
          type: 'select',
          required: true,
          values: ['team', 'technician'],
          maxSelect: 1,
        },
        { name: 'team_name', type: 'text', required: false },
        {
          name: 'technician_id',
          type: 'relation',
          required: false,
          collectionId: usersCol.id,
          cascadeDelete: false,
          maxSelect: 1,
        },
        { name: 'quantity', type: 'number', required: true },
        { name: 'min_quantity', type: 'number', required: false },
        { name: 'location_notes', type: 'text', required: false }, // e.g. "Veículo Fiat Strada - Placa ABC1234"
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE INDEX idx_stock_catalog ON stock_items (catalog_item_id)',
        'CREATE INDEX idx_stock_tech ON stock_items (technician_id)',
      ],
    })
    app.save(stockItems)
  },
  (app) => {
    try {
      const stockItems = app.findCollectionByNameOrId('stock_items')
      app.delete(stockItems)
    } catch (_) {}
    try {
      const equipments = app.findCollectionByNameOrId('equipments')
      app.delete(equipments)
    } catch (_) {}
  },
)
