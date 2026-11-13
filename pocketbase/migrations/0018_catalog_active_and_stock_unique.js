migrate(
  (app) => {
    // 1. Catálogo: campo "active" (desativação em vez de exclusão quando há vínculos)
    const catalogCol = app.findCollectionByNameOrId('catalog_items')
    if (!catalogCol.fields.getByName('active')) {
      catalogCol.fields.add(
        new BoolField({
          name: 'active',
        }),
      )
      app.save(catalogCol)
    }
    // Todo item já cadastrado continua ativo
    app
      .db()
      .newQuery('UPDATE catalog_items SET active = true WHERE active IS NULL OR active = false')
      .execute()

    // 2. Estoque: consolidar linhas duplicadas antes de criar o índice único
    //    (entradas repetidas criavam uma linha nova em vez de somar o saldo)
    const rows = arrayOf(
      new DynamicModel({
        id: '',
        catalog_item_id: '',
        stock_type: '',
        technician_id: '',
        quantity: 0,
        min_quantity: 0,
        team_name: '',
        location_notes: '',
        created: '',
      }),
    )
    app
      .db()
      .newQuery(
        'SELECT id, catalog_item_id, stock_type, technician_id, quantity, min_quantity, team_name, location_notes, created FROM stock_items ORDER BY created ASC',
      )
      .all(rows)

    const groups = {}
    for (const row of rows) {
      const key = [row.catalog_item_id, row.stock_type, row.technician_id || ''].join('|')
      if (!groups[key]) groups[key] = []
      groups[key].push(row)
    }

    for (const key of Object.keys(groups)) {
      const group = groups[key]
      if (group.length < 2) continue

      const keep = group[0]
      let total = 0
      let maxMin = 0
      let note = keep.location_notes || ''
      let team = keep.team_name || ''
      for (const row of group) {
        total += Number(row.quantity) || 0
        const min = Number(row.min_quantity) || 0
        if (min > maxMin) maxMin = min
        if (!note && row.location_notes) note = row.location_notes
        if (!team && row.team_name) team = row.team_name
      }

      app
        .db()
        .newQuery(
          'UPDATE stock_items SET quantity = {:qty}, min_quantity = {:min}, location_notes = {:note}, team_name = {:team} WHERE id = {:id}',
        )
        .bind({ qty: total, min: maxMin, note: note, team: team, id: keep.id })
        .execute()

      for (let i = 1; i < group.length; i++) {
        app
          .db()
          .newQuery('DELETE FROM stock_items WHERE id = {:id}')
          .bind({ id: group[i].id })
          .execute()
      }
    }

    // 3. Um único registro por item de catálogo em cada estoque
    //    (geral: um por item; técnico: um por item + técnico)
    const stockCol = app.findCollectionByNameOrId('stock_items')
    const indexes = stockCol.indexes || []
    const uniqueTeam =
      'CREATE UNIQUE INDEX idx_stock_unique_team ON stock_items (catalog_item_id) WHERE stock_type = "team"'
    const uniqueTech =
      'CREATE UNIQUE INDEX idx_stock_unique_tech ON stock_items (catalog_item_id, technician_id) WHERE stock_type = "technician"'
    const nextIndexes = indexes.filter(
      (i) => !i.includes('idx_stock_unique_team') && !i.includes('idx_stock_unique_tech'),
    )
    nextIndexes.push(uniqueTeam, uniqueTech)
    stockCol.indexes = nextIndexes
    app.save(stockCol)
  },
  (app) => {
    try {
      const stockCol = app.findCollectionByNameOrId('stock_items')
      stockCol.indexes = (stockCol.indexes || []).filter(
        (i) => !i.includes('idx_stock_unique_team') && !i.includes('idx_stock_unique_tech'),
      )
      app.save(stockCol)
    } catch (_) {}

    try {
      const catalogCol = app.findCollectionByNameOrId('catalog_items')
      if (catalogCol.fields.getByName('active')) {
        catalogCol.fields.removeByName('active')
        app.save(catalogCol)
      }
    } catch (_) {}
  },
)
