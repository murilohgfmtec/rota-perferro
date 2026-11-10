// 0016: Adiciona campos para questionários de Preparação e vínculo por tipo de equipamento
// E campos no service_reports para checklist_preparation e preparation_photos
migrate(
  (app) => {
    // 1. Atualiza questionnaire_templates:
    // target: 'execution' (padrão) ou 'preparation'
    // equipment_type: '*' (todos) ou tipo específico (Portátil, Parede, Teto, Exaustor)
    const qtCol = app.findCollectionByNameOrId('questionnaire_templates')
    const qtFields = qtCol.fields

    let hasTarget = false
    let hasEquipmentType = false

    for (let i = 0; i < qtFields.length; i++) {
      if (qtFields[i].name === 'target') hasTarget = true
      if (qtFields[i].name === 'equipment_type') hasEquipmentType = true
    }

    if (!hasTarget) {
      qtCol.fields.add(
        new TextField({
          name: 'target',
          required: false,
          max: 40,
        }),
      )
    }

    if (!hasEquipmentType) {
      qtCol.fields.add(
        new TextField({
          name: 'equipment_type',
          required: false,
          max: 80,
        }),
      )
    }

    app.save(qtCol)

    // 2. Atualiza service_reports:
    // checklist_preparation (json)
    // preparation_photos (file[])
    const srCol = app.findCollectionByNameOrId('service_reports')
    const srFields = srCol.fields

    let hasPrepChecklist = false
    let hasPrepPhotos = false

    for (let i = 0; i < srFields.length; i++) {
      if (srFields[i].name === 'checklist_preparation') hasPrepChecklist = true
      if (srFields[i].name === 'preparation_photos') hasPrepPhotos = true
    }

    if (!hasPrepChecklist) {
      srCol.fields.add(
        new JSONField({
          name: 'checklist_preparation',
          required: false,
        }),
      )
    }

    if (!hasPrepPhotos) {
      srCol.fields.add(
        new FileField({
          name: 'preparation_photos',
          required: false,
          maxSelect: 10,
          maxSize: 10485760, // 10MB
          mimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/gif'],
        }),
      )
    }

    app.save(srCol)
  },
  (app) => {
    // Revert se necessário
  },
)
