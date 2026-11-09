migrate(
  (app) => {
    const reportsCol = app.findCollectionByNameOrId('service_reports')
    const photosField = reportsCol.fields.getByName('photos')
    if (photosField) {
      // Suportar até 10 fotos por relatório
      photosField.maxSelect = 10
      // 10MB por arquivo individual
      photosField.maxSize = 10485760
      // Mime types aceitos: JPEG, PNG, WEBP, GIF, SVG, etc.
      photosField.mimeTypes = [
        'image/jpeg',
        'image/png',
        'image/webp',
        'image/gif',
        'image/heic',
        'image/heif',
      ]
      app.save(reportsCol)
    }
  },
  (app) => {
    try {
      const reportsCol = app.findCollectionByNameOrId('service_reports')
      const photosField = reportsCol.fields.getByName('photos')
      if (photosField) {
        photosField.mimeTypes = []
        app.save(reportsCol)
      }
    } catch (_) {}
  },
)
