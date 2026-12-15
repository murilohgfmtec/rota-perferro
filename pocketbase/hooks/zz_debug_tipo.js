/// <reference path="../pb_data/types.d.ts" />

// DEBUG TEMPORARIO — descobrir como `itens` chega no update. Remover depois.
onRecordUpdateRequest((e) => {
  try {
    const body = e.requestInfo().body || {}
    const v = body.itens
    let tipo = typeof v
    if (Array.isArray(v)) tipo = 'array'
    $app
      .logger()
      .info('DEBUG itens: tipo=' + tipo + ' valor=' + String(JSON.stringify(v)).slice(0, 160))
  } catch (err) {
    $app.logger().warn('DEBUG falhou', 'erro', String(err))
  }
  e.next()
}, 'crm_propostas')
