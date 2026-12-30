migrate(
  (app) => {
    const estoque = app.findCollectionByNameOrId('stock_items')
    const quantidade = estoque.fields.getByName('quantity')
    // Para um NumberField obrigatório, o PocketBase trata zero como vazio.
    quantidade.required = false
    quantidade.min = 0
    app.save(estoque)
  },
  (app) => {
    const estoque = app.findCollectionByNameOrId('stock_items')
    const quantidade = estoque.fields.getByName('quantity')
    quantidade.required = true
    quantidade.min = null
    app.save(estoque)
  },
)
