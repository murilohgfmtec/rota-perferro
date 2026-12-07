/// <reference path="../pb_data/types.d.ts" />
routerAdd(
  'POST',
  '/backend/v1/producao/testar-cron',
  (e) => {
    if (!e.auth?.id) return e.unauthorizedError('auth required')
    if (e.auth.getString('role') !== 'admin') return e.forbiddenError('Apenas administrador.')
    return e.json(200, { ok: true, versao: 'minimo' })
  },
  $apis.requireAuth(),
)
