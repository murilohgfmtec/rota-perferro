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
 * QUARTO DETALHE (08/12/2026, pedido do Nox): buscar por nome e ambiguo porque
 * o Bling devolve as variantes — "CP840" vinha com CP840Z (15994159055) no
 * lugar do CP840 (15994159054). Agora aceita ?id=<id do produto no Bling>, o
 * mesmo id que ja vem em alvo.id e componentes[].produto_id, e o id tem
 * PRECEDENCIA sobre o nome: com id, NAO se busca por nome.
 *
 * NAO ESPERA NO HOOK: as pausas de 400 ms que existiam aqui foram removidas.
 * O JSVM roda os hooks numa thread so — laco de espera congela o SISTEMA
 * inteiro (runbook de 08/12/2026). Pelo mesmo motivo a consulta por id faz UMA
 * chamada ao Bling (o limite e 3 req/s na conta inteira; duas chamadas por
 * requisicao faziam a proxima vir 429).
 *
 * 429 NAO E "NAO EXISTE": quando o Bling recusa ritmo, a resposta traz
 * falha_de_ritmo=true e o motivo diz isso. Dizer ausencia nesse caso faria o
 * Nox abandonar um modelo que existe.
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
  // ID DO PRODUTO: precedencia sobre o nome. ?id= e o id do Bling (alvo.id).
  // ?produto_id= e aceito como sinonimo.
  const idPedido = String(q.get('id') || q.get('produto_id') || '').trim()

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

  // MODO produto: com ?id= le direto pelo id; sem id, busca pelo nome (prefixo).
  let busca = null
  let lista = []
  const achados = []
  let alvo = null
  let origemBusca = ''

  if (idPedido) {
    // ID TEM PRECEDENCIA: quando vem id, NAO se busca por nome. Uma chamada so.
    // A segunda tentativa por ?idsProdutos[]= fica atras de &dupla=1: cada
    // consulta extra consome o ritmo do Bling (3 req/s na conta inteira).
    busca = chamar('/produtos/' + encodeURIComponent(idPedido))
    let p = busca.corpo && busca.corpo.data ? busca.corpo.data : null
    let origem = 'produtos/{id}'
    let statusLote = null

    if ((!p || !p.id) && String(q.get('dupla') || '') === '1') {
      const emLote = chamar(
        '/produtos?limite=100&idsProdutos%5B%5D=' + encodeURIComponent(idPedido),
      )
      statusLote = emLote.status
      const listaEmLote = emLote.corpo && Array.isArray(emLote.corpo.data) ? emLote.corpo.data : []
      for (let i = 0; i < listaEmLote.length; i++) {
        if (String(listaEmLote[i].id) === String(idPedido)) {
          p = listaEmLote[i]
          origem = 'produtos?idsProdutos[]='
          break
        }
      }
    }

    if (!p || !p.id) {
      // 429 / rede NAO significam "nao existe". Dizer ausencia quando o Bling
      // so recusou ritmo faria o Nox abandonar um modelo que existe.
      const st1 = busca.status
      const st2 = statusLote
      const ritmo =
        st1 === 429 ||
        st1 === 0 ||
        st1 >= 500 ||
        st2 === 429 ||
        st2 === 0 ||
        (st2 !== null && st2 >= 500)
      return e.json(200, {
        ok: false,
        motivo: ritmo
          ? 'O Bling recusou a consulta agora (429/limite de ritmo ou falha de rede). Nao quer dizer que o produto nao exista: repita em alguns segundos.'
          : 'Produto nao encontrado no Bling para esse id.',
        busca: 'id=' + idPedido,
        id_consultado: idPedido,
        status_busca: st1,
        status_busca_lote: st2,
        falha_de_ritmo: ritmo,
        dica: 'Use o id de alvo.id ou componentes[].produto_id de uma consulta por nome (modo produto).',
      })
    }

    origemBusca = origem
    lista = [p]
  } else {
    busca = chamar('/produtos?nome=' + encodeURIComponent(nomeBusca) + '&limite=10')
    lista = busca.corpo && Array.isArray(busca.corpo.data) ? busca.corpo.data : []
  }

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
    const stBusca = busca.status
    const ritmo = stBusca === 429 || stBusca === 0 || stBusca >= 500
    return e.json(200, {
      ok: false,
      motivo: ritmo
        ? 'O Bling recusou a consulta agora (429/limite de ritmo ou falha de rede). Nao quer dizer que o produto nao exista: repita em alguns segundos.'
        : idPedido
          ? 'O Bling nao devolveu o produto desse id.'
          : 'Nenhum produto com esse nome. Atencao: ?nome= so casa com o INICIO do nome — mande o nome completo.',
      busca: idPedido ? 'id=' + idPedido : nomeBusca,
      id_consultado: idPedido || null,
      status_busca: stBusca,
      falha_de_ritmo: ritmo,
      dica: 'Use modo=lista para ver todos os produtos que tem composicao.',
    })
  }

  alvo = achados[0]
  if (!idPedido) {
    // Melhor candidato: nome que TERMINA no termo vence o que tem sufixo
    // depois dele ("... CP840" vence "... CP840Z") e o nome mais curto
    // desempata. Antes bastava conter o termo, e vinha a variante errada.
    const termo = nomeBusca.toUpperCase()
    let melhorNota = -1
    for (let i = 0; i < achados.length; i++) {
      const nomeAlvo = String(achados[i].nome || '').toUpperCase()
      let nota = 0
      if (nomeAlvo === termo) nota = 3
      else if (nomeAlvo.slice(-termo.length) === termo) nota = 2
      else if (nomeAlvo.indexOf(termo) >= 0) nota = 1
      if (
        nota > melhorNota ||
        (nota === melhorNota && nomeAlvo.length < String(alvo.nome || '').length)
      ) {
        melhorNota = nota
        alvo = achados[i]
      }
    }
  }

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

  const estruturaOk = est.status >= 200 && est.status < 300
  const estRitmo = est.status === 429 || est.status === 0 || est.status >= 500

  return e.json(200, {
    ok: estruturaOk,
    status_estrutura: est.status,
    falha_de_ritmo: estRitmo,
    motivo: estruturaOk
      ? ''
      : estRitmo
        ? 'O Bling recusou a leitura da estrutura agora (429/limite de ritmo ou falha de rede). Repita em alguns segundos — nao quer dizer que o produto nao tenha composicao.'
        : est.status === 404
          ? 'O Bling respondeu 404 na estrutura deste produto: pode nao ter composicao cadastrada, ou o endpoint recusou. Confirmar com o id certo antes de concluir.'
          : 'A leitura da estrutura falhou; ver erro_estrutura e status_estrutura.',
    busca: idPedido ? 'id=' + idPedido : nomeBusca,
    id_consultado: idPedido || null,
    origem_busca: origemBusca,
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
