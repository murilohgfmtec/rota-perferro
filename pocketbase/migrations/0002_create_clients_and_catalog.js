migrate(
  (app) => {
    // 1. Clientes
    const clients = new Collection({
      name: 'clients',
      type: 'base',
      listRule: "@request.auth.id != ''",
      viewRule: '', // Public read so public QR code page can display client/equipment basic info
      createRule: "@request.auth.id != ''",
      updateRule: "@request.auth.id != ''",
      deleteRule: "@request.auth.id != ''",
      fields: [
        { name: 'name', type: 'text', required: true },
        { name: 'company_name', type: 'text', required: false },
        { name: 'document', type: 'text', required: false }, // CPF/CNPJ
        { name: 'phone', type: 'text', required: false },
        { name: 'email', type: 'text', required: false },
        { name: 'address', type: 'text', required: false },
        { name: 'neighborhood', type: 'text', required: false },
        { name: 'city', type: 'text', required: false },
        { name: 'state', type: 'text', required: false },
        { name: 'postal_code', type: 'text', required: false },
        { name: 'notes', type: 'text', required: false },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: ['CREATE INDEX idx_clients_name ON clients (name)'],
    })
    app.save(clients)

    // 2. Catalog (produtos, peças e serviços)
    const catalog = new Collection({
      name: 'catalog_items',
      type: 'base',
      listRule: "@request.auth.id != ''",
      viewRule: "@request.auth.id != ''",
      createRule: "@request.auth.id != ''",
      updateRule: "@request.auth.id != ''",
      deleteRule: "@request.auth.id != ''",
      fields: [
        { name: 'name', type: 'text', required: true },
        {
          name: 'type',
          type: 'select',
          required: true,
          values: ['product', 'part', 'service'],
          maxSelect: 1,
        },
        { name: 'unit', type: 'text', required: false }, // un, m, kg, h
        { name: 'price', type: 'number', required: false },
        { name: 'cost_price', type: 'number', required: false },
        { name: 'code', type: 'text', required: false },
        { name: 'description', type: 'text', required: false },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE INDEX idx_catalog_type ON catalog_items (type)',
        'CREATE INDEX idx_catalog_name ON catalog_items (name)',
      ],
    })
    app.save(catalog)
  },
  (app) => {
    try {
      const catalog = app.findCollectionByNameOrId('catalog_items')
      app.delete(catalog)
    } catch (_) {}
    try {
      const clients = app.findCollectionByNameOrId('clients')
      app.delete(clients)
    } catch (_) {}
  },
)
