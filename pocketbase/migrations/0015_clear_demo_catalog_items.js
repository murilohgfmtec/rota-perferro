migrate(
  (app) => {
    // Apaga todos os registros de demonstração da coleção catalog_items de forma idempotente
    app.db().newQuery('DELETE FROM catalog_items').execute()
  },
  (app) => {
    // down (idempotente - no-op)
  },
)
