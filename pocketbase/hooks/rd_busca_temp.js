/// <reference path="../pb_data/types.d.ts" />

/**
 * BUSCA PONTUAL NO RD STATION — 10/12/2026. TEMPORARIA.
 *
 * PEDIDO DO DONO: "precisava do cliente com nome RCA industria que tinha no RD
 * mas nao foi adicionado no rota".
 *
 * POR QUE NAO USO ?q=
 *   Tentei primeiro `?q=termo` na API do RD: devolveu lista VAZIA ate para
 *   "AGRICASE", que eu sei que existe (esta no CSV e no Rota). Ou seja, o
 *   parametro de busca nao funciona como eu supunha. Entao a rota PAGINA a
 *   lista e filtra no servidor, comparando sem acento e sem caixa.
 *
 * LIMITE HONESTO: le no maximo 20 paginas de 200 (4000 registros) para nao
 * segurar o JSVM, que e de thread unica. Se o RD tiver mais que isso, a rota
 * avisa em `truncado`.
 */
routerAdd('GET', '/backend/v1/rd/busca', (e) => {
  if (!e.auth?.id) return e.unauthorizedError('Precisa estar logado.')

  const termoBruto = String(e.request.url.query().get('q') || '').trim()
  if (!termoBruto) return e.json(400, { ok: false, motivo: 'Informe ?q=termo' })

  const token = $secrets.get('RD_STATION_TOKEN') || ''
  if (!token) return e.json(500, { ok: false, motivo: 'RD_STATION_TOKEN nao configurado' })

  // Comparacao sem acento e sem caixa: "RCA indústria" tem que achar "rca industria".
  const normalizar = function (s) {
    return String(s || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
  }
  const alvo = normalizar(termoBruto)

  const resultado = {
    ok: true,
    termo: termoBruto,
    organizacoes: [],
    contatos: [],
    lidos: { organizacoes: 0, contatos: 0 },
    truncado: false,
    erros: [],
  }

  /**
   * Pagina um recurso e guarda so o que casa com o termo.
   * `campos` lista os campos de texto onde a busca procura.
   */
  const varrer = function (recurso, destino, campos) {
    let pagina = 1
    const maxPaginas = 20

    while (pagina <= maxPaginas) {
      let r = null
      try {
        r = $http.send({
          url:
            'https://crm.rdstation.com/api/v1/' +
            recurso +
            '?token=' +
            encodeURIComponent(token) +
            '&page=' +
            pagina +
            '&limit=200',
          method: 'GET',
          headers: { Accept: 'application/json', 'User-Agent': 'RotaPerferro/1.0' },
          timeout: 30,
        })
      } catch (err) {
        resultado.erros.push({ recurso: recurso, pagina: pagina, erro: String(err).slice(0, 140) })
        break
      }

      if (r.statusCode < 200 || r.statusCode >= 300 || !r.json) {
        resultado.erros.push({ recurso: recurso, pagina: pagina, status: r.statusCode })
        break
      }

      const lista = Array.isArray(r.json) ? r.json : r.json.items || []
      resultado.lidos[destino] += lista.length

      for (let i = 0; i < lista.length; i++) {
        const item = lista[i]
        let casou = false
        for (let c = 0; c < campos.length; c++) {
          if (normalizar(item[campos[c]]).indexOf(alvo) !== -1) {
            casou = true
            break
          }
        }
        if (casou) resultado[destino].push(item)
      }

      // Ultima pagina: veio menos que o limite.
      if (lista.length < 200) break
      pagina++
      if (pagina > maxPaginas) resultado.truncado = true
    }
  }

  varrer('organizations', 'organizacoes', ['name', 'fantasy_name'])
  varrer('contacts', 'contatos', ['name', 'email'])

  return e.json(200, resultado)
})
