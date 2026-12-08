/// <reference path="../pb_data/types.d.ts" />

/**
 * ESTRUTURA/COMPOSIÇÃO DE PRODUTO — investigacao de 08/12/2026.
 *
 * CONTEXTO: eu disse ao dono que "composicao da 404 porque o produto nao tem
 * estrutura cadastrada". Ele respondeu que o CLIMATIZADOR EVAPORATIVO CP1400
 * TEM composicao. Quem manda no cadastro e ele, nao meu chute — entao o
 * problema e o MEU endpoint, nao o dado dele.
 *
 * O QUE ESTA ROTA FAZ: acha o produto pelo nome, imprime TODOS os campos que
 * possam indicar estrutura (formato, estrutura, componentes, tipo), e testa
 * varios caminhos de estrutura. Preciso saber se o 404 era "sem estrutura"
 * ou "rota errada" — 404 esconde as duas coisas.
 *
 * SOMENTE LEITURA.
 */
routerAdd('GET', '/backend/v1/nox/estrutura', (e) => {
  const segredoNox = $secrets.get('NOX_TOKEN') || ''
  const veioDoNox = segredoNox !== '' && e.request.header.get('X-Nox-Token') === segredoNox
  const ehAdmin = !!e.auth?.id && e.auth.getString('role') === 'admin'
  if (!veioDoNox && !ehAdmin) {
    return e.forbiddenError(
      'Acesso ao Bling do Nox: apresente o token do Nox ou entre como administrador.',
    )
  }

  const BASE = 'https://api.bling.com.br/Api/v3'
  const segredo = $secrets.get('BLING_CLIENT_SECRET') || ''
  const chave = $security.sha256(segredo).slice(0, 32)

  let accessToken = ''
  try {
    const cfg = $app.findFirstRecordByFilter('bling_config', 'chave = {:c}', { c: 'bling' })
    const bruto = cfg.getString('access_token_cifrado') || ''
    if (bruto) accessToken = $security.decrypt(bruto, chave)
  } catch (_) {}
  if (!accessToken) accessToken = $secrets.get('BLING_ACCESS_TOKEN') || ''
  if (!accessToken) return e.json(401, { error: 'Bling sem token valido. Reautorize.' })

  const cab = { Authorization: 'Bearer ' + accessToken, Accept: 'application/json' }
  const q = e.request.url.query()
  const nomeBusca = String(q.get('nome') || 'CP1400')

  const chamar = (caminho) => {
    try {
      const r = $http.send({ url: BASE + caminho, method: 'GET', headers: cab, timeout: 30 })
      let corpo = null
      try {
        corpo = r.json
      } catch (_) {
        corpo = null
      }
      return { status: r.statusCode, corpo: corpo }
    } catch (err) {
      return { status: 0, corpo: null, erro: String(err) }
    }
  }

  // 1) Achar o produto pelo nome.
  const busca = chamar('/produtos?pesquisa=' + encodeURIComponent(nomeBusca) + '&limite=10')
  const lista = busca.corpo && Array.isArray(busca.corpo.data) ? busca.corpo.data : []

  const achados = []
  for (let i = 0; i < lista.length; i++) {
    const p = lista[i] || {}
    achados.push({
      id: p.id,
      codigo: p.codigo,
      nome: p.nome,
      formato: p.formato,
      tipo: p.tipo,
      situacao: p.situacao,
      // Campos que o Bling usa para sinalizar estrutura/variacoes.
      tem_campos_estrutura: Object.keys(p).filter(function (k) {
        return (
          k.toLowerCase().indexOf('estrut') >= 0 ||
          k.toLowerCase().indexOf('compos') >= 0 ||
          k.toLowerCase().indexOf('componente') >= 0 ||
          k.toLowerCase().indexOf('variac') >= 0 ||
          k.toLowerCase().indexOf('kit') >= 0
        )
      }),
      campos: Object.keys(p),
    })
  }

  if (!achados.length) {
    return e.json(200, {
      ok: false,
      motivo: 'Produto nao encontrado pela pesquisa',
      busca: nomeBusca,
      status_busca: busca.status,
      amostra: busca.corpo ? JSON.stringify(busca.corpo).slice(0, 300) : '',
    })
  }

  // 2) Testar os caminhos de estrutura para o primeiro achado.
  const alvo = achados[0]
  const testes = []
  const caminhos = [
    '/produtos/estruturas/' + alvo.id,
    '/produtos/estruturas?idProduto=' + alvo.id,
    '/produtos/' + alvo.id + '/estruturas',
    '/produtos/' + alvo.id + '/estrutura',
    '/produtos/estruturas/' + alvo.id + '/componentes',
    '/produtos/' + alvo.id,
  ]

  let estruturaEncontrada = null
  for (let i = 0; i < caminhos.length; i++) {
    const r = chamar(caminhos[i])
    let resumo = ''
    let qtdComponentes = null

    if (r.status >= 200 && r.status < 300 && r.corpo) {
      const d = r.corpo.data
      if (d && Array.isArray(d.componentes)) qtdComponentes = d.componentes.length
      if (d && Array.isArray(d.estruturas)) qtdComponentes = d.estruturas.length
      if (d && Array.isArray(d.itens)) qtdComponentes = d.itens.length
      // No /produtos/{id} o campo estrutura vem como objeto.
      if (d && d.estrutura && !qtdComponentes) {
        if (Array.isArray(d.estrutura.componentes)) qtdComponentes = d.estrutura.componentes.length
      }
      resumo = JSON.stringify(d || {}).slice(0, 900)
      if (qtdComponentes !== null && qtdComponentes > 0 && !estruturaEncontrada) {
        estruturaEncontrada = { caminho: caminhos[i], componentes: qtdComponentes, dado: d }
      }
    } else {
      resumo = r.corpo ? JSON.stringify(r.corpo).slice(0, 200) : r.erro || ''
    }

    testes.push({
      caminho: caminhos[i],
      status: r.status,
      ok: r.status >= 200 && r.status < 300,
      qtd_componentes: qtdComponentes,
      resumo: resumo,
    })

    const pausa = Date.now() + 400
    while (Date.now() < pausa) {}
  }

  return e.json(200, {
    ok: !!estruturaEncontrada,
    busca: nomeBusca,
    achados: achados,
    alvo: { id: alvo.id, nome: alvo.nome, formato: alvo.formato },
    estrutura_encontrada: estruturaEncontrada
      ? {
          caminho: estruturaEncontrada.caminho,
          qtd_componentes: estruturaEncontrada.componentes,
          componentes:
            estruturaEncontrada.dado.componentes ||
            estruturaEncontrada.dado.estruturas ||
            estruturaEncontrada.dado.itens ||
            null,
        }
      : null,
    testes: testes,
    consultado_em: new Date().toISOString(),
  })
})
