migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('service_orders')
    if (!col.fields.getByName('total_value')) {
      col.fields.add(
        new NumberField({
          name: 'total_value',
          min: 0,
          onlyInt: false,
          required: false,
        }),
      )
      app.save(col)
    }
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('service_orders')
      if (col.fields.getByName('total_value')) {
        col.fields.removeByName('total_value')
        app.save(col)
      }
    } catch (_) {}
  },
)
