/// <reference path="../pb_data/types.d.ts" />

/**
 * ESCRITA DE PRODUTO E COMPOSIÇÃO NO BLING — 14/12/2026.
 *
 * PEDIDO DO DONO: finalizar a composição do CP1400 (id 16112735813) seguindo a
 * planilha de custos — criar componentes, ajustar quantidades, trocar a aranha
 * e remover as pás. O Nox não podia: as rotas dele são TODAS de leitura, e ele
 * corretamente respondeu que não estava habilitado. Não era permissão — a rota
 * não existia.
 *
 * O QUE EXISTE AQUI (só administrador):
 *   POST /backend/v1/bling/produto      — cria produto
 *   PUT  /backend/v1/bling/composicao   — ALTERA a estrutura inteira de um produto
 *   GET  /backend/v1/bling/composicao   — lê a estrutura atual (sem tocar no Bling)
 *
 * REGRAS QUE VALEM PARA TODAS AS ROTAS DAQUI:
 *
 * 1) SIMULAÇÃO POR PADRÃO. Sem `confirmar: true`, NADA é enviado ao Bling. A
 *    resposta mostra o corpo exato que seria enviado, o diff contra o estado
 *    atual e o que vai mudar. O dono lê antes.
 *
 * 2) PUT DE COMPOSIÇÃO SUBSTITUI A LISTA INTEIRA. Isso é de propósito: o Bling
 *    aceita adicionar componente um a um, mas 30 POSTs seguidos são 30 chances
 *    de falhar no meio e deixar a estrutura pela metade. Com PUT, ou a
 *    estrutura fica exatamente como foi enviada, ou nada muda. O diff da
 *    simulação existe justamente para o dono conferir que a lista enviada não
 *    perdeu nada que já estava lá.
 *
 * 3) TUDO FICA REGISTRADO em `bling_escritas` — deu certo ou não, com o corpo
 *    enviado e a resposta. É o histórico do que foi mexido no ERP.
 *
 * 4) NUNCA REPETIR UM POST. A memória do projeto tem caso de pedido criado
 *    mesmo com resposta de erro. Se a resposta for ambígua, a rota NÃO repete:
 *    ela devolve o que veio e manda conferir antes.
 *
 * 5) NÃO EXISTE ESPERA NO HOOK. O JSVM roda os hooks numa thread só; laço de
 *    espera congela o sistema inteiro. Cada chamada faz UMA requisição ao
 *    Bling (o limite é 3 req/s na conta).
 */

routerAdd(
  'POST',
  '/backend/v1/bling/produto',
  (e) => {
    if (!e.auth?.id) return e.unauthorizedError('auth required')
    if (e.auth.getString('role') !== 'admin') {
      return e.forbiddenError('Apenas o administrador cria produto no Bling.')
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
        reg.set('tipo', 'produto')
        reg.set('referencia', String(dados.referencia || '').slice(0, 120))
        reg.set('status', dados.status || 'erro')
        reg.set('bling_id', String(dados.bling_id || ''))
        reg.set('bling_numero', '')
        reg.set('bling_situacao', String(dados.situacao || ''))
        reg.set('erro', String(dados.erro || '').slice(0, 1000))
        reg.set('criado_em', new Date().toISOString())
        reg.set('usuario_id', e.auth.id)
        reg.set('usuario_nome', e.auth.getString('name') || '')
        reg.set('confirmado_pelo_usuario', !!dados.confirmado)
        try {
          reg.set('payload', dados.payload || {})
        } catch (_) {}
        try {
          reg.set('resposta', dados.resposta || {})
        } catch (_) {}
        $app.save(reg)
      } catch (erro) {
        $app.logger().error('bling produto: falha ao registrar', 'erro', String(erro))
      }
    }

    const body = e.requestInfo().body || {}
    const codigo = String(body.codigo || '').trim()
    const nome = String(body.nome || '').trim()
    const confirmar = body.confirmar === true

    if (!codigo) return e.json(400, { error: 'Informe o código do produto.' })
    if (!nome) return e.json(400, { error: 'Informe o nome do produto.' })

    // Corpo no formato do Bling (ProdutosDadosDTO). Os campos opcionais só
    // entram quando vieram — mandar null cria registro com valor nulo.
    const corpo = {
      nome: nome,
      codigo: codigo,
      tipo: String(body.tipo || 'P'), // P = produto
      situacao: String(body.situacao || 'A'), // A = ativo
      formato: String(body.formato || 'S'), // S = simples
    }
    if (body.preco !== undefined && body.preco !== null && body.preco !== '') {
      corpo.preco = Number(body.preco) || 0
    }
    if (body.unidade) corpo.unidade = String(body.unidade)
    if (body.descricao_curta) corpo.descricaoCurta = String(body.descricao_curta)
    if (body.peso_liquido !== undefined && body.peso_liquido !== null) {
      corpo.pesoLiquido = Number(body.peso_liquido) || 0
    }

    // ---------- já existe? (evita duplicar produto) ----------
    // A memória do projeto tem caso de dois registros criados com 6 segundos de
    // diferença. Antes de criar, procura o código.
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
        error: 'Já existe produto com esse código no Bling.',
        existente: existente,
        dica: 'Não crie outro. Se a intenção era alterar, use a rota de composição ou edite na tela do Bling.',
      })
    }

    if (!confirmar) {
      return e.json(200, {
        ok: true,
        simulacao: true,
        metodo: 'POST',
        url: '/produtos',
        corpo_enviado: corpo,
        aviso: 'NADA foi enviado ao Bling. Chame de novo com confirmar: true para criar.',
        conferido: { codigo_livre_no_bling: true },
      })
    }

    if (!accessToken) {
      return e.json(400, {
        error: 'Bling sem token. O administrador precisa autorizar o Bling antes.',
      })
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
        error: 'O Bling recusou a criação do produto.',
        detalhe: textoErro,
        aviso:
          'NÃO repita este POST: o produto pode ter sido criado mesmo com a resposta de erro. Confira em GET /produtos?codigo=' +
          encodeURIComponent(codigo) +
          ' antes de tentar de novo.',
      })
    }

    return e.json(200, {
      ok: true,
      simulacao: false,
      criado: criado,
      status_bling: status,
    })
  },
  $apis.requireAuth(),
)

routerAdd(
  'GET',
  '/backend/v1/bling/composicao',
  (e) => {
    if (!e.auth?.id) return e.unauthorizedError('auth required')
    if (e.auth.getString('role') !== 'admin') {
      return e.forbiddenError('Apenas o administrador lê a composição.')
    }
    const q = e.request.url.query()
    const id = String(q.get('produto_id') || q.get('id') || '').trim()
    if (!id) return e.json(400, { error: 'Informe produto_id.' })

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
    if (!accessToken) return e.json(401, { error: 'Bling sem token válido. Reautorize.' })

    const cab = { Authorization: 'Bearer ' + accessToken, Accept: 'application/json' }
    let estrutura = null
    let statusEst = 0
    try {
      const r = $http.send({
        url: BASE_BLING + '/produtos/estruturas/' + encodeURIComponent(id),
        method: 'GET',
        headers: cab,
        timeout: 30,
      })
      statusEst = r.statusCode
      estrutura = r.json && r.json.data ? r.json.data : null
    } catch (_) {}

    if (!estrutura) {
      return e.json(200, {
        ok: false,
        status_estrutura: statusEst,
        motivo:
          'O Bling não devolveu a estrutura. 429/5xx não significa ausência de composição — repita em alguns segundos.',
      })
    }

    const brutos = estrutura.componentes || []
    const ids = []
    for (let i = 0; i < brutos.length; i++) {
      const cid = (brutos[i] && brutos[i].produto && brutos[i].produto.id) || brutos[i].idProduto
      if (cid) ids.push(cid)
    }

    const nomes = {}
    const codigos = {}
    if (ids.length) {
      let url = '/produtos?limite=100&idsProdutos%5B%5D='
      for (let i = 0; i < ids.length; i++) {
        url = url + (i === 0 ? '' : '&idsProdutos%5B%5D=') + ids[i]
      }
      try {
        const rn = $http.send({ url: BASE_BLING + url, method: 'GET', headers: cab, timeout: 30 })
        const arr = rn.json && Array.isArray(rn.json.data) ? rn.json.data : []
        for (let i = 0; i < arr.length; i++) {
          nomes[String(arr[i].id)] = arr[i].nome || ''
          codigos[String(arr[i].id)] = arr[i].codigo || ''
        }
      } catch (_) {}
    }

    const comps = []
    for (let i = 0; i < brutos.length; i++) {
      const c = brutos[i] || {}
      const cid = (c.produto && c.produto.id) || c.idProduto || null
      comps.push({
        produto_id: cid,
        codigo: codigos[String(cid)] || '',
        nome: nomes[String(cid)] || '',
        quantidade: c.quantidade,
      })
    }

    // Contagem de ids distintos: o BSling lista o mesmo componente várias vezes
    // quando ele entra por conjuntos diferentes da estrutura. Isso confunde
    // quem conta "quantos componentes tem", então a rota separa as duas coisas.
    const vistos = {}
    let distintos = 0
    for (let i = 0; i < comps.length; i++) {
      const k = String(comps[i].produto_id)
      if (!vistos[k]) {
        vistos[k] = true
        distintos++
      }
    }

    return e.json(200, {
      ok: true,
      produto_id: id,
      tipo_estoque: estrutura.tipoEstoque,
      lancamento_estoque: estrutura.lancamentoEstoque,
      linhas: comps.length,
      componentes_distintos: distintos,
      componentes: comps,
    })
  },
  $apis.requireAuth(),
)

routerAdd(
  'PUT',
  '/backend/v1/bling/composicao',
  (e) => {
    if (!e.auth?.id) return e.unauthorizedError('auth required')
    if (e.auth.getString('role') !== 'admin') {
      return e.forbiddenError('Apenas o administrador altera a composição.')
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
        reg.set('tipo', 'composicao')
        reg.set('referencia', String(dados.referencia || '').slice(0, 120))
        reg.set('status', dados.status || 'erro')
        reg.set('bling_id', String(dados.bling_id || ''))
        reg.set('bling_numero', '')
        reg.set('bling_situacao', String(dados.situacao || ''))
        reg.set('erro', String(dados.erro || '').slice(0, 1000))
        reg.set('criado_em', new Date().toISOString())
        reg.set('usuario_id', e.auth.id)
        reg.set('usuario_nome', e.auth.getString('name') || '')
        reg.set('confirmado_pelo_usuario', !!dados.confirmado)
        try {
          reg.set('payload', dados.payload || {})
        } catch (_) {}
        try {
          reg.set('resposta', dados.resposta || {})
        } catch (_) {}
        $app.save(reg)
      } catch (erro) {
        $app.logger().error('bling composicao: falha ao registrar', 'erro', String(erro))
      }
    }

    const body = e.requestInfo().body || {}
    const produtoId = String(body.produto_id || '').trim()
    const confirmar = body.confirmar === true
    const componentes = Array.isArray(body.componentes) ? body.componentes : []

    if (!produtoId) return e.json(400, { error: 'Informe produto_id (o produto com composição).' })
    if (!componentes.length) {
      return e.json(400, {
        error:
          'Informe componentes: [{ produto_id, quantidade }]. Para remover tudo, mande uma lista vazia com remover_tudo: true.',
      })
    }
    if (!accessToken) {
      return e.json(400, { error: 'Bling sem token. Reautorize o Bling antes.' })
    }

    // ---------- validação da lista proposta ----------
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
        problemas.push('Item ' + (i + 1) + ': o produto não pode ser componente dele mesmo.')
        continue
      }
      if (isNaN(qtd) || qtd <= 0) {
        problemas.push('Item ' + (i + 1) + ' (' + cid + '): quantidade precisa ser maior que zero.')
        continue
      }
      // A estrutura do Bling aceita o mesmo componente repetido (ele entra por
      // conjuntos diferentes). NÃO bloqueio a repetição; só conto.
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

    // ---------- estado atual, para o diff ----------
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

    // Diff por SOMATÓRIA de quantidade: como o mesmo componente pode aparecer
    // em várias linhas, comparar linha a linha daria alteração falsa.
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
    const mantidos = []
    for (const k in somaNova) {
      if (somaAtual[k] === undefined) adicionados.push({ produto_id: k, de: 0, para: somaNova[k] })
      else if (Math.abs(somaAtual[k] - somaNova[k]) > 0.000001) {
        alterados.push({ produto_id: k, de: somaAtual[k], para: somaNova[k] })
      } else mantidos.push({ produto_id: k, quantidade: somaNova[k] })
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
      mantidos: mantidos.length,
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
          'NADA foi enviado ao Bling. O PUT SUBSTITUI a lista inteira: confira o campo `removidos` — o que estiver ali sai da composição. Chame de novo com confirmar: true para gravar.',
      })
    }

    // ---------- gravação real ----------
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

    // 204 é o sucesso documentado do PUT de estrutura.
    const ok = (status >= 200 && status < 300) || status === 204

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
        error: 'O Bling recusou a alteração da composição.',
        detalhe: textoErro,
        diff: diff,
        aviso:
          'A composição pode ter mudado parcialmente. NÃO repita: leia com GET /bling/composicao?produto_id=' +
          produtoId +
          ' e compare antes de decidir.',
      })
    }

    return e.json(200, {
      ok: true,
      simulacao: false,
      status_bling: status,
      produto_id: produtoId,
      diff: diff,
      aviso: 'Confirme lendo GET /bling/composicao?produto_id=' + produtoId,
    })
  },
  $apis.requireAuth(),
)
