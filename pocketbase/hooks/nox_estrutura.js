/// <reference path="../pb_data/types.d.ts" />

/**
 * ESTRUTURA/COMPOSICAO DE PRODUTO — 08/12/2026.
 *
 * CORRECAO DE UM ERRO MEU: eu disse ao dono que "composicao da 404 porque o
 * produto nao tem estrutura cadastrada". Ele respondeu que o CLIMATIZADOR
 * EVAPORATIVO CP1400 TEM composicao. Ele estava certo. O erro era meu em dois
 * pontos:
 *   1. Eu buscava o produto com ?pesquisa= — o parametro da API e ?nome=.
 *      A busca ignorou o termo e devolveu a lista geral (GRADE DE PROTECAO),
 *      entao eu testei a estrutura no PRODUTO ERRADO e conclui "sem cadastro".
 *   2. Nao usei o filtro ?tipo=E, que existe justamente para listar as
 *      COMPOSICOES. Ele responde a pergunta "quais produtos tem composicao"
 *      sem precisar adivinhar id.
 *
 * LICAO: 404 nao prova ausencia de dado quando a busca ja pode ter errado o
 * alvo. Antes de afirmar "nao existe", provar que achei O REGISTRO certo.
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
  const modo = String(q.get('modo') || 'produto')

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

  /**
   * MODO 'lista': quais produtos TEM composicao. Usa ?tipo=E.
   * Responder essa pergunta antes da outra evita discutir id errado.
   */
  if (modo === 'lista') {
    const r = chamar('/produtos?tipo=E&limite=100&pagina=1')
    const arr = r.corpo && Array.isArray(r.corpo.data) ? r.corpo.data : []
    const itens = []
    for (let i = 0; i < arr.length; i++) {
      itens.push({
        id: arr[i].id,
        codigo: arr[i].codigo,
        nome: arr[i].nome,
        formato: arr[i].formato,
      })
    }
    return e.json(200, {
      ok: r.status >= 200 && r.status < 300,
      status: r.status,
      total_com_composicao: itens.length,
      produtos: itens,
      amostra: r.status >= 300 ? JSON.stringify(r.corpo || {}).slice(0, 300) : '',
      consultado_em: new Date().toISOString(),
    })
  }

  // MODO 'produto': achar pelo nome e ler a estrutura.
  const busca = chamar('/produtos?nome=' + encodeURIComponent(nomeBusca) + '&limite=10')
  const lista = busca.corpo && Array.isArray(busca.corpo.data) ? busca.corpo.data : []

  const achados = []
  for (let i = 0; i < lista.length; i++) {
    const p = lista[i] || {}
    achados.push({ id: p.id, codigo: p.codigo, nome: p.nome, formato: p.formato, tipo: p.tipo })
  }

  if (!achados.length) {
    return e.json(200, {
      ok: false,
      motivo: 'Nenhum produto com esse nome',
      busca: nomeBusca,
      status_busca: busca.status,
      amostra: busca.corpo ? JSON.stringify(busca.corpo).slice(0, 300) : '',
    })
  }

  // Escolhe o achado que mais se parece com o termo buscado.
  let alvo = achados[0]
  const termo = nomeBusca.toUpperCase()
  for (let i = 0; i < achados.length; i++) {
    if (
      String(achados[i].nome || '')
        .toUpperCase()
        .indexOf(termo) >= 0
    ) {
      alvo = achados[i]
      break
    }
  }

  const est = chamar('/produtos/estruturas/' + alvo.id)
  let componentes = []
  if (est.status >= 200 && est.status < 300 && est.corpo && est.corpo.data) {
    componentes = est.corpo.data.componentes || []
  }

  const comps = []
  for (let i = 0; i < componentes.length; i++) {
    const c = componentes[i] || {}
    comps.push({
      produto: (c.produto && c.produto.id) || c.idProduto || null,
      nome: (c.produto && c.produto.nome) || c.nome || '',
      quantidade: c.quantidade,
      valor: c.valor,
    })
  }

  return e.json(200, {
    ok: est.status >= 200 && est.status < 300,
    status_estrutura: est.status,
    busca: nomeBusca,
    achados: achados,
    alvo: { id: alvo.id, nome: alvo.nome, formato: alvo.formato },
    tem_composicao: comps.length > 0,
    qtd_componentes: comps.length,
    tipo_estoque: est.corpo && est.corpo.data ? est.corpo.data.tipoEstoque : null,
    lancamento_estoque: est.corpo && est.corpo.data ? est.corpo.data.lancamentoEstoque : null,
    componentes: comps,
    erro_estrutura: est.status >= 300 ? JSON.stringify(est.corpo || {}).slice(0, 300) : '',
    consultado_em: new Date().toISOString(),
  })
})
