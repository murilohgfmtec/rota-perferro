/// <reference path="../pb_data/types.d.ts" />

/**
 * ESTRUTURA/COMPOSICAO DE PRODUTO — 08/12/2026.
 *
 * HISTORICO (importa para nao repetir): eu disse ao dono que o CP1400 "nao tem
 * estrutura cadastrada". ESTAVA ERRADO. Dois erros meus, na ordem:
 *   1. Buscava com ?pesquisa= — o parametro e ?nome=. A busca ignorava o termo
 *      e devolvia a lista geral, entao eu lia a estrutura do PRODUTO ERRADO.
 *   2. ?nome= e por PREFIXO, nao substring: "CP1400" sozinho devolve zero.
 *      Tem que mandar "CLIMATIZADOR EVAPORATIVO CP1400".
 *
 * O CP1400 TEM 16 componentes, tipoEstoque F (fisico), lancamentoEstoque A
 * (baixa produto E componente). Confirmado em 08/12/2026.
 *
 * TERCEIRO DETALHE: o /produtos/estruturas/{id} devolve so o ID de cada
 * componente, sem nome. Sem resolver os nomes a resposta nao serve para o dono
 * decidir nada — entao esta rota busca os nomes em lote.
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
  const nomeBusca = String(q.get('nome') || 'CLIMATIZADOR EVAPORATIVO CP1400')
  const modo = String(q.get('modo') || 'produto')

  const chamar = function (caminho) {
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

  const esperar = function () {
    const pausa = Date.now() + 400
    while (Date.now() < pausa) {}
  }

  // MODO lista: quais produtos TEM composicao. ?tipo=E e o filtro certo.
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
      aviso: '?nome= e por PREFIXO. Busque pelo inicio do nome, nao por um trecho no meio.',
      consultado_em: new Date().toISOString(),
    })
  }

  // MODO produto: achar pelo nome (prefixo) e ler a estrutura.
  const busca = chamar('/produtos?nome=' + encodeURIComponent(nomeBusca) + '&limite=10')
  const lista = busca.corpo && Array.isArray(busca.corpo.data) ? busca.corpo.data : []

  const achados = []
  for (let i = 0; i < lista.length; i++) {
    const p = lista[i] || {}
    // tipo = S Servico | P Produto | N Servico 06/21/22 (NAO e lancamentoEstoque)
    // formato = S Simples | V Variacoes | E Com composicao
    achados.push({
      id: p.id,
      codigo: p.codigo,
      nome: p.nome,
      tipo: p.tipo,
      tipo_nome:
        p.tipo === 'S'
          ? 'servico'
          : p.tipo === 'P'
            ? 'produto'
            : p.tipo === 'N'
              ? 'servico_06_21_22'
              : '',
      formato: p.formato,
      formato_nome:
        p.formato === 'S'
          ? 'simples'
          : p.formato === 'E'
            ? 'com_composicao'
            : p.formato === 'V'
              ? 'com_variacoes'
              : '',
    })
  }

  if (!achados.length) {
    return e.json(200, {
      ok: false,
      motivo:
        'Nenhum produto com esse nome. Atencao: ?nome= so casa com o INICIO do nome — mande o nome completo.',
      busca: nomeBusca,
      status_busca: busca.status,
      dica: 'Use modo=lista para ver todos os produtos que tem composicao.',
    })
  }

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

  esperar()
  const est = chamar('/produtos/estruturas/' + alvo.id)
  const brutos =
    est.status >= 200 && est.status < 300 && est.corpo && est.corpo.data
      ? est.corpo.data.componentes || []
      : []

  // Resolver os nomes: a estrutura so traz o id de cada componente.
  const ids = []
  for (let i = 0; i < brutos.length; i++) {
    const id = (brutos[i] && brutos[i].produto && brutos[i].produto.id) || brutos[i].idProduto
    if (id) ids.push(id)
  }

  const nomes = {}
  const codigos = {}
  if (ids.length) {
    esperar()
    let urlIds = '/produtos?limite=100&idsProdutos%5B%5D='
    for (let i = 0; i < ids.length; i++) {
      urlIds = urlIds + (i === 0 ? '' : '&idsProdutos%5B%5D=') + ids[i]
    }
    const rn = chamar(urlIds)
    const arrn = rn.corpo && Array.isArray(rn.corpo.data) ? rn.corpo.data : []
    for (let i = 0; i < arrn.length; i++) {
      nomes[String(arrn[i].id)] = arrn[i].nome || ''
      codigos[String(arrn[i].id)] = arrn[i].codigo || ''
    }
  }

  const comps = []
  for (let i = 0; i < brutos.length; i++) {
    const c = brutos[i] || {}
    const id = (c.produto && c.produto.id) || c.idProduto || null
    comps.push({
      produto_id: id,
      codigo: codigos[String(id)] || '',
      nome: nomes[String(id)] || '',
      nome_resolvido: !!nomes[String(id)],
      quantidade: c.quantidade,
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
