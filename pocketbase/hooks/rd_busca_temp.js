/// <reference path="../pb_data/types.d.ts" />

/**
 * BUSCA PONTUAL NO RD STATION — 10/12/2026.
 *
 * PEDIDO DO DONO: "precisava do cliente com nome RCA industria que tinha no RD
 * mas nao foi adicionado no rota".
 *
 * A chave do RD esta no secret RD_STATION_TOKEN, que so o servidor le. Esta rota
 * existe para procurar um termo no RD ao vivo (organizacoes e contatos) sem expos
 * a chave e sem depender do CSV, que veio incompleto.
 *
 * E TEMPORARIA: quando a busca terminar, ela sai. Nao deixa dado em colecao.
 *
 * API do RD CRM: https://crm.rdstation.com/api/v1
 *   GET /organizations?token=...&q=termo
 *   GET /contacts?token=...&q=termo
 */
routerAdd('GET', '/backend/v1/rd/busca', (e) => {
  if (!e.auth?.id) return e.unauthorizedError('Precisa estar logado.')

  const termo = String(e.request.url.query().get('q') || '').trim()
  if (!termo) return e.json(400, { ok: false, motivo: 'Informe ?q=termo' })

  const token = $secrets.get('RD_STATION_TOKEN') || ''
  if (!token) return e.json(500, { ok: false, motivo: 'RD_STATION_TOKEN nao configurado' })

  const resultado = { ok: true, termo: termo, organizacoes: [], contatos: [], erros: [] }

  const buscar = function (recurso, destino) {
    try {
      const url =
        'https://crm.rdstation.com/api/v1/' +
        recurso +
        '?token=' +
        encodeURIComponent(token) +
        '&q=' +
        encodeURIComponent(termo) +
        '&limit=50'
      const r = $http.send({
        url: url,
        method: 'GET',
        headers: { Accept: 'application/json', 'User-Agent': 'RotaPerferro/1.0' },
        timeout: 30,
      })
      if (r.statusCode >= 200 && r.statusCode < 300 && r.json) {
        // A resposta do RD varia: as vezes array puro, as vezes { items: [] }.
        const lista = Array.isArray(r.json) ? r.json : r.json.items || []
        resultado[destino] = lista
      } else {
        resultado.erros.push({ recurso: recurso, status: r.statusCode })
      }
    } catch (err) {
      resultado.erros.push({ recurso: recurso, erro: String(err).slice(0, 140) })
    }
  }

  buscar('organizations', 'organizacoes')
  buscar('contacts', 'contatos')

  return e.json(200, resultado)
})
