migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('bling_escritas')
    col.fields.add(new TextField({ name: 'chave_envio_crm', max: 80 }))
    col.indexes.push("CREATE UNIQUE INDEX idx_bling_escritas_envio_crm ON bling_escritas (chave_envio_crm) WHERE chave_envio_crm != ''")
    app.save(col)
  },
  (app) => {
    const col = app.findCollectionByNameOrId('bling_escritas')
    col.indexes = col.indexes.filter((indice) => !indice.includes('idx_bling_escritas_envio_crm'))
    col.fields.removeByName('chave_envio_crm')
    app.save(col)
  },
)
