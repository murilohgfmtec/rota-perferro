/// <reference path="../pb_data/types.d.ts" />

// DEBUG TEMPORARIO — descobrir se o hook de update de proposta roda. Remover.
onRecordUpdateRequest((e) => {
  try {
    $app.logger().warn('ZZDEBUG update proposta rodou', 'id', e.record ? e.record.id : '?')
  } catch (err) {
    $app.logger().warn('ZZDEBUG falhou', 'erro', String(err))
  }
  e.next()
}, 'crm_propostas')
