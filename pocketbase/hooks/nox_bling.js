/// <reference path="../pb_data/types.d.ts" />

/**
 * BACKEND DO NOX — leitura do Bling para PRODUTOS, COMPOSIÇÃO e ESTOQUE.
 *
 * PEDIDO DO DONO (08/12/2026): o Nox é um assistente novo, dedicado SÓ ao
 * Bling — produtos, peças, composição, duplicados, estoque, ordens de produção
 * e pedidos de venda. Ele NÃO usa a tela do Rota e não deve enxergar cliente,
 * OS nem financeiro.
 *
 * POR QUE ESTAS ROTAS VIVEM AQUI
 * O plano não permite criar projeto novo no Skip ("Upgrade your plan"), e este
 * projeto já tem o OAuth do Bling resolvido: token cifrado, renovação com
 * trava, retry de 429. Refazer isso num projeto novo seria trabalho sem ganho.
 *
 * O QUE ISSO CUSTA, e é preciso ser honesto: o Nox passa a falar com o backend
 * do Rota. A separação é feita por AUTORIZAÇÃO, não por infraestrutura:
 *
 *   - as rotas daqui exigem o header `X-Nox-Token` (secret NOX_TOKEN);
 *   - NÃO exigem sessão de usuário, então o Nox não precisa de conta;
 *   - nenhuma rota daqui lê coleção do Rota: só o token do Bling e o ERP;
 *   - nenhuma rota daqui devolve dado pessoal de cliente além do nome que já
 *     vem no pedido.
 *
 * ESCRITA (14/12/2026): o dono autorizou escrita de PRODUTO e COMPOSIÇÃO para
 * o Nox. O escopo é fechado de propósito: pedido de venda, ordem de produção e
 * situação de pedido continuam só em `bling_escrita.js`, com login de admin —
 * são operações fiscais. Toda escrita do Nox grava em `bling_escritas` com
 * usuario_nome "Nox (token)", e a simulação continua obrigatória.
 *
 * SE UM DIA houver projeto próprio, este arquivo é o que se leva: sem coleção
 * do Rota, sem tela, sem regra de negócio de OS.
 *
 * DECISÕES DE PROJETO
 *  - AS ROTAS DE LEITURA NÃO GRAVAM EM COLEÇÃO. Tudo é lido na hora. Cache
 *    viraria mais uma coisa para dessincronizar, e o problema que o Nox
 *    investiga é justamente dado velho/duplicado no ERP.
 *  - TODA RESPOSTA DIZ O QUE NÃO CONSEGUIU. Endpoint que falha devolve o status
 *    real em `problemas`, nunca lista vazia silenciosa — lista vazia parece
 *    "não existe" e é a mentira mais cara neste tipo de trabalho.
 *
 * ARMADILHAS DO JSVM QUE ESTE ARQUIVO RESPEITA
 *  - função no topo do arquivo NÃO é visível dentro do callback: tudo inline;
 *  - `pathParam` não existe: parâmetro vem por query string.
 */

/**
 * DIAGNÓSTICO — o que o Bling responde HOJE com o token atual.
 *
 * O Nox precisa saber onde está pisando antes de investigar estoque. Esta rota
 * testa, um por um, os endpoints que ele vai usar e devolve o status real de
 * cada. Assim "não achei estoque" nunca vira suposição: ou o endpoint respondeu
 * (e o dado é confiável) ou está listado em `problemas` com o código do erro.
 */
routerAdd('GET', '/backend/v1/nox/diagnostico', (e) => {
  // AUTORIZAÇÃO DO NOX: token próprio. Explicação completa no topo do arquivo.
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
  if (!segredo) {
    return e.json(500, {
      error: 'BLING_CLIENT_SECRET ausente: o OAuth do Bling não está configurado.',
    })
  }
  const chave = $security.sha256(segredo).slice(0, 32)

  let accessToken = ''
  try {
    const cfg = $app.findFirstRecordByFilter('bling_config', 'chave = {:c}', { c: 'bling' })
    const bruto = cfg.getString('access_token_cifrado') || ''
    if (bruto) accessToken = $security.decrypt(bruto, chave)
  } catch (_) {}
  if (!accessToken) accessToken = $secrets.get('BLING_ACCESS_TOKEN') || ''

  if (!accessToken) {
    return e.json(401, {
      error: 'Bling sem token válido. O dono precisa reautorizar antes de usar o Nox.',
    })
  }

  const cab = { Authorization: 'Bearer ' + accessToken, Accept: 'application/json' }

  /**
   * CAMINHOS CONFERIDOS NO OPENAPI OFICIAL DO BLING.
   *
   * Eu havia SUPOSTO `/estoques/saldos?limite=5` e `/produtos/estruturas` como
   * listagem. Estava errado, e o teste provou:
   *   - `/estoques/saldos` EXIGE `idsProdutos[]` (sem ele responde 400, não 404);
   *   - composição é POR PRODUTO: `/produtos/estruturas/{id}`.
   * Supor endpoint é o mesmo erro de supor dado.
   */
  let idProdutoExemplo = 0
  try {
    const rp = $http.send({
      url: BASE + '/produtos?tipo=E&pagina=1&limite=1',
      method: 'GET',
      headers: cab,
      timeout: 25,
    })
    if (rp.statusCode >= 200 && rp.statusCode < 300) {
      const lista = (rp.json && rp.json.data) || []
      if (lista.length && lista[0].id) idProdutoExemplo = Number(lista[0].id)
    }
  } catch (_) {}

  const sondas = [
    { recurso: 'depositos', caminho: '/depositos' },
    { recurso: 'produtos', caminho: '/produtos?pagina=1&limite=5' },
    {
      recurso: 'estoques_saldos',
      caminho: idProdutoExemplo ? '/estoques/saldos?idsProdutos%5B%5D=' + idProdutoExemplo : '',
    },
    { recurso: 'ordens_producao', caminho: '/ordens-producao?pagina=1&limite=5' },
    { recurso: 'pedidos_venda', caminho: '/pedidos/vendas?pagina=1&limite=5' },
    { recurso: 'situacoes_modulos', caminho: '/situacoes/modulos' },
    {
      recurso: 'estrutura_produto',
      caminho: idProdutoExemplo ? '/produtos/estruturas/' + idProdutoExemplo : '',
    },
    { recurso: 'nfe', caminho: '/nfe?pagina=1&limite=5' },
    { recurso: 'pedidos_compra', caminho: '/pedidos/compras?pagina=1&limite=5' },
  ]

  const respostas = []
  const problemas = []
  for (let i = 0; i < sondas.length; i++) {
    let st = 0
    let amostra = ''
    let qtd = null
    try {
      const r = $http.send({
        url: BASE + sondas[i].caminho,
        method: 'GET',
        headers: cab,
        timeout: 25,
      })
      st = r.statusCode
      let corpo = r.json || {}
      if (Array.isArray(corpo.data)) qtd = corpo.data.length
      else if (corpo.data && typeof corpo.data === 'object') qtd = 1
      try {
        const bruto = typeof r.body === 'string' ? r.body : JSON.stringify(r.body || {})
        amostra = String(bruto).slice(0, 160)
      } catch (_) {}
    } catch (err) {
      st = 0
      amostra = String(err)
    }

    const ok = st >= 200 && st < 300
    respostas.push({ recurso: sondas[i].recurso, status: st, ok: ok, itens: qtd })
    if (!ok) {
      problemas.push({
        recurso: sondas[i].recurso,
        status: st,
        amostra: amostra,
        leitura:
          st === 401
            ? 'Token recusado: precisa reautorizar o Bling.'
            : st === 403
              ? 'Sem escopo para este recurso: ajustar no aplicativo do Bling (atenção: mudar escopo revoga os tokens).'
              : st === 404
                ? 'Endpoint não existe nesta API ou o caminho mudou.'
                : 'Ver a amostra para o motivo real.',
      })
    }
  }

  const funcionam = respostas
    .filter(function (x) {
      return x.ok
    })
    .map(function (x) {
      return x.recurso
    })

  return e.json(200, {
    ok: problemas.length === 0,
    token: {
      origem: 'bling_config (cifrado) ou secret de semente',
      expira_em: (function () {
        try {
          const c = $app.findFirstRecordByFilter('bling_config', 'chave = {:c}', { c: 'bling' })
          return c.getString('expira_em') || ''
        } catch (_) {
          return ''
        }
      })(),
    },
    recursos_ok: funcionam,
    respostas: respostas,
    problemas: problemas,
    serve_para: {
      produtos_e_composicao: funcionam.indexOf('produtos') >= 0,
      estoque: funcionam.indexOf('estoques_saldos') >= 0 || funcionam.indexOf('estoques') >= 0,
      ordens_de_producao: funcionam.indexOf('ordens_producao') >= 0,
      pedidos_de_venda: funcionam.indexOf('pedidos_venda') >= 0,
      notas_de_entrada: funcionam.indexOf('nfe') >= 0,
      composicao_por_produto: funcionam.indexOf('estrutura_produto') >= 0,
    },
    consultado_em: new Date().toISOString(),
  })
})

/**
 * PRODUTOS DO BLING AO VIVO — com agrupamento de duplicados.
 */
routerAdd('GET', '/backend/v1/nox/produtos', (e) => {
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
  if (!accessToken) return e.json(401, { error: 'Bling sem token válido. Reautorize.' })

  // Normalização inline (JSVM não enxerga função de topo).
  const normalizar = function (txt) {
    let s = String(txt || '').toUpperCase()
    s = s
      .replace(/[ÁÀÂÃÄ]/g, 'A')
      .replace(/[ÉÈÊË]/g, 'E')
      .replace(/[ÍÌÎÏ]/g, 'I')
      .replace(/[ÓÒÔÕÖ]/g, 'O')
      .replace(/[ÚÙÛÜ]/g, 'U')
      .replace(/Ç/g, 'C')
      .replace(/[^A-Z0-9 ,.X]/g, ' ')
    return s.replace(/\s+/g, ' ').trim()
  }
  const compactar = function (txt) {
    return normalizar(txt).replace(/[^A-Z0-9]/g, '')
  }
  const medidas = function (txt) {
    const n = normalizar(txt)
    const partes = n.split(/\s*X\s*/)
    const seq = []
    for (let i = 0; i < partes.length; i++) {
      const m = partes[i].trim().match(/([0-9]+[.,][0-9]+)|([0-9]+)/)
      if (!m) continue
      let v = 0
      if (m[1]) v = parseFloat(m[1].replace(',', '.')) * 100
      else v = parseInt(m[2], 10)
      if (!isNaN(v) && v > 0 && v < 1000) seq.push(Math.round(v))
    }
    return seq
  }

  const q = e.request.url.query()
  const paginas = Math.min(Number(q.get('paginas') || 20), 50)
  const soDuplicados = String(q.get('duplicados') || '') === '1'
  const busca = normalizar(String(q.get('busca') || ''))

  const cab = { Authorization: 'Bearer ' + accessToken, Accept: 'application/json' }
  const produtos = []
  const problemas = []
  let paginasLidas = 0

  for (let pagina = 1; pagina <= paginas; pagina++) {
    let r = null
    try {
      r = $http.send({
        url: BASE + '/produtos?pagina=' + pagina + '&limite=100',
        method: 'GET',
        headers: cab,
        timeout: 30,
      })
    } catch (err) {
      problemas.push({ onde: 'produtos pagina ' + pagina, erro: String(err) })
      break
    }

    if (r.statusCode === 429) {
      problemas.push({
        onde: 'produtos pagina ' + pagina,
        status: 429,
        erro: 'Limite do Bling: repetir em alguns segundos.',
      })
      break
    }
    if (r.statusCode === 401) {
      problemas.push({ onde: 'produtos', status: 401, erro: 'Token recusado: reautorize.' })
      break
    }
    if (r.statusCode === 403) {
      problemas.push({
        onde: 'produtos',
        status: 403,
        erro: 'Sem escopo de produtos no aplicativo do Bling.',
      })
      break
    }
    if (r.statusCode < 200 || r.statusCode >= 300) {
      problemas.push({ onde: 'produtos pagina ' + pagina, status: r.statusCode })
      break
    }

    const dados = (r.json && r.json.data) || []
    paginasLidas++
    if (!dados.length) break
    for (let i = 0; i < dados.length; i++) {
      const p = dados[i] || {}
      const nome = String(p.nome || '')
      const desc = String(p.descricaoCurta || '')
      const item = {
        bling_id: String(p.id || ''),
        nome: nome,
        codigo: String(p.codigo || ''),
        descricao_curta: desc,
        unidade: String(p.unidade || ''),
        tipo: String(p.tipo || ''),
        situacao: String(p.situacao || ''),
        preco: Number(p.preco || 0),
        formato: String(p.formato || ''),
        nome_norm: compactar(nome),
        descricao_norm: compactar(desc),
        medidas: medidas(nome + ' ' + desc),
      }
      if (busca) {
        const alvo = compactar(nome + ' ' + String(p.codigo || ''))
        if (alvo.indexOf(busca.replace(/[^A-Z0-9]/g, '')) < 0) continue
      }
      produtos.push(item)
    }
    if (dados.length < 100) break
  }

  const gruposCodigo = {}
  const gruposNome = {}
  const gruposDescricao = {}
  for (let i = 0; i < produtos.length; i++) {
    const p = produtos[i]
    if (p.codigo) {
      if (!gruposCodigo[p.codigo]) gruposCodigo[p.codigo] = []
      gruposCodigo[p.codigo].push(p)
    }
    if (p.nome_norm) {
      if (!gruposNome[p.nome_norm]) gruposNome[p.nome_norm] = []
      gruposNome[p.nome_norm].push(p)
    }
    if (p.descricao_norm) {
      if (!gruposDescricao[p.descricao_norm]) gruposDescricao[p.descricao_norm] = []
      gruposDescricao[p.descricao_norm].push(p)
    }
  }

  const montarGrupos = function (mapa, criterio) {
    const saida = []
    for (const chave in mapa) {
      if (mapa[chave].length < 2) continue
      const itens = []
      for (let i = 0; i < mapa[chave].length; i++) {
        const p = mapa[chave][i]
        itens.push({
          bling_id: p.bling_id,
          nome: p.nome,
          codigo: p.codigo,
          descricao_curta: p.descricao_curta,
          preco: p.preco,
          situacao: p.situacao,
          medidas_cm: p.medidas,
        })
      }
      let medidasDivergem = false
      for (let i = 1; i < itens.length; i++) {
        const a = itens[0].medidas_cm.join('-')
        const b = itens[i].medidas_cm.join('-')
        if (a !== b && (a !== '' || b !== '')) medidasDivergem = true
      }
      saida.push({
        criterio: criterio,
        chave: chave,
        quantidade: itens.length,
        medidas_divergem: medidasDivergem,
        aviso: medidasDivergem
          ? 'AS MEDIDAS DIFEREM: provavelmente são peças DIFERENTES com nome/código repetido. NÃO apagar sem conferir.'
          : 'Mesmo nome/código e mesmas medidas: forte candidato a cadastro repetido.',
        itens: itens,
      })
    }
    saida.sort(function (a, b) {
      return b.quantidade - a.quantidade
    })
    return saida
  }

  const dupCodigo = montarGrupos(gruposCodigo, 'codigo_igual')
  const dupNome = montarGrupos(gruposNome, 'nome_igual')
  const dupDesc = montarGrupos(gruposDescricao, 'descricao_igual')

  const vistos = {}
  let itensDuplicados = 0
  const todos = dupCodigo.concat(dupNome).concat(dupDesc)
  for (let i = 0; i < todos.length; i++) {
    for (let k = 0; k < todos[i].itens.length; k++) {
      const id = todos[i].itens[k].bling_id
      if (!vistos[id]) {
        vistos[id] = true
        itensDuplicados++
      }
    }
  }

  if (soDuplicados) {
    return e.json(200, {
      ok: problemas.length === 0,
      produtos_lidos: produtos.length,
      paginas_lidas: paginasLidas,
      itens_duplicados: itensDuplicados,
      grupos_por_codigo: dupCodigo,
      grupos_por_nome: dupNome,
      grupos_por_descricao: dupDesc,
      problemas: problemas,
    })
  }

  return e.json(200, {
    ok: problemas.length === 0,
    produtos_lidos: produtos.length,
    paginas_lidas: paginasLidas,
    resumo: {
      itens_duplicados: itensDuplicados,
      grupos_por_codigo: dupCodigo.length,
      grupos_por_nome: dupNome.length,
      grupos_por_descricao: dupDesc.length,
    },
    duplicados: {
      por_codigo: dupCodigo,
      por_nome: dupNome,
      por_descricao: dupDesc,
    },
    produtos: produtos,
    problemas: problemas,
    como_ler:
      'medidas_cm vazio quer dizer que o nome não declara dimensão. medidas_divergem=true dentro de um grupo avisa que os itens NÃO são a mesma peça.',
  })
})

/**
 * BAIXA DE ESTOQUE — pedidos de venda e ordens de produção, um por um.
 */
routerAdd('GET', '/backend/v1/nox/baixas', (e) => {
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
  if (!accessToken) return e.json(401, { error: 'Bling sem token válido. Reautorize.' })

  const cab = { Authorization: 'Bearer ' + accessToken, Accept: 'application/json' }
  const q = e.request.url.query()
  const dias = Math.min(Number(q.get('dias') || 30), 365)
  const comItens = String(q.get('itens') || '1') === '1'
  const tetoItens = Math.min(Number(q.get('teto_itens') || 15), 40)

  const de = new Date(Date.now() - dias * 86400000).toISOString().slice(0, 10)
  const ate = new Date().toISOString().slice(0, 10)

  const problemas = []

  const pedidos = []
  for (let pagina = 1; pagina <= 10; pagina++) {
    let r = null
    try {
      r = $http.send({
        url:
          BASE +
          '/pedidos/vendas?dataInicial=' +
          de +
          '&dataFinal=' +
          ate +
          '&limite=100&pagina=' +
          pagina,
        method: 'GET',
        headers: cab,
        timeout: 30,
      })
    } catch (err) {
      problemas.push({ onde: 'pedidos pagina ' + pagina, erro: String(err) })
      break
    }
    if (r.statusCode === 429) {
      problemas.push({ onde: 'pedidos pagina ' + pagina, status: 429, erro: 'Limite do Bling.' })
      break
    }
    if (r.statusCode < 200 || r.statusCode >= 300) {
      problemas.push({ onde: 'pedidos', status: r.statusCode })
      break
    }
    const arr = (r.json && r.json.data) || []
    if (!arr.length) break
    for (let i = 0; i < arr.length; i++) pedidos.push(arr[i])
    if (arr.length < 100) break
  }

  const pedidosSaida = []
  for (let i = 0; i < pedidos.length; i++) {
    const p = pedidos[i]
    const item = {
      numero: p.numero,
      id: p.id,
      data: String(p.data || '').slice(0, 10),
      total: Number(p.total || 0),
      situacao_id: p.situacao ? Number(p.situacao.id || 0) : 0,
      cliente: (p.contato && p.contato.nome) || '',
      tem_deposito: false,
      deposito_id: null,
      qtd_itens: null,
      motivo_provavel: '',
    }
    if (comItens && i < tetoItens) {
      try {
        const d = $http.send({
          url: BASE + '/pedidos/vendas/' + p.id,
          method: 'GET',
          headers: cab,
          timeout: 30,
        })
        if (d.statusCode >= 200 && d.statusCode < 300) {
          const det = (d.json && d.json.data) || {}
          const dep = det.deposito || det.depositoId || null
          item.tem_deposito = !!dep
          item.deposito_id = dep && dep.id ? Number(dep.id) : dep ? Number(dep) : null
          item.qtd_itens = Array.isArray(det.itens) ? det.itens.length : 0
          item.motivo_provavel =
            item.qtd_itens === 0
              ? 'Pedido SEM itens: não há o que baixar.'
              : !item.tem_deposito
                ? 'Pedido SEM depósito: o ERP não sabe de onde sair.'
                : 'Tem itens e depósito: deve baixar ao ser atendido.'
        } else if (d.statusCode === 429) {
          item.motivo_provavel = 'Limite do Bling atingido: detalhe não lido nesta rodada.'
        } else {
          item.motivo_provavel = 'Detalhe recusado pelo Bling (' + d.statusCode + ').'
        }
      } catch (err) {
        item.motivo_provavel = 'Falha ao ler detalhe: ' + String(err)
      }
    }
    pedidosSaida.push(item)
  }

  const ops = []
  for (let pagina = 1; pagina <= 5; pagina++) {
    let r = null
    try {
      r = $http.send({
        url: BASE + '/ordens-producao?pagina=' + pagina + '&limite=100',
        method: 'GET',
        headers: cab,
        timeout: 30,
      })
    } catch (err) {
      problemas.push({ onde: 'ordens-producao pagina ' + pagina, erro: String(err) })
      break
    }
    if (r.statusCode === 429) {
      problemas.push({ onde: 'ordens-producao', status: 429, erro: 'Limite do Bling.' })
      break
    }
    if (r.statusCode < 200 || r.statusCode >= 300) {
      problemas.push({ onde: 'ordens-producao', status: r.statusCode })
      break
    }
    const arr = (r.json && r.json.data) || []
    if (!arr.length) break
    for (let i = 0; i < arr.length; i++) {
      const o = arr[i] || {}
      ops.push({
        id: o.id,
        numero: o.numero,
        situacao: (o.situacao && (o.situacao.valor || o.situacao.nome)) || '',
        prev_inicio: String(o.dataInicio || '').slice(0, 10),
        prev_fim: String(o.dataFim || '').slice(0, 10),
        tem_origem: !!o.idOrigem,
        tem_destino: !!o.idDestino,
        deposito_id: o.idDestino || null,
        motivo_provavel:
          o.idDestino && o.idOrigem
            ? 'Tem origem e destino: pode movimentar entre depósitos.'
            : 'SEM origem e/ou destino: ordem de produção não movimenta estoque.',
      })
    }
    if (arr.length < 100) break
  }

  const pedidosComDeposito = pedidosSaida.filter(function (x) {
    return x.tem_deposito
  }).length
  const pedidosSemItens = pedidosSaida.filter(function (x) {
    return x.qtd_itens === 0
  }).length
  const opsComDestino = ops.filter(function (x) {
    return x.tem_destino
  }).length

  return e.json(200, {
    ok: problemas.length === 0,
    periodo: { de: de, ate: ate },
    pedidos: {
      lidos: pedidosSaida.length,
      com_deposito: pedidosComDeposito,
      sem_itens: pedidosSemItens,
      detalhes_lidos: Math.min(pedidosSaida.length, comItens ? tetoItens : 0),
      itens: pedidosSaida,
    },
    ordens_producao: {
      lidas: ops.length,
      com_destino: opsComDestino,
      sem_destino: ops.length - opsComDestino,
      itens: ops,
    },
    conclusao:
      opsComDestino === 0 && ops.length > 0
        ? 'CONFIRMADO no dado de hoje: nenhuma OP tem destino — ordem de produção NÃO baixa estoque. Quem baixa é o pedido de venda, pelo depósito.'
        : 'Há OP com destino: conferir caso a caso antes de concluir.',
    problemas: problemas,
    aviso:
      pedidosSaida.length > (comItens ? tetoItens : 0)
        ? 'Só os primeiros ' +
          (comItens ? tetoItens : 0) +
          ' pedidos tiveram o detalhe lido (limite de 3 req/s do Bling). Rode de novo com itens=0 ou aumente teto_itens.'
        : '',
    consultado_em: new Date().toISOString(),
  })
})

// ===========================================================================
// 4) ESCRITA NO BLING PELO NOX — liberada pelo dono em 14/12/2026
// ===========================================================================
//
// O QUE MUDOU: ate aqui o Nox era SOMENTE LEITURA, e por isso ele respondeu ao
// dono que "nao estava habilitado" para alterar a composicao do CP1400. Estava
// certo: a rota nao existia. O dono autorizou a liberacao.
//
// COMO O NOX SE IDENTIFICA: header X-Nox-Token, igual as rotas de leitura dele.
// Ele NAO tem conta no Rota e nao deve ter — escrita de ERP por bot so faz
// sentido com escopo fechado e auditoria.
//
// ESCOPO FECHADO: produto e composicao. Pedido de venda, ordem de producao e
// situacao de pedido continuam so em bling_escrita.js, exigindo login de
// administrador. Sao operacoes fiscais; nao entram aqui.
//
// AUDITORIA: toda chamada grava em bling_escritas com usuario_nome
// "Nox (token)", deu certo ou nao. E como o dono sabera o que o Nox mexeu.
//
// SIMULACAO CONTINUA OBRIGATORIA: sem confirmar:true nada vai ao Bling.
// Vale para o Nox tambem — e a mesma regra do admin, nao punicao.
//
// SEM requireAuth NAS DUAS ROTAS NOVAS (14/12/2026, medido): com ele, o token
// do Nox levava 401 "requires valid record authorization token" — o middleware
// roda ANTES do callback e recusa antes de o header X-Nox-Token ser olhado.
// A autorizacao e feita DENTRO do callback, igual as rotas de leitura do Nox
// (nox_estrutura.js, nox_notas.js). Quem nao apresenta token nem e admin leva
// 403 dali. Medido: token do Nox -> 200; sem token -> 403; admin -> 200.

routerAdd('POST', '/backend/v1/nox/produto', (e) => {
  const segredoNox = $secrets.get('NOX_TOKEN') || ''
  const veioDoNox = segredoNox !== '' && e.request.header.get('X-Nox-Token') === segredoNox
  const ehAdmin = !!e.auth?.id && e.auth.getString('role') === 'admin'
  if (!veioDoNox && !ehAdmin) {
    return e.forbiddenError(
      'Escrita no Bling: apresente o token do Nox ou entre como administrador.',
    )
  }

  const BASE_BLING = 'https://api.bling.com.br/Api/v3'
  const segredo = $secrets.get('BLING_CLIENT_SECRET') || ''
  const chave = $security.sha256(segredo).slice(0, 32)
  let accessToken = ''
  try {
    const cfg = $app.findFirstRecordByFilter('bling_config', 'chave = {:c}', { c: 'bling' })
    const bruto = cfg.getString('access_token_cifrado') || ''
    if (bruto) accessToken = $security.decrypt(bruto, chave)
  } catch (_) {}
  if (!accessToken) accessToken = $secrets.get('BLING_ACCESS_TOKEN') || ''

  const registrar = function (dados) {
    try {
      const col = $app.findCollectionByNameOrId('bling_escritas')
      const reg = new Record(col)
      reg.set('tipo', 'produto_nox')
      reg.set('referencia', String(dados.referencia || '').slice(0, 120))
      reg.set('status', dados.status || 'erro')
      reg.set('bling_id', String(dados.bling_id || ''))
      reg.set('bling_numero', '')
      reg.set('bling_situacao', '')
      reg.set('erro', String(dados.erro || '').slice(0, 1000))
      reg.set('criado_em', new Date().toISOString())
      reg.set('usuario_id', veioDoNox ? 'nox_token' : e.auth.id)
      reg.set('usuario_nome', veioDoNox ? 'Nox (token)' : e.auth.getString('name') || '')
      reg.set('confirmado_pelo_usuario', !!dados.confirmado)
      try {
        reg.set('payload', dados.payload || {})
      } catch (_) {}
      try {
        reg.set('resposta', dados.resposta || {})
      } catch (_) {}
      $app.save(reg)
    } catch (erro) {
      $app.logger().error('nox produto: falha ao registrar', 'erro', String(erro))
    }
  }

  const body = e.requestInfo().body || {}
  const codigo = String(body.codigo || '').trim()
  const nome = String(body.nome || '').trim()
  const confirmar = body.confirmar === true

  if (!codigo) return e.json(400, { error: 'Informe o codigo do produto.' })
  if (!nome) return e.json(400, { error: 'Informe o nome do produto.' })

  const corpo = {
    nome: nome,
    codigo: codigo,
    tipo: String(body.tipo || 'P'),
    situacao: String(body.situacao || 'A'),
    formato: String(body.formato || 'S'),
  }
  if (body.preco !== undefined && body.preco !== null && body.preco !== '') {
    corpo.preco = Number(body.preco) || 0
  }
  if (body.unidade) corpo.unidade = String(body.unidade)
  if (body.descricao_curta) corpo.descricaoCurta = String(body.descricao_curta)
  if (body.peso_liquido !== undefined && body.peso_liquido !== null) {
    corpo.pesoLiquido = Number(body.peso_liquido) || 0
  }

  // Confere o codigo antes de criar: duplicata de produto e sujeira permanente.
  let existente = null
  if (accessToken) {
    try {
      const r = $http.send({
        url: BASE_BLING + '/produtos?codigo=' + encodeURIComponent(codigo) + '&limite=5',
        method: 'GET',
        headers: { Authorization: 'Bearer ' + accessToken, Accept: 'application/json' },
        timeout: 30,
      })
      const arr = r.json && Array.isArray(r.json.data) ? r.json.data : []
      for (let i = 0; i < arr.length; i++) {
        if (String(arr[i].codigo) === codigo) {
          existente = { id: arr[i].id, codigo: arr[i].codigo, nome: arr[i].nome }
          break
        }
      }
    } catch (_) {}
  }

  if (existente) {
    return e.json(409, {
      ok: false,
      error: 'Ja existe produto com esse codigo no Bling.',
      existente: existente,
      dica: 'Nao crie outro. Se a intencao era alterar composicao, use PUT /nox/composicao.',
    })
  }

  if (!confirmar) {
    return e.json(200, {
      ok: true,
      simulacao: true,
      metodo: 'POST',
      url: '/produtos',
      corpo_enviado: corpo,
      aviso: 'NADA foi enviado ao Bling. Repita com confirmar:true.',
      conferido: { codigo_livre_no_bling: true },
    })
  }

  if (!accessToken) {
    return e.json(400, { error: 'Bling sem token. Reautorize em /bling/autorizar.' })
  }

  let resposta = null
  let status = 0
  let textoErro = ''
  try {
    const r = $http.send({
      url: BASE_BLING + '/produtos',
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + accessToken,
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(corpo),
      timeout: 40,
    })
    status = r.statusCode
    resposta = r.json || null
    if (status >= 300) textoErro = JSON.stringify(resposta || {}).slice(0, 900)
  } catch (err) {
    textoErro = String(err)
  }

  const criado = resposta && resposta.data ? resposta.data : null
  const ok = status >= 200 && status < 300

  registrar({
    referencia: 'criar produto ' + codigo,
    status: ok ? 'ok' : 'erro',
    bling_id: criado && criado.id ? String(criado.id) : '',
    erro: textoErro,
    confirmado: true,
    payload: corpo,
    resposta: resposta || {},
  })

  if (!ok) {
    return e.json(400, {
      ok: false,
      status_bling: status,
      error: 'O Bling recusou a criacao do produto.',
      detalhe: textoErro,
      aviso:
        'NAO repita este POST. O produto pode ter sido criado mesmo com erro. Confira GET /produtos?codigo=' +
        encodeURIComponent(codigo) +
        ' antes.',
    })
  }

  return e.json(200, { ok: true, simulacao: false, criado: criado, status_bling: status })
})

// ---------------------------------------------------------------------------
// 5) PUT DE COMPOSICAO PELO NOX
// ---------------------------------------------------------------------------
// O PUT SUBSTITUI a lista inteira. E de proposito: 30 POSTs seguidos sao 30
// chances de falhar no meio e deixar a composicao pela metade. A simulacao
// devolve o diff com `removidos` para ninguem perder componente sem ver.

routerAdd('PUT', '/backend/v1/nox/composicao', (e) => {
  const segredoNox = $secrets.get('NOX_TOKEN') || ''
  const veioDoNox = segredoNox !== '' && e.request.header.get('X-Nox-Token') === segredoNox
  const ehAdmin = !!e.auth?.id && e.auth.getString('role') === 'admin'
  if (!veioDoNox && !ehAdmin) {
    return e.forbiddenError(
      'Escrita no Bling: apresente o token do Nox ou entre como administrador.',
    )
  }

  const BASE_BLING = 'https://api.bling.com.br/Api/v3'
  const segredo = $secrets.get('BLING_CLIENT_SECRET') || ''
  const chave = $security.sha256(segredo).slice(0, 32)
  let accessToken = ''
  try {
    const cfg = $app.findFirstRecordByFilter('bling_config', 'chave = {:c}', { c: 'bling' })
    const bruto = cfg.getString('access_token_cifrado') || ''
    if (bruto) accessToken = $security.decrypt(bruto, chave)
  } catch (_) {}
  if (!accessToken) accessToken = $secrets.get('BLING_ACCESS_TOKEN') || ''

  const registrar = function (dados) {
    try {
      const col = $app.findCollectionByNameOrId('bling_escritas')
      const reg = new Record(col)
      reg.set('tipo', 'composicao_nox')
      reg.set('referencia', String(dados.referencia || '').slice(0, 120))
      reg.set('status', dados.status || 'erro')
      reg.set('bling_id', String(dados.bling_id || ''))
      reg.set('bling_numero', '')
      reg.set('bling_situacao', '')
      reg.set('erro', String(dados.erro || '').slice(0, 1000))
      reg.set('criado_em', new Date().toISOString())
      reg.set('usuario_id', veioDoNox ? 'nox_token' : e.auth.id)
      reg.set('usuario_nome', veioDoNox ? 'Nox (token)' : e.auth.getString('name') || '')
      reg.set('confirmado_pelo_usuario', !!dados.confirmado)
      try {
        reg.set('payload', dados.payload || {})
      } catch (_) {}
      try {
        reg.set('resposta', dados.resposta || {})
      } catch (_) {}
      $app.save(reg)
    } catch (erro) {
      $app.logger().error('nox composicao: falha ao registrar', 'erro', String(erro))
    }
  }

  const body = e.requestInfo().body || {}
  const produtoId = String(body.produto_id || '').trim()
  const confirmar = body.confirmar === true
  const componentes = Array.isArray(body.componentes) ? body.componentes : []

  if (!produtoId) return e.json(400, { error: 'Informe produto_id.' })
  if (!componentes.length) {
    return e.json(400, { error: 'Informe componentes: [{ produto_id, quantidade }].' })
  }
  if (!accessToken) {
    return e.json(400, { error: 'Bling sem token. Reautorize em /bling/autorizar.' })
  }

  const problemas = []
  const vistos = {}
  const limpos = []
  for (let i = 0; i < componentes.length; i++) {
    const c = componentes[i] || {}
    const cid = String(c.produto_id || '').trim()
    const qtd = Number(c.quantidade)
    if (!cid) {
      problemas.push('Item ' + (i + 1) + ': sem produto_id.')
      continue
    }
    if (cid === produtoId) {
      problemas.push('Item ' + (i + 1) + ': o produto nao pode ser componente dele mesmo.')
      continue
    }
    if (isNaN(qtd) || qtd <= 0) {
      problemas.push('Item ' + (i + 1) + ' (' + cid + '): quantidade precisa ser maior que zero.')
      continue
    }
    vistos[cid] = (vistos[cid] || 0) + 1
    limpos.push({ produto_id: cid, quantidade: qtd })
  }

  if (problemas.length) {
    return e.json(400, { ok: false, error: 'A lista tem problema.', problemas: problemas })
  }

  const repetidos = []
  for (const k in vistos) {
    if (vistos[k] > 1) repetidos.push({ produto_id: k, vezes: vistos[k] })
  }

  const cab = { Authorization: 'Bearer ' + accessToken, Accept: 'application/json' }

  // ===== VALIDACAO DOS COMPONENTES NO BLING (14/12/2026) =====
  // ACHADO PELO NOX: o PUT aceitava id inexistente e devolvia 200 na
  // simulacao. Pior: com um id errado, o diff mostrava TODOS os componentes
  // atuais em `removidos` — um erro de digitcao apagava a composicao inteira.
  //
  // Agora a rota confere os ids no Bling ANTES de simular ou gravar, em LOTE
  // (uma requisicao para todos os ids via ?idsProdutos[]=). Se algum nao
  // existir, recusa com 400 e NAO simula — porque simulacao que mente e pior
  // que simulacao que falha.
  //
  // O produto-pai tambem e conferido: sem ele, o PUT criaria estrutura em
  // produto que nao existe? Nao: o Bling aceita o id da estrutura, mas um id
  // de produto errado gravaria na estrutura ERRADA.
  const naoEncontrados = []
  const paiExiste = (function () {
    try {
      const r = $http.send({
        url: BASE_BLING + '/produtos/' + encodeURIComponent(produtoId),
        method: 'GET',
        headers: { Authorization: 'Bearer ' + accessToken, Accept: 'application/json' },
        timeout: 30,
      })
      return r.statusCode >= 200 && r.statusCode < 300
    } catch (_) {
      return false
    }
  })()

  if (!paiExiste) {
    return e.json(400, {
      ok: false,
      error: 'O produto ' + produtoId + ' nao existe no Bling (ou o Bling nao respondeu).',
      aviso: 'Nada foi simulado nem gravado. Confira o id do produto antes de repetir.',
    })
  }

  if (limpos.length) {
    let urlIds = '/produtos?limite=100&idsProdutos%5B%5D=' + limpos[0].produto_id
    for (let i = 1; i < limpos.length; i++) {
      urlIds = urlIds + '&idsProdutos%5B%5D=' + limpos[i].produto_id
    }
    let achadosIds = []
    let statusIds = 0
    try {
      const r = $http.send({
        url: BASE_BLING + urlIds,
        method: 'GET',
        headers: { Authorization: 'Bearer ' + accessToken, Accept: 'application/json' },
        timeout: 40,
      })
      statusIds = r.statusCode
      achadosIds = r.json && Array.isArray(r.json.data) ? r.json.data : []
    } catch (_) {}

    // Se o lote falhou (429/5xx), NAO concluo que nao existem: isso seria
    // dizer que um produto sumiu so porque o Bling pediu ritmo.
    if (statusIds < 200 || statusIds >= 300) {
      return e.json(503, {
        ok: false,
        error: 'Nao consegui conferir os componentes no Bling agora (status ' + statusIds + ').',
        aviso:
          'Nada foi simulado nem gravado. Repita em alguns segundos — nao quer dizer que os ids estejam errados.',
      })
    }

    const existe = {}
    for (let i = 0; i < achadosIds.length; i++) existe[String(achadosIds[i].id)] = true
    for (let i = 0; i < limpos.length; i++) {
      if (!existe[String(limpos[i].produto_id)]) naoEncontrados.push(limpos[i].produto_id)
    }
  }

  if (naoEncontrados.length) {
    return e.json(400, {
      ok: false,
      error:
        'Estes produto_id NAO existem no Bling (ou nao vieram na conferencia): ' +
        naoEncontrados.join(', ') +
        '.',
      nao_encontrados: naoEncontrados,
      aviso:
        'Nada foi simulado nem gravado. Corrija a lista e repita. Atencao: com id errado, o diff marcaria TODOS os componentes atuais como removidos — este teste existe para impedir isso.',
    })
  }

  let atuais = []
  let statusAtual = 0
  try {
    const r = $http.send({
      url: BASE_BLING + '/produtos/estruturas/' + encodeURIComponent(produtoId),
      method: 'GET',
      headers: cab,
      timeout: 30,
    })
    statusAtual = r.statusCode
    const est = r.json && r.json.data ? r.json.data : null
    const brutos = est && est.componentes ? est.componentes : []
    for (let i = 0; i < brutos.length; i++) {
      const c = brutos[i] || {}
      const cid = (c.produto && c.produto.id) || c.idProduto || null
      if (cid) atuais.push({ produto_id: String(cid), quantidade: Number(c.quantidade) || 0 })
    }
  } catch (_) {}

  // Compara por SOMATORIA: o mesmo componente aparece em varias linhas quando
  // entra por conjuntos diferentes. Linha a linha daria alteracao falsa.
  const somaAtual = {}
  for (let i = 0; i < atuais.length; i++) {
    const k = atuais[i].produto_id
    somaAtual[k] = (somaAtual[k] || 0) + atuais[i].quantidade
  }
  const somaNova = {}
  for (let i = 0; i < limpos.length; i++) {
    const k = limpos[i].produto_id
    somaNova[k] = (somaNova[k] || 0) + limpos[i].quantidade
  }

  const adicionados = []
  const alterados = []
  const removidos = []
  let mantidos = 0
  for (const k in somaNova) {
    if (somaAtual[k] === undefined) {
      adicionados.push({ produto_id: k, de: 0, para: somaNova[k] })
    } else if (Math.abs(somaAtual[k] - somaNova[k]) > 0.000001) {
      alterados.push({ produto_id: k, de: somaAtual[k], para: somaNova[k] })
    } else {
      mantidos++
    }
  }
  for (const k in somaAtual) {
    if (somaNova[k] === undefined) removidos.push({ produto_id: k, de: somaAtual[k], para: 0 })
  }

  const corpo = {
    componentes: limpos.map(function (c) {
      return { produto: { id: c.produto_id }, quantidade: c.quantidade }
    }),
    tipoEstoque: String(body.tipo_estoque || 'F'),
    lancamentoEstoque: String(body.lancamento_estoque || 'A'),
  }

  const diff = {
    linhas_antes: atuais.length,
    linhas_depois: limpos.length,
    adicionados: adicionados,
    alterados: alterados,
    removidos: removidos,
    mantidos: mantidos,
    repetidos_na_lista: repetidos,
  }

  if (!confirmar) {
    return e.json(200, {
      ok: true,
      simulacao: true,
      metodo: 'PUT',
      url: '/produtos/estruturas/' + produtoId,
      status_leitura_atual: statusAtual,
      corpo_enviado: corpo,
      diff: diff,
      aviso:
        'NADA foi enviado ao Bling. O PUT SUBSTITUI a lista inteira: confira `removidos`. Repita com confirmar:true para gravar.',
    })
  }

  let status = 0
  let textoErro = ''
  try {
    const r = $http.send({
      url: BASE_BLING + '/produtos/estruturas/' + encodeURIComponent(produtoId),
      method: 'PUT',
      headers: {
        Authorization: 'Bearer ' + accessToken,
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(corpo),
      timeout: 60,
    })
    status = r.statusCode
    if (status >= 300) textoErro = JSON.stringify(r.json || {}).slice(0, 900)
  } catch (err) {
    textoErro = String(err)
  }

  const ok = status === 204 || (status >= 200 && status < 300)

  registrar({
    referencia: 'composicao produto ' + produtoId + ' (' + limpos.length + ' itens)',
    status: ok ? 'ok' : 'erro',
    bling_id: produtoId,
    erro: textoErro,
    confirmado: true,
    payload: corpo,
    resposta: { status: status },
  })

  if (!ok) {
    return e.json(400, {
      ok: false,
      status_bling: status,
      error: 'O Bling recusou a alteracao da composicao.',
      detalhe: textoErro,
      diff: diff,
      aviso:
        'A composicao pode ter mudado parcialmente. NAO repita: leia GET /nox/estrutura?id=' +
        produtoId +
        ' e compare antes.',
    })
  }

  return e.json(200, {
    ok: true,
    simulacao: false,
    status_bling: status,
    produto_id: produtoId,
    diff: diff,
    aviso: 'Confirme lendo GET /nox/estrutura?id=' + produtoId,
  })
})
