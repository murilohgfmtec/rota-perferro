// 0008: Estado "Pausado" para ordens de serviço — o técnico pode pausar o trabalho
// e retomar em outro dia. Adiciona a opção 'paused' ao select status (idempotente).
migrate(
  (app) => {
    const ordersCol = app.findCollectionByNameOrId('service_orders')
    const existingField = ordersCol.fields.getByName('status')

    // Valores atuais (fallback defensivo caso o campo tenha formato inesperado)
    const currentValues =
      existingField && existingField.values
        ? existingField.values.slice()
        : ['open', 'in_progress', 'finished', 'canceled', 'delayed']

    if (currentValues.indexOf('paused') === -1) {
      currentValues.push('paused')
    }

    // Substituir o campo select inteiro é o caminho suportado para alterar os valores
    ordersCol.fields.removeByName('status')
    ordersCol.fields.add(
      new SelectField({
        name: 'status',
        required: true,
        maxSelect: 1,
        values: currentValues,
      }),
    )
    app.save(ordersCol)
  },
  (app) => {
    // down: idempotente — nada a reverter (mantém 'paused' para não quebrar dados existentes)
  },
)
