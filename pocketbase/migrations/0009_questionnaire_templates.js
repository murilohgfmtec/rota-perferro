// 0009: Questionário personalizado de OS, criado pelo administrador
// Coleção: questionnaire_templates — um template por tipo de serviço (service_type = '*' é o padrão geral)
// Idempotente: não falha se a coleção já existir (replay seguro)
migrate(
  (app) => {
    let existing = null
    try {
      existing = app.findCollectionByNameOrId('questionnaire_templates')
    } catch (_) {
      existing = null
    }
    if (existing) return // já aplicado

    const usersCol = app.findCollectionByNameOrId('users')

    const col = new Collection({
      name: 'questionnaire_templates',
      type: 'base',
      // Leitura pública para a página pública de histórico/relatório; escrita só autenticada
      listRule: '',
      viewRule: '',
      createRule: "@request.auth.id != ''",
      updateRule: "@request.auth.id != ''",
      deleteRule: "@request.auth.id != ''",
      fields: [
        { name: 'name', type: 'text', required: true, max: 120 },
        // '*' = questionário padrão (todas as OS); senão um service_type específico
        { name: 'service_type', type: 'text', required: false, max: 40 },
        { name: 'active', type: 'bool', required: false },
        // [{ question, type, options[], required }]
        { name: 'questions', type: 'json', required: false },
        {
          name: 'created_by',
          type: 'relation',
          required: false,
          collectionId: usersCol.id,
          maxSelect: 1,
          cascadeDelete: false,
        },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: ['CREATE INDEX idx_qt_service_type ON questionnaire_templates (service_type)'],
    })
    app.save(col)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('questionnaire_templates')
      app.delete(col)
    } catch (_) {}
  },
)
