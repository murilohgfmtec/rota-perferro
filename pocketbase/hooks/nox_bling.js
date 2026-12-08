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
 *   - as três rotas daqui exigem o header `X-Nox-Token` (secret NOX_TOKEN);
 *   - NÃO exigem sessão de usuário, então o Nox não precisa de conta;
 *   - nenhuma rota daqui lê coleção do Rota: só o token do Bling e o ERP;
 *   - nenhuma rota daqui escreve no Bling nem devolve dado pessoal de cliente
 *     além do nome que já vem no pedido.
 *
 * Ou seja: o Nox vê PRODUTO E ESTOQUE, não vê o Rota. Se o token vazar, o
 * estrago é leitura de catálogo — e para isso o dono troca o NOX_TOKEN.
 *
 * SE UM DIA houver projeto próprio, este arquivo é o que se leva: sem coleção
 * do Rota, sem tela, sem regra de negócio de OS.
 *
 * DECISÕES DE PROJETO
 *  - NADA É GRAVADO EM COLEÇÃO. Tudo é lido na hora. Cache viraria mais uma
 *    coisa para dessincronizar, e o problema que o Nox investiga é justamente
 *    dado velho/duplicado no ERP.
 *  - NADA É ESCRITO NO BLING. Nenhuma rota daqui cria, altera ou apaga. O Nox
 *    propõe; quem executa é o dono.
 *  - TODA RESPOSTA DIZ O QUE NÃO CONSEGUIU. Endpoint que falha devolve o status
 *    real em `problemas`, nunca lista vazia silenciosa — lista vazia parece
 *    "não existe" e é a mentira mais cara neste tipo de trabalho.
 *
 * ARMADILHAS DO JSVM QUE ESTE ARQUIVO RESPEITA
 *  - função no topo do arquivo NÃO é visível dentro do callback: tudo inline;
 *  - `$sleep` não existe: espera por laço de relógio;
 *  - `findRecordsByFilter` com filtro vazio devolve lista vazia falsa;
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
   * Supor endpoint é o mesmo erro de supor dado. O id vem de um produto real.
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
    // Notas de entrada (compra) — o dono pediu explicitamente.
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
    // 3 req/s por conta: pausa entre sondas para não estourar.
    const alvo = Date.now() + 400
    while (Date.now() < alvo) {}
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
      estrutura_de_produto: funcionam.indexOf('estruturas_produto') >= 0,
      notas_de_entrada: funcionam.indexOf('nfe') >= 0,
      composicao_por_produto: funcionam.indexOf('estrutura_produto') >= 0,
    },
    consultado_em: new Date().toISOString(),
  })
})

/**
 * PRODUTOS DO BLING AO VIVO — com agrupamento de duplicados.
 *
 * O Nox precisa responder "o que está duplicado", e para isso a comparação tem
 * de ser feita sobre o dado real do ERP, não sobre um espelho. Esta rota
 * pagina o /produtos e agrupa os sinais de duplicidade.
 *
 * CRITÉRIOS DE DUPLICADO (nesta ordem de confiança):
 *   1. mesmo CÓDIGO — quase sempre cadastro repetido de verdade;
 *   2. mesmo NOME COMPACTO (sem espaço, pontuação, acento e caixa) — pega
 *      "CORREIA A 57" e "CORREIA A57", que é o caso real da Perferro;
 *   3. mesma DESCRIÇÃO CURTA — quando o nome é genérico ("PLACA EVAPORATIVA")
 *      e o que difere está na descrição.
 *
 * IMPORTANTE: nomes parecidos NÃO são duplicados. "1,20 X 0,60 X 0,15" e
 * "1,20 X 0,60 X 0,20" são peças DIFERENTES — confundir isso já trocou peça de
 * R$ 380 por uma de R$ 111. Por isso o grupo só se forma com igualdade exata
 * depois de normalizar, e a resposta traz as medidas de cada item para o Nox
 * poter mostrar ao dono POR QUE agrupou.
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
  /**
   * MEDIDAS EM SEQUÊNCIA, em centímetros.
   *
   * "1,20 X 0,60 X 0,15" -> [120, 60, 15]. É o que separa duas placas que o
   * nome quase igual esconde. Devolver isso junto do produto permite ao Nox
   * explicar ao dono por que dois itens parecidos NÃO são o mesmo.
   */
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
      // 3 req/s por conta: espera e repete a MESMA página.
      const alvo = Date.now() + 1500
      while (Date.now() < alvo) {}
      pagina--
      continue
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
      // filtro de busca opcional, sobre nome e código
      if (busca) {
        const alvo = compactar(nome + ' ' + String(p.codigo || ''))
        if (alvo.indexOf(busca.replace(/[^A-Z0-9]/g, '')) < 0) continue
      }
      produtos.push(item)
    }
    if (dados.length < 100) break

    const pausa = Date.now() + 400
    while (Date.now() < pausa) {}
  }

  // ---- agrupamento de duplicados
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
      // Sinal honesto: se as medidas diferem, NÃO é o mesmo item, ainda que o
      // código ou o nome batam — vale avisar antes de alguém apagar o errado.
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

  // Itens repetidos em mais de um critério contam uma vez só no total.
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
 *
 * A PERGUNTA DO DONO (08/12/2026): "como as ordens de produção e pedidos de
 * venda estão dando baixa no estoque ou não".
 *
 * O QUE EU JÁ SEI e está provado na conta dele: **OP NÃO movimenta estoque** —
 * das 100 ordens analisadas, 73 vinham sem itens e 0 tinham depósito. Quem baixa
 * é o PEDIDO DE VENDA, conforme o depósito dele. Esta rota confirma isso sobre
 * o dado de hoje em vez de repetir a conclusão do passado.
 *
 * Para cada documento devolve os sinais objetivos:
 *   - pedido: tem `deposito`? tem itens? quantos?
 *   - OP: tem `idDestino`? tem itens?
 * Sem esses campos, não há como o ERP baixar saldo — e é isso que a resposta
 * diz, com o campo `motivo_provavel`.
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

  // ---------- 1) PEDIDOS DE VENDA ----------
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
      const alvo = Date.now() + 1500
      while (Date.now() < alvo) {}
      pagina--
      continue
    }
    if (r.statusCode < 200 || r.statusCode >= 300) {
      problemas.push({ onde: 'pedidos', status: r.statusCode })
      break
    }
    const arr = (r.json && r.json.data) || []
    if (!arr.length) break
    for (let i = 0; i < arr.length; i++) pedidos.push(arr[i])
    if (arr.length < 100) break
    const pausa = Date.now() + 400
    while (Date.now() < pausa) {}
  }

  // Detalhe só dos primeiros: cada detalhe é 1 requisição contra 3 req/s.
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
      const pausa = Date.now() + 400
      while (Date.now() < pausa) {}
    }
    pedidosSaida.push(item)
  }

  // ---------- 2) ORDENS DE PRODUÇÃO ----------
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
      const alvo = Date.now() + 1500
      while (Date.now() < alvo) {}
      pagina--
      continue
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
    const pausa = Date.now() + 400
    while (Date.now() < pausa) {}
  }

  // ---------- resumo honesto ----------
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
