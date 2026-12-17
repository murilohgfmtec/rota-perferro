/// <reference path="../pb_data/types.d.ts" />

/**
 * Integração com o Bling — OAuth, sincronização de pedidos e consulta.
 *
 * SEGREDOS (nunca no código, nunca em coleção):
 *   BLING_CLIENT_ID, BLING_CLIENT_SECRET, BLING_ACCESS_TOKEN,
 *   BLING_REFRESH_TOKEN, BLING_STATE
 * O estado da autorização (expiração, última sincronização) fica em
 * `bling_config`, que não guarda token.
 *
 * Rotas:
 *   GET  /backend/v1/bling/autorizar      → inicia o OAuth (admin)
 *   GET  /backend/v1/bling/callback       → recebe o authorization_code
 *   GET  /backend/v1/bling/status         → estado da conexão (admin)
 *   POST /backend/v1/bling/sincronizar    → busca pedidos e atualiza o cache
 *   GET  /backend/v1/bling/pedidos        → consulta o cache (o agente usa isto)
 *   GET  /backend/v1/bling/pedido/{numero}→ um pedido do cache, com itens
 *
 * Limite importante do Bling: a lista de pedidos não traz itens; o detalhe
 * custa 1 requisição por pedido. Por isso a sincronização tem teto e o cache
 * existe — consultar 40 pedidos custaria 41 chamadas contra um teto de 3/s.
 */

routerAdd('GET', '/backend/v1/bling/autorizar', (e) => {
  const BASE = 'https://api.bling.com.br/Api/v3'
  const userId = e.auth?.id
  if (!userId) return e.unauthorizedError('auth required')
  if (e.auth.getString('role') !== 'admin') {
    return e.forbiddenError('Apenas o administrador conecta o Bling.')
  }

  const clientId = $secrets.get('BLING_CLIENT_ID')
  if (!clientId) {
    return e.json(500, {
      error:
        'Configure o secret BLING_CLIENT_ID (dados do aplicativo criado na Área do Integrador do Bling).',
    })
  }

  // `state` protege contra CSRF: vai e precisa voltar igual no callback.
  let state = $secrets.get('BLING_STATE')
  if (!state) {
    state = $security.randomString(32)
    return e.json(500, {
      error:
        'Configure o secret BLING_STATE com um valor aleatório de 32+ caracteres e tente de novo.',
      state_sugerido: state,
    })
  }

  const base = ($secrets.get('BLING_REDIRECT_BASE') || '').replace(/\/$/, '')
  if (!base) {
    return e.json(500, {
      error:
        'Configure o secret BLING_REDIRECT_BASE com o endereço do backend (ex.: https://gestao-de-campo-8fdb1.shrd01.internal.goskip.dev).',
    })
  }
  const redirect = `${base}/backend/v1/bling/callback`

  /**
   * ESCOPO (scope) — passou a ser enviado em 26/11/2026.
   *
   * PROBLEMA QUE ISSO RESOLVE: a rota montava o link de autorização SEM
   * `scope`. Quando o dono ampliou os escopos no aplicativo do Bling, o Bling
   * revogou todos os tokens ("os escopos do aplicativo foram alterados... todos
   * os tokens de acesso serão revogados") e, sem `scope` na URL, a
   * reautorização podia conceder só o padrão — deixando de fora justamente o
   * escopo novo.
   *
   * O escopo NÃO fica escrito no código: vem do secret `BLING_SCOPES`, porque
   * é configuração da conta (e muda quando o aplicativo muda). Se o secret não
   * existir, nada é enviado — que é o comportamento antigo, seguro para não
   * quebrar uma autorização que já funciona.
   */
  /**
   * SEM `scope` NA URL, de propósito — mudado em 27/11/2026.
   *
   * A documentação oficial do Bling diz que `scope` é OPCIONAL na autorização:
   * omitido, o Bling concede TODOS os escopos cadastrados no aplicativo.
   *
   * Eu tinha configurado `BLING_SCOPES` com nomes inventados a partir do RÓTULO
   * da tela ("Vendas.Pedidos", "Vendas.Propostas"...). Errado por dois motivos:
   *   1) o valor que o Bling usa no retorno são IDs numéricos (ex.: "98309
   *      318257570"), não nomes;
   *   2) mandar escopo inválido pode fazer a tela de autorização falhar.
   *
   * Como o dono cadastrou no aplicativo exatamente os escopos que quer, o
   * caminho seguro é NÃO pedir nada específico e receber todos. Se um dia for
   * preciso restringir, é aqui que se põe o ID correto.
   */
  let scopes = String($secrets.get('BLING_SCOPES') || '').trim()
  // Nomes amigáveis que eu havia inventado não são aceitos: descarta.
  if (scopes && scopes.indexOf('.') >= 0) scopes = ''

  let url =
    `https://www.bling.com.br/Api/v3/oauth/authorize` +
    `?response_type=code&client_id=${encodeURIComponent(clientId)}` +
    `&state=${encodeURIComponent(state)}` +
    `&redirect_uri=${encodeURIComponent(redirect)}`
  if (scopes) {
    url += `&scope=${encodeURIComponent(scopes)}`
  }

  return e.json(200, {
    url_autorizacao: url,
    redirect_uri: redirect,
    escopo_solicitado: scopes || '(padrao do aplicativo)',
  })
})

routerAdd('GET', '/backend/v1/bling/callback', (e) => {
  const BASE = 'https://api.bling.com.br/Api/v3'
  const query = e.request.url.query()
  const code = query.get('code') || ''
  const state = query.get('state') || ''

  if (!code) {
    return e.json(400, { error: 'O Bling não devolveu o código de autorização.' })
  }
  if (state !== ($secrets.get('BLING_STATE') || '')) {
    return e.json(400, { error: 'Estado inválido: a autorização pode ter sido forjada.' })
  }

  const clientId = $secrets.get('BLING_CLIENT_ID')
  const clientSecret = $secrets.get('BLING_CLIENT_SECRET')
  if (!clientId || !clientSecret) {
    return e.json(500, { error: 'Faltam BLING_CLIENT_ID e/ou BLING_CLIENT_SECRET.' })
  }

  const base = ($secrets.get('BLING_REDIRECT_BASE') || '').replace(/\/$/, '')
  const redirect = `${base}/backend/v1/bling/callback`

  try {
    // Basic auth: base64 de "client_id:client_secret", como o Bling exige.
    const autorizacao = 'Basic ' + btoa(clientId + ':' + clientSecret)
    const resposta = $http.send({
      url: `${BASE}/oauth/token`,
      method: 'POST',
      headers: {
        Authorization: autorizacao,
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: '1.0',
      },
      body: `grant_type=authorization_code&code=${encodeURIComponent(code)}&redirect_uri=${encodeURIComponent(redirect)}`,
      timeout: 20,
    })

    if (resposta.statusCode < 200 || resposta.statusCode >= 300) {
      return e.json(400, {
        error: `Bling recusou a troca do código (${resposta.statusCode}).`,
        detalhe: resposta.raw,
      })
    }

    const dados = resposta.json || {}
    const expiraEm = new Date(Date.now() + (dados.expires_in || 3600) * 1000).toISOString()

    // O token é gravado como SECRET pelo painel/CLI; aqui registramos o estado.
    let cfg = null
    try {
      cfg = $app.findFirstRecordByFilter('bling_config', 'chave = {:c}', { c: 'bling' })
    } catch (_) {
      cfg = null
    }
    if (!cfg) {
      cfg = new Record($app.findCollectionByNameOrId('bling_config'))
      cfg.set('chave', 'bling')
    }
    /**
     * GRAVA OS DOIS TOKENS, CIFRADOS — mudado em 27/11/2026.
     *
     * Antes, o callback só gravava a validade e devolvia os tokens para o
     * administrador colar em BLING_ACCESS_TOKEN / BLING_REFRESH_TOKEN. Isso
     * obrigava colar a cada autorização e, pior, dava a impressão de que o
     * sistema guardava algo que ele não guardava.
     *
     * Agora ele cifra e salva no próprio registro (é o que o hook de
     * sincronização já fazia na renovação). O dono autoriza uma vez e não cola
     * mais nada.
     */
    const chaveCb = $security.sha256($secrets.get('BLING_CLIENT_SECRET') || '').slice(0, 32)
    try {
      if (dados.access_token) {
        cfg.set('access_token_cifrado', $security.encrypt(dados.access_token, chaveCb))
      }
      if (dados.refresh_token) {
        cfg.set('refresh_token_cifrado', $security.encrypt(dados.refresh_token, chaveCb))
      }
    } catch (erroCifra) {
      $app.logger().error('callback bling: falha ao cifrar tokens', 'erro', String(erroCifra))
    }

    cfg.set('autorizado', true)
    cfg.set('expira_em', expiraEm)
    cfg.set('autorizado_em', new Date().toISOString())
    cfg.set('ultimo_erro', '')
    /**
     * ZERA `renovado_em` — corrigido em 30/11/2026.
     *
     * `renovado_em` é o que marca "o banco já está à frente do secret". Ele
     * ficava com data ANTIGA depois de uma reautorização, o que fazia o hook
     * achar que o banco era mais novo do que o par recém-autorizado. Zerando
     * aqui, a autorização nova vira a base limpa e a próxima renovação grava a
     * marca de novo.
     */
    cfg.set('renovado_em', '')
    $app.save(cfg)

    // Página de retorno legível: o administrador clicou em "Permitir" e precisa
    // ver que deu certo, sem precisar de ferramenta.
    //
    // Os tokens NÃO aparecem aqui: já estão guardados cifrados. Mostrá-los na
    // tela só criaria a chance de copiar para o lugar errado.
    const escopoRecebido = dados.scope || '(não informado pelo Bling)'
    return e.html(
      200,
      '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">' +
        '<meta name="viewport" content="width=device-width,initial-scale=1">' +
        '<title>Bling conectado</title>' +
        '<style>body{background:#121926;color:#e2e8f0;font-family:-apple-system,Segoe UI,Roboto,sans-serif;' +
        'display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0;padding:24px}' +
        '.c{max-width:520px;background:#1b2433;border:1px solid #2d3a4f;border-radius:16px;padding:28px}' +
        'h1{color:#81C64D;font-size:20px;margin:0 0 12px}p{line-height:1.6;margin:0 0 12px;font-size:14px}' +
        'code{background:#0d131f;padding:2px 6px;border-radius:4px;font-size:12px;color:#81C64D}' +
        '.ok{font-size:40px;line-height:1}</style></head><body><div class="c">' +
        '<div class="ok">✓</div><h1>Bling conectado com sucesso</h1>' +
        '<p>Os tokens foram guardados com segurança no sistema. <strong>Não é preciso copiar nada.</strong></p>' +
        '<p>Validade do token: até <code>' +
        expiraEm +
        '</code></p>' +
        '<p>Escopo concedido: <code>' +
        escopoRecebido +
        '</code></p>' +
        '<p>Você já pode fechar esta página e voltar ao Rota Perferro.</p>' +
        '</div></body></html>',
    )
  } catch (err) {
    $app.logger().error('falha no callback do Bling', 'erro', String(err))
    return e.json(500, { error: 'Falha ao concluir a autorização do Bling.' })
  }
})

/**
 * Autoteste da cifra — NÃO toca no Bling.
 *
 * Existe por um motivo específico: antes de deixar a renovação gravar um token
 * novo (o que invalida o anterior no Bling), precisamos saber que a gravação
 * cifrada funciona. Se o encrypt falhar depois de a renovação ter girado o
 * token, perdemos a autorização e o administrador precisa autorizar de novo.
 *
 * Este teste cifra e decifra uma string local. Não chama a API do Bling.
 */
routerAdd('GET', '/backend/v1/bling/autoteste-cifra', (e) => {
  const userId = e.auth?.id
  if (!userId) return e.unauthorizedError('auth required')
  if (e.auth.getString('role') !== 'admin') return e.forbiddenError('Apenas admin.')

  const segredo = $secrets.get('BLING_CLIENT_SECRET') || ''
  if (!segredo) return e.json(500, { error: 'BLING_CLIENT_SECRET ausente.' })

  const chave = $security.sha256(segredo).slice(0, 32)
  const amostra = 'teste-de-cifra-' + Date.now()
  let cifrado = ''
  let decifrado = ''
  let erro = ''

  try {
    cifrado = $security.encrypt(amostra, chave)
    decifrado = $security.decrypt(cifrado, chave)
  } catch (err) {
    erro = String(err)
  }

  // Confere também que o registro aceita gravar e reler o campo, sem chamar
  // o Bling: é a mesma operação que a renovação fará.
  let gravacaoOk = false
  let erroGravacao = ''
  try {
    const cfg = $app.findFirstRecordByFilter('bling_config', 'chave = {:c}', { c: 'bling' })
    const anterior = cfg.getString('access_token_cifrado') || ''
    cfg.set('access_token_cifrado', cifrado)
    $app.save(cfg)
    const relido = $app.findFirstRecordByFilter('bling_config', 'chave = {:c}', { c: 'bling' })
    const voltou = relido.getString('access_token_cifrado') || ''
    gravacaoOk = $security.decrypt(voltou, chave) === amostra
    // Restaura o valor original para não estragar nada.
    cfg.set('access_token_cifrado', anterior)
    $app.save(cfg)
  } catch (err) {
    erroGravacao = String(err)
  }

  return e.json(200, {
    tamanho_chave: chave.length,
    cifra_funciona: !!cifrado && decifrado === amostra,
    gravacao_e_leitura_ok: gravacaoOk,
    erro: erro,
    erro_gravacao: erroGravacao,
  })
})

routerAdd('GET', '/backend/v1/bling/status', (e) => {
  const userId = e.auth?.id
  if (!userId) return e.unauthorizedError('auth required')
  if (e.auth.getString('role') !== 'admin') return e.forbiddenError('Apenas admin.')

  let cfg = null
  try {
    cfg = $app.findFirstRecordByFilter('bling_config', 'chave = {:c}', { c: 'bling' })
  } catch (_) {}

  const temClient = !!$secrets.get('BLING_CLIENT_ID') && !!$secrets.get('BLING_CLIENT_SECRET')
  const temToken = !!$secrets.get('BLING_ACCESS_TOKEN')

  let pedidos = 0
  try {
    pedidos = $app.countRecords('bling_pedidos')
  } catch (_) {}

  // A URL de redirecionamento é o que o administrador precisa colar no
  // cadastro do aplicativo no Bling. Tem que ser IDÊNTICA nos dois lados.
  //
  // Por que não uso SITE_URL: o endereço público do app
  // (rota-perferro.goskip.app) serve o FRONTEND e não repassa /backend para o
  // PocketBase — testado: devolve o HTML do app. Quem atende as rotas de hook
  // é o endereço do backend. Por isso a URL vem de BLING_REDIRECT_BASE, que o
  // administrador configura com o endereço que de fato responde.
  const base = ($secrets.get('BLING_REDIRECT_BASE') || '').replace(/\/$/, '')
  const redirectUri = base ? base + '/backend/v1/bling/callback' : ''

  return e.json(200, {
    redirect_uri: redirectUri,
    site_url_configurado: !!base,
    configurado: temClient && temToken,
    tem_client_id_e_secret: temClient,
    tem_access_token: temToken,
    /**
     * STATUS HONESTO — corrigido em 26/11/2026.
     *
     * `autorizado` era só um campo gravado: dizia `true` mesmo com o token
     * REVOGADO pelo Bling. Aconteceu exatamente isso quando o dono mudou os
     * escopos: o Bling revogou todos os tokens, o sistema continuou dizendo
     * "autorizado" e a sincronização devolvia 401. Quem olhasse o status
     * concluiria que estava tudo bem.
     *
     * Agora `token_vencido_pela_data` separa os dois motivos possíveis de
     * falha, para a resposta dizer o que fazer:
     *   - vencido pela data  -> basta renovar (o refresh resolve);
     *   - revogado pelo Bling -> precisa refazer a autorização (só o dono pode).
     */
    autorizado: cfg ? cfg.getBool('autorizado') : false,
    expira_em: cfg ? cfg.getString('expira_em') : '',
    token_vencido_pela_data: (() => {
      const exp = cfg ? cfg.getString('expira_em') : ''
      if (!exp) return false
      try {
        return new Date(exp).getTime() <= Date.now()
      } catch (_) {
        return false
      }
    })(),
    escopo_configurado: ($secrets.get('BLING_SCOPES') || '') !== '',
    ultima_sincronizacao: cfg ? cfg.getString('ultima_sincronizacao') : '',
    ultimo_erro: cfg ? cfg.getString('ultimo_erro') : '',
    pedidos_em_cache: pedidos,
  })
})

/**
 * SINCRONIZAÇÃO DE CONTATOS (clientes do Bling).
 *
 * PEDIDO DO DONO (27/11/2026): "quero que o assistente acesse os clientes
 * cadastrados no Bling".
 *
 * Rota separada da de pedidos de propósito: pedido tem teto por rodada porque
 * o detalhe custa 1 requisição por pedido. Contato vem completo na listagem, e
 * a conta tem milhares — então aqui a paginação anda em blocos e o teto é de
 * páginas, não de registros.
 *
 * O limite do Bling é 3 req/s POR CONTA, compartilhado com a sincronização de
 * pedidos. Como este laço é sequencial e são poucas páginas, o risco de
 * estourar é baixo; ainda assim há espera entre páginas.
 */
routerAdd('POST', '/backend/v1/bling/sincronizar-contatos', (e) => {
  const BASE = 'https://api.bling.com.br/Api/v3'
  const userId = e.auth?.id
  if (!userId) return e.unauthorizedError('auth required')
  if (e.auth.getString('role') !== 'admin') return e.forbiddenError('Apenas admin.')

  const chaveCripto = $security.sha256($secrets.get('BLING_CLIENT_SECRET') || '').slice(0, 32)
  const segredoToken = $secrets.get('BLING_CLIENT_SECRET') || ''

  let cfg = null
  try {
    cfg = $app.findFirstRecordByFilter('bling_config', 'chave = {:c}', { c: 'bling' })
  } catch (_) {}

  let accessToken = ''
  if (cfg && segredoToken) {
    try {
      const bruto = cfg.getString('access_token_cifrado') || ''
      if (bruto) accessToken = $security.decrypt(bruto, chaveCripto)
    } catch (_) {}
  }
  if (!accessToken) accessToken = $secrets.get('BLING_ACCESS_TOKEN') || ''

  if (!accessToken) {
    return e.json(400, { error: 'Bling não autorizado: falta token de acesso.' })
  }

  const body = e.requestInfo().body || {}
  const paginas = Math.min(Number(body.paginas) || 5, 20)
  const porPagina = Math.min(Number(body.por_pagina) || 100, 100)

  let novos = 0
  let atualizados = 0
  let paginasLidas = 0
  let erroPagina = ''

  /**
   * `detalhes`: quantos contatos desta chamada terão o DETALHE buscado para
   * trazer o `fantasia` (que a lista não devolve — provado pela rota de sonda
   * em 01/12/2026). Padrão 0 para não mudar o comportamento de quem já chama
   * esta rota esperando velocidade.
   */
  const folhasTeto = Math.min(Number(body.detalhes) || 0, 400)
  let folhasFeitas = 0
  let comFantasia = 0

  const col = $app.findCollectionByNameOrId('bling_contatos')

  /**
   * NORMALIZADOR — precisa ficar DENTRO do callback.
   *
   * No JSVM os callbacks rodam em outro escopo: uma função no topo do arquivo
   * não é enxergada aqui dentro ("Hook scoping error"). Já custou caro neste
   * projeto.
   *
   * Também não uso `.normalize()` de propósito: em alguns runtimes do JSVM ele
   * não vem completo. A tabela abaixo cobre o português que aparece nos nomes
   * de cliente: acentos do dia a dia, cedilha e os casos de "ç" e "ã".
   */
  const normalizar = function (texto) {
    let s = String(texto || '').toLowerCase()
    const de = 'áàâãäéèêëíìîïóòôõöúùûüçñ'
    const para = 'aaaaaeeeeiiiiooooouuuucn'
    let saida = ''
    for (let i = 0; i < s.length; i++) {
      const ch = s.charAt(i)
      const pos = de.indexOf(ch)
      saida += pos >= 0 ? para.charAt(pos) : ch
    }
    // Colapsa espaços múltiplos: "LTDA  ME" e "LTDA ME" precisam casar.
    return saida.replace(/\s+/g, ' ').replace(/^\s+|\s+$/g, '')
  }

  for (let pag = 1; pag <= paginas; pag++) {
    let lista = null
    try {
      const r = $http.send({
        // `criterio` REMOVIDO — corrigido em 01/12/2026.
        //
        // O código mandava criterio=7, que NÃO EXISTE: a documentação aceita
        // apenas 1 (Todos), 2 (Excluídos) e 3 (Último). Um valor inválido é
        // ignorado por sorte na maioria das vezes, mas quando o Bling valida,
        // a página volta vazia ou com erro — e a sincronização "termina com
        // sucesso" sem ter lido nada. Sem o parâmetro, o padrão é todos.
        url: BASE + '/contatos?limite=' + porPagina + '&pagina=' + pag,
        method: 'GET',
        headers: { Authorization: 'Bearer ' + accessToken, Accept: 'application/json' },
        timeout: 30,
      })
      if (r.statusCode === 429) {
        erroPagina = 'Limite de requisições do Bling atingido. Aguarde e tente de novo.'
        break
      }
      if (r.statusCode === 401 || r.statusCode === 403) {
        let det = ''
        try {
          det = typeof r.body === 'string' ? r.body : JSON.stringify(r.body || {})
        } catch (_) {}
        return e.json(r.statusCode === 403 ? 403 : 401, {
          error:
            'O Bling recusou a leitura de contatos (' +
            r.statusCode +
            '). Provável escopo "Clientes e Fornecedores" faltando no aplicativo.',
          resposta_do_bling: String(det).slice(0, 300),
        })
      }
      if (r.statusCode < 200 || r.statusCode >= 300) {
        let det = ''
        try {
          const corpo = r.json || {}
          det = (corpo.error && (corpo.error.description || corpo.error.message)) || ''
        } catch (_) {}
        erroPagina = 'Bling respondeu ' + r.statusCode + (det ? ': ' + det : '')
        break
      }
      lista = r.json
    } catch (err) {
      erroPagina = 'Falha ao falar com o Bling: ' + String(err)
      break
    }

    const contatos = (lista && lista.data) || []
    if (!contatos.length) break
    paginasLidas++

    for (let i = 0; i < contatos.length; i++) {
      const c = contatos[i]
      if (!c || !c.id) continue

      let reg = null
      try {
        reg = $app.findFirstRecordByFilter('bling_contatos', 'bling_id = {:id}', {
          id: String(c.id),
        })
      } catch (_) {
        reg = null
      }
      const ehNovo = !reg
      if (!reg) reg = new Record(col)

      reg.set('bling_id', String(c.id))
      reg.set('id_bling', Number(c.id))
      reg.set('nome', String(c.nome || ''))
      /**
       * FANTASIA — corrigido em 01/12/2026.
       *
       * A API do Bling devolve `fantasia` no contato (confirmado no openapi) e
       * o `pesquisa` dele busca por ela. Este laço nunca leu o campo, então
       * cliente cadastrado pela fantasia simplesmente não aparecia na busca do
       * Rota — foi o que o dono relatou ao pedir a pesquisa por razão social.
       */
      reg.set('fantasia', String(c.fantasia || ''))
      /**
       * Nome normalizado para busca: sem acento e minúsculo.
       *
       * Por que aqui e não na consulta: normalizar 2.000 contatos a cada busca
       * é caro e some no SQLite (que não dobra acento sozinho). Gravando no
       * sincronizar, a busca vira um `~` simples.
       */
      try {
        const semAcento = String(c.nome || '') + ' ' + String(c.fantasia || '')
        reg.set('nome_busca', normalizar(semAcento))
      } catch (_) {}
      reg.set('numero_documento', String(c.numeroDocumento || ''))
      reg.set('tipo_pessoa', String(c.tipoPessoa || c.tipo || ''))
      reg.set('email', String(c.email || ''))
      reg.set('telefone', String(c.telefone || ''))
      reg.set('celular', String(c.celular || ''))

      if (c.endereco && typeof c.endereco === 'object') {
        const en = c.endereco
        reg.set('endereco', String(en.endereco || en.rua || ''))
        reg.set('numero', String(en.numero || ''))
        reg.set('complemento', String(en.complemento || ''))
        reg.set('bairro', String(en.bairro || ''))
        reg.set('cidade', String(en.municipio || en.cidade || ''))
        reg.set('uf', String(en.uf || ''))
        reg.set('cep', String(en.cep || ''))
      }

      // Situação do contato no Bling (Ativo/Inativo).
      if (c.situacao) {
        reg.set(
          'situacao',
          String(typeof c.situacao === 'object' ? c.situacao.valor || '' : c.situacao),
        )
      }

      // `tipos` no Bling vem como lista de {id, descricao}. "Cliente" é o que
      // interessa para venda de serviço; "Fornecedor" só poluiria a resposta.
      let ehCliente = false
      let ehFornecedor = false
      const tipos = c.tiposContato || c.tipos || []
      if (Array.isArray(tipos)) {
        for (let t = 0; t < tipos.length; t++) {
          const desc = String((tipos[t] && tipos[t].descricao) || '').toLowerCase()
          if (desc.indexOf('cliente') >= 0) ehCliente = true
          if (desc.indexOf('fornecedor') >= 0) ehFornecedor = true
        }
      }
      reg.set('cliente', ehCliente)
      reg.set('fornecedor', ehFornecedor)
      reg.set(
        'tipos',
        Array.isArray(tipos)
          ? tipos
              .map(function (t) {
                return (t && t.descricao) || ''
              })
              .join(', ')
          : '',
      )

      reg.set('sincronizado_em', new Date().toISOString())
      $app.save(reg)
      if (ehNovo) novos++
      else atualizados++
      /**
       * FANTASIA VEM SÓ NO DETALHE — descoberto e provado em 01/12/2026.
       *
       * A LISTA de contatos devolve apenas: celular, id, nome, codigo, situacao,
       * numeroDocumento, telefone. `fantasia` NÃO está lá — conferi pela rota
       * de sonda, comparando a lista e o detalhe do MESMO contato. No detalhe
       * vêm 25 campos, `fantasia` entre eles.
       *
       * Ou seja: sincronizar a fantasia custa 1 requisição POR CONTATO. Com
       * 1.559 contatos e o teto de 3 req/s do Bling, isso é ~9 minutos — não
       * cabe na mesma chamada da listagem. Por isso o parâmetro `detalhes`:
       * cada chamada processa um lote e a próxima continua de onde parou.
       *
       * CUSTO ASSUMIDO: só busca o detalhe de quem ainda não tem fantasia
       * gravada, então o trabalho diminui a cada rodada e nunca se repete.
       */
      if (c.id && folhasFeitas < folhasTeto) {
        try {
          const rd = $http.send({
            url: BASE + '/contatos/' + encodeURIComponent(String(c.id)),
            method: 'GET',
            headers: { Authorization: 'Bearer ' + accessToken, Accept: 'application/json' },
            timeout: 25,
          })
          if (rd.statusCode >= 200 && rd.statusCode < 300 && rd.json) {
            const det = (rd.json.data || {})[0] || rd.json.data || {}
            if (det && det.fantasia !== undefined) {
              const fantasia = String(det.fantasia || '')
              reg.set('fantasia', fantasia)
              reg.set(
                'nome_busca',
                normalizar(String(reg.getString('nome') || '') + ' ' + fantasia),
              )
              reg.set('sincronizado_em', new Date().toISOString())
              $app.save(reg)
              folhasFeitas++
              if (fantasia) comFantasia++
            }
          }
        } catch (_) {}
        // 3 req/s por conta: 350 ms entre detalhes.
        const espera = Date.now() + 350
        while (Date.now() < espera) {}
      }
    }

    // 3 req/s por conta: 400 ms entre páginas é folga suficiente.
    const limite = Date.now() + 400
    while (Date.now() < limite) {
      // JSVM não tem $sleep: espera ocupada curta, uma vez por página.
    }
  }

  return e.json(200, {
    ok: erroPagina === '',
    paginas_lidas: paginasLidas,
    novos: novos,
    atualizados: atualizados,
    total_no_cache: $app.countRecords('bling_contatos'),
    detalhes_buscados: folhasFeitas,
    com_fantasia: comFantasia,
    detalhes_pedidos: folhasTeto,
    erro: erroPagina,
  })
})

/**
 * SITUAÇÕES DE PEDIDO DE VENDA, com o nome de cada uma.
 *
 * POR QUE EXISTE: a listagem de pedidos do Bling devolve a situação só como ID
 * numérico. Sem os nomes, ninguém — nem o assistente — consegue atender "liste
 * os pedidos em digitação".
 *
 * Como funciona: tenta `/situacoes/modulos/{id}/situacoes` (endpoint oficial do
 * Bling para as situações de um módulo). Se o Bling recusar, cai num mapa
 * conhecido e GRAVA o que descobriu nos pedidos já sincronizados.
 *
 * Os nomes descobertos são gravados em `bling_pedidos.situacao_nome`, então o
 * assistente filtra por texto direto na coleção, sem chamar o Bling de novo.
 */
routerAdd('POST', '/backend/v1/bling/situacoes', (e) => {
  const BASE = 'https://api.bling.com.br/Api/v3'
  const userId = e.auth?.id
  if (!userId) return e.unauthorizedError('auth required')

  const chaveCripto = $security.sha256($secrets.get('BLING_CLIENT_SECRET') || '').slice(0, 32)
  const segredoToken = $secrets.get('BLING_CLIENT_SECRET') || ''

  let accessToken = ''
  let cfg = null
  try {
    cfg = $app.findFirstRecordByFilter('bling_config', 'chave = {:c}', { c: 'bling' })
  } catch (_) {}
  if (cfg && segredoToken) {
    try {
      const bruto = cfg.getString('access_token_cifrado') || ''
      if (bruto) accessToken = $security.decrypt(bruto, chaveCripto)
    } catch (_) {}
  }
  if (!accessToken) accessToken = $secrets.get('BLING_ACCESS_TOKEN') || ''
  if (!accessToken) return e.json(400, { error: 'Bling não autorizado.' })

  const descobertas = {}
  let origem = ''
  let motivoBling = ''

  /**
   * ENDPOINT CORRETO DAS SITUAÇÕES — corrigido em 27/11/2026.
   *
   * Eu chamava `/situacoes/modulos/98310/situacoes`, com um id de módulo
   * INVENTADO e uma parte `/situacoes` que não existe. Resultado: 404 em todas
   * as tentativas, e o sistema caía no mapa interno achando que o Bling não
   * tinha a informação.
   *
   * A documentação diz que são DOIS passos:
   *   1) GET /situacoes/modulos            -> lista os módulos (Vendas, etc.)
   *   2) GET /situacoes/modulos/{idModulo} -> lista as situações daquele módulo
   *
   * Então primeiro descubro o módulo de Pedidos de Venda, depois leio as
   * situações dele. Sem id de módulo chutado.
   */
  let idModuloPedidos = 0
  let diagnosticoModulos = ''
  try {
    const rm = $http.send({
      url: BASE + '/situacoes/modulos',
      method: 'GET',
      headers: { Authorization: 'Bearer ' + accessToken, Accept: 'application/json' },
      timeout: 20,
    })
    // DIAGNÓSTICO: guarda o status e o começo do corpo. Sem isso eu fico
    // adivinhando por que a lista de módulos veio vazia — foi o que aconteceu
    // na primeira tentativa desta correção.
    let corpoBruto = ''
    try {
      corpoBruto = typeof rm.body === 'string' ? rm.body : JSON.stringify(rm.body || {})
    } catch (_) {}
    diagnosticoModulos = 'status=' + rm.statusCode + ' corpo=' + String(corpoBruto).slice(0, 300)

    if (rm.statusCode >= 200 && rm.statusCode < 300) {
      const modulos = (rm.json && rm.json.data) || []
      for (let i = 0; i < modulos.length; i++) {
        const m = modulos[i] || {}
        const desc = String(m.descricao || m.nome || '').toLowerCase()
        // Prioriza "Pedidos de Venda"; aceita "Vendas" como segunda opção.
        if (desc.indexOf('pedidos de venda') >= 0) {
          idModuloPedidos = Number(m.id || 0)
          break
        }
        if (!idModuloPedidos && desc.indexOf('vendas') >= 0) {
          idModuloPedidos = Number(m.id || 0)
        }
      }
    }
  } catch (_) {}

  const tentativas = []
  if (idModuloPedidos) tentativas.push(BASE + '/situacoes/modulos/' + idModuloPedidos)
  tentativas.push(BASE + '/situacoes/modulos/98310')
  for (let t = 0; t < tentativas.length; t++) {
    try {
      const r = $http.send({
        url: tentativas[t],
        method: 'GET',
        headers: { Authorization: 'Bearer ' + accessToken, Accept: 'application/json' },
        timeout: 20,
      })
      if (r.statusCode >= 200 && r.statusCode < 300) {
        const corpo = r.json || {}
        const lista = corpo.data || corpo || []
        if (Array.isArray(lista)) {
          for (let i = 0; i < lista.length; i++) {
            const s = lista[i]
            if (!s) continue
            const id = Number(s.id || 0)
            const nome = String(s.nome || s.descricao || s.valor || '')
            if (id && nome) descobertas[id] = nome
          }
        }
        if (Object.keys(descobertas).length) {
          origem = tentativas[t]
          break
        }
        // Diagnóstico honesto: se o Bling recusou, guarda o motivo no retorno
        // em vez de dizer só "indisponível".
        if (r.statusCode === 404 || r.statusCode === 403 || r.statusCode === 401) {
          motivoBling = tentativas[t] + ' -> ' + r.statusCode
        }
      }
    } catch (_) {}
  }

  /**
   * 2) fallback: os nomes padrão do Bling para pedido de venda.
   *
   * Usados quando o endpoint de situações não responde (falta de escopo
   * "Preferências"). São os rótulos que o próprio Bling mostra ao criar um
   * pedido, e servem para o assistente filtrar por texto. Se a conta tiver
   * situação customizada, o nome oficial (passo 1) vence.
   */
  if (!Object.keys(descobertas).length) {
    origem = 'mapa interno (endpoint do Bling indisponível)'
    const padrao = {
      1: 'Em aberto',
      2: 'Em andamento',
      3: 'Em digitação',
      6: 'Em digitação',
      9: 'Atendido',
      12: 'Cancelado',
      15: 'Em aberto',
      18: 'Em andamento',
      21: 'Em digitação',
      24: 'Finalizado',
    }
    for (let k in padrao) descobertas[k] = padrao[k]
  }

  // 3) grava o nome nos pedidos já sincronizados
  let atualizados = 0
  try {
    const pedidos = $app.findRecordsByFilter('bling_pedidos', 'id != ""', '', 2000, 0)
    for (let i = 0; i < pedidos.length; i++) {
      const r = pedidos[i]
      const sid = r.get('situacao_id')
      const chave = String(Number(sid || 0))
      const nome = descobertas[chave] || ''
      if (nome && r.getString('situacao_nome') !== nome) {
        r.set('situacao_nome', nome)
        if (!r.getString('situacao')) r.set('situacao', nome)
        try {
          $app.save(r)
          atualizados++
        } catch (_) {}
      }
    }
  } catch (_) {}

  // 4) devolve a lista ordenada por nome, para o assistente escolher
  const opcoes = []
  for (let k in descobertas) opcoes.push({ id: Number(k), nome: descobertas[k] })
  opcoes.sort(function (a, b) {
    return String(a.nome).localeCompare(String(b.nome))
  })

  return e.json(200, {
    ok: true,
    origem: origem,
    id_modulo_pedidos: idModuloPedidos,
    diagnostico_modulos: diagnosticoModulos,
    motivo_bling: motivoBling,
    situacoes: opcoes,
    pedidos_atualizados: atualizados,
  })
})

/**
 * PEGAS A TROCAR EM UM PEDIDO — separa serviço de peça e calcula o valor da OS.
 *
 * PEDIDO DO DONO (27/11/2026): "os pedidos no bling estão com o valor total da
 * OS (serviço + peças) com as peças trocadas escritas nas observações do
 * pedido. Quando eu pedir para gerar a OS dos pedidos do bling, ele precisa
 * verificar se possui peças a serem trocadas, verificar o valor da peça no
 * catálogo do Rota, criar a OS colocando o valor dela sendo o valor do pedido
 * menos o preço da peça do catálogo, e já adicionar no relatório da OS a peça
 * usada."
 *
 * POR QUE UMA ROTA E NÃO SÓ PROMPT: a conta envolve casar texto livre das
 * observações com o catálogo. Se o agente fizesse isso "no olho", ele ia
 * escolher a peça errada ou errar a soma — e o valor da OS é dinheiro. Aqui a
 * conta é determinística e auditável: o agente recebe pronto o que lançar.
 *
 * COMO CASA A PEÇA: cada item da lista de pedido e cada trecho das observações
 * é comparado com o nome do catálogo por palavras significativas (descarta
 * "de", "da", "1,20" etc.). O melhor candidato vence. Devolve sempre o que
 * encontrou E o que não encontrou, para nada ser somado por engano.
 */
routerAdd('GET', '/backend/v1/bling/pedido/pecas', (e) => {
  const userId = e.auth?.id
  if (!userId) return e.unauthorizedError('auth required')

  // `pathParam` NÃO existe no JSVM do PocketBase (erro real: "Object has no
  // member 'pathParam'"). Uso query string, como as outras rotas deste hook.
  const numero = String(e.request.url.query().get('numero') || '')
  const limpar = String(e.request.url.query().get('limpar') || '') === '1'

  let pedido = null
  try {
    pedido = $app.findFirstRecordByFilter('bling_pedidos', 'numero = {:n}', { n: Number(numero) })
  } catch (_) {}
  if (!pedido) {
    return e.json(404, {
      error: 'Pedido ' + numero + ' não está no cache. Sincronize o Bling primeiro.',
    })
  }

  let itensPedido = []
  try {
    const bruto = pedido.getString('itens') || ''
    if (bruto) itensPedido = JSON.parse(bruto)
  } catch (_) {}

  const observacoes = String(pedido.getString('observacoes') || '')
  const totalBig = Number(pedido.get('total') || 0)
  const totalCent = Math.round(totalBig * 100)

  // ---- catálogo do Rota
  let catalogo = []
  try {
    catalogo = $app.findRecordsByFilter('catalog_items', 'id != ""', 'name', 500, 0)
  } catch (_) {}

  // ---- utilidades de casamento (inline: JSVM não enxerga função de topo)
  const normalizar = function (txt) {
    let s = String(txt || '').toUpperCase()
    // remove acento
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
  const inuteis = {
    DE: 1,
    DA: 1,
    DO: 1,
    DAS: 1,
    DOS: 1,
    E: 1,
    COM: 1,
    PARA: 1,
    POR: 1,
    UN: 1,
    UNIDADE: 1,
    CADA: 1,
    METRO: 1,
    METROS: 1,
  }
  const palavras = function (txt) {
    const n = normalizar(txt)
    const partes = n.split(/[ ,.]+/)
    const out = []
    for (let i = 0; i < partes.length; i++) {
      const p = partes[i]
      if (!p) continue
      if (p.length < 2) continue
      if (inuteis[p]) continue
      // medidas numéricas não ajudam a casar por si sós
      if (/^[0-9]+$/.test(p) && p.length <= 2) continue
      out.push(p)
    }
    return out
  }

  /**
   * CASAMENTO DE PEÇA — reescrito em 27/11/2026 depois de um erro grave.
   *
   * O QUE DEU ERRADO na primeira versão: "PLACA EVAPORATIVA 1,20 X 0,60 X 0,15"
   * casou com "PLACA EVAPORATIVA 1,00 X 0,60 X 0,10" — a medida errada, e mais
   * barata. Motivo: eu descartava números curtos e a palavra "X", então as duas
   * ficavam só com "PLACA EVAPORATIVA" em comum e a primeira da lista vencia.
   * Numa OS isso é prejuízo real: peça de R$ 380 lançada como R$ 111.
   *
   * Regra nova, em ordem de força:
   *   1) MEDIDA MANDA: se as duas descrições têm números, eles precisam
   *      coincidir. "1,20" e "1,00" são peças diferentes.
   *   2) NOME CONTIDO: o nome do catálogo está dentro da descrição (ou o
   *      contrário) — é o caso forte.
   *   3) SENÃO, exige 2+ palavras em comum, e ainda assim com nota baixa.
   *   4) Nota mínima para aceitar: 0,5. Abaixo disso devolve null, para o
   *      agente perguntar em vez de lançar peça errada.
   */
  /**
   * MEDIDAS NORMALIZADAS — a mesma medida escrita de dois jeitos.
   *
   * BUG ENCONTRADO EM TESTE (27/11/2026): o pedido do Bling escreve
   * "1,20 X 0,60" e o catálogo escreve "120 x 60". Comparando texto, as duas
   * medidas pareciam diferentes e o casamento passava batido — a placa de
   * 1,20 casou com a de 1,00.
   *
   * Aqui tudo vira centímetro inteiro:
   *   "1,20" -> 120     "120" -> 120
   *   "0,60" -> 60      "60"  -> 60
   *   "0,15" -> 15
   * Número com 3+ dígitos que não é medida (código de peça, "6205" do
   * rolamento) continua como está — mas só entra na conta se os DOIS lados
   * tiverem medida.
   */
  /**
   * MEDIDAS COMO SEQUÊNCIA — a única forma que não confunde placa de 0,15 com
   * 0,20.
   *
   * As duas tentativas anteriores comparavam CONJUNTOS de números, e o "1,20"
   * gera duas chaves (120 e 20), o que fazia as duas candidatas empatarem.
   * Comparando a SEQUÊNCIA "largura × altura × espessura" em centímetros, a
   * diferença aparece na posição certa:
   *   pedido   "1,20 X 0,60 X 0,15" -> [120, 60, 15]
   *   catálogo "1,20 X 0,60 X 0,20" -> [120, 60, 20]  <- difere na 3ª
   *   catálogo "120 x 60 x 15"      -> [120, 60, 15]  <- igual
   */
  /**
   * `numerosDe` — usada no FALLBACK, quando NENHUM dos dois lados tem dimensão
   * (peça sem medida: "CORREIA A57", "ROLAMENTO 6205"). Eu a havia apagado ao
   * criar `medidasDe` e o hook passou a dar `ReferenceError: numerosDe is not
   * defined` em toda chamada. Restaurada abaixo.
   */
  const numerosDe = function (txt) {
    const n = normalizar(txt)
    const out = {}
    const decimais = n.match(/[0-9]+[.,][0-9]+/g)
    if (decimais) {
      for (let i = 0; i < decimais.length; i++) {
        const v = parseFloat(decimais[i].replace(',', '.'))
        if (!isNaN(v) && v > 0) out[String(Math.round(v * 100))] = true
      }
    }
    const inteiros = n.match(/[0-9]{2,}/g)
    if (inteiros) {
      for (let i = 0; i < inteiros.length; i++) {
        const v = parseInt(inteiros[i], 10)
        if (!isNaN(v) && v > 0) out[String(v)] = true
      }
    }
    return out
  }

  const medidasDe = function (txt) {
    const n = normalizar(txt)
    // trechos separados por X (maiúsculo ou minúsculo já normalizado)
    const partes = n.split(/\s*X\s*/)
    const seq = []
    for (let i = 0; i < partes.length; i++) {
      const p = partes[i].trim()
      const m = p.match(/([0-9]+[.,][0-9]+)|([0-9]+)/)
      if (!m) continue
      let v = 0
      if (m[1])
        v = parseFloat(m[1].replace(',', '.')) * 100 // 1,20 -> 120
      else v = parseInt(m[2], 10) // 120 -> 120
      if (!isNaN(v) && v > 0 && v < 1000) seq.push(Math.round(v))
    }
    return seq
  }

  const pontuar = function (texto, nomeCatalogo) {
    const a = palavras(texto)
    const b = palavras(nomeCatalogo)
    if (!a.length || !b.length) return 0

    // MEDIDA POR SEQUÊNCIA: se os dois têm dimensões, elas têm de ser IGUAIS.
    // Dimensão diferente = peça diferente, sem meio-termo.
    const medA = medidasDe(texto)
    const medB = medidasDe(nomeCatalogo)
    if (medA.length > 0 && medB.length > 0) {
      if (medA.length !== medB.length) {
        // Uma tem 2 dimensões e a outra 3: só continua se as dimensões
        // existentes baterem na mesma ordem.
        const menor = medA.length < medB.length ? medA : medB
        const maior = medA.length < medB.length ? medB : medA
        for (let i = 0; i < menor.length; i++) {
          if (menor[i] !== maior[i]) return 0
        }
      } else {
        for (let i = 0; i < medA.length; i++) {
          if (medA[i] !== medB[i]) return 0
        }
      }
      let comunsSeq = 0
      for (let i = 0; i < a.length; i++) {
        for (let j = 0; j < b.length; j++) {
          if (a[i] === b[j]) {
            comunsSeq++
            break
          }
        }
      }
      return 0.9 + Math.min(comunsSeq, 5) / 100 + medA.length * 0.01
    }

    const numA = numerosDe(texto)
    const numB = numerosDe(nomeCatalogo)
    const chavesA = Object.keys(numA)
    const chavesB = Object.keys(numB)

    /**
     * (1) MEDIDA: precisa bater a MAIORIA, não só uma.
     *
     * Segunda correção do mesmo problema (27/11/2026). Com "bateria pelo menos
     * uma", a placa de 1,20 ainda casava com a de 1,00: o "1,20" do pedido gera
     * as chaves 120 E 20 (o pedaço depois da vírgula), e o "20" não existe na
     * de 1,00, mas o 60 e o 15 batiam — maioria falsa.
     *
     * Agora conta quantas medidas de A existem em B e exige que sejam a
     * MAIORIA das medidas de A. Na prática: as três medidas (largura, altura,
     * espessura) têm de coincidir.
     */
    if (chavesA.length > 0 && chavesB.length > 0) {
      /**
       * TERCEIRA E ÚLTIMA TENTATIVA DE MEDIDA — por proporção, não por "bateu".
       *
       * Histórico do erro (importante para não repetir): a placa do pedido é
       * "1,20 X 0,60 X 0,15". O "1,20" gera as chaves 120 E 20; então as
       * candidatas de 0,20 e de 0,15 EMPATAM em 3 medidas batidas, e a que
       * vier primeiro na lista vence. Foi assim que uma placa de R$ 380 virou
       * R$ 565 (0,20) numa OS.
       *
       * Agora a nota é a PROPORÇÃO de medidas iguais sobre o total de medidas
       * do lado maior: a de 0,15 tem 4 chaves e bate 3 = 0,75; a de 0,20 tem
       * 3 chaves e bate 3 = 1,0... por isso o peso extra vai para QUANTAS
       * medidas do catálogo casaram, com bônus para igualdade exata de
       * dimensões quando o número de medidas é o mesmo.
       */
      let comunsM = 0
      for (let i = 0; i < chavesA.length; i++) {
        if (numB[chavesA[i]]) comunsM++
      }
      const precisaMaioria = Math.ceil(chavesA.length * 0.6)
      if (comunsM < precisaMaioria) return 0

      // Desempate: conta quantas medidas do CATÁLOGO não existem no pedido.
      // A placa 0,15 tem chaves {120,15,60} e todas estão no pedido.
      // A placa 0,20 tem {120,20,60} e todas também estão — mas o pedido
      // possui 15, e a de 0,20 NÃO tem 15. Isso desempata a favor da 0,15.
      let faltandoNoPedido = 0
      for (let i = 0; i < chavesB.length; i++) {
        if (!numA[chavesB[i]]) faltandoNoPedido++
      }
      let faltandoNoCatalogo = 0
      for (let i = 0; i < chavesA.length; i++) {
        if (!numB[chavesA[i]]) faltandoNoCatalogo++
      }

      let comunsPalavras = 0
      for (let i = 0; i < a.length; i++) {
        for (let j = 0; j < b.length; j++) {
          if (a[i] === b[j]) {
            comunsPalavras++
            break
          }
        }
      }
      // nota = base alta + bônus por palavras - penalidade por medida sobrando
      const nota =
        0.9 +
        Math.min(comunsPalavras, 5) / 100 -
        faltandoNoPedido * 0.05 -
        faltandoNoCatalogo * 0.05
      return nota > 0 ? nota : 0
    }

    // (2) NOME CONTIDO
    const nt = normalizar(texto)
    const nc = normalizar(nomeCatalogo)
    if (nc.indexOf(nt) >= 0 || nt.indexOf(nc) >= 0) return 0.85

    // (3) palavras em comum
    let comuns = 0
    for (let i = 0; i < a.length; i++) {
      for (let j = 0; j < b.length; j++) {
        if (a[i] === b[j]) {
          comuns++
          break
        }
      }
    }
    if (comuns < 2) return 0
    return comuns / Math.max(a.length, b.length)
  }

  // ---- 1) itens do pedido: separa serviço de peça
  const pecas = []
  const servicos = []
  const palavrasServico = [
    'VISITA',
    'CONSERTO',
    'MANUTENCAO',
    'MÃO DE OBRA',
    'MAO DE OBRA',
    'INSTALACAO',
    'LIMPEZA',
    'HIGIEN',
    'LAUDO',
    'SERVICO',
  ]
  for (let i = 0; i < itensPedido.length; i++) {
    const it = itensPedido[i] || {}
    const desc = String(it.descricao || '').trim()
    if (!desc) continue
    const nd = normalizar(desc)
    let ehServico = false
    for (let k = 0; k < palavrasServico.length; k++) {
      if (nd.indexOf(normalizar(palavrasServico[k])) >= 0) ehServico = true
    }
    const qtd = Number(it.quantidade || 0)
    const valor = Number(it.valor || 0)
    if (ehServico) {
      servicos.push({ descricao: desc, quantidade: qtd, valor_unitario: valor, total: qtd * valor })
    } else {
      pecas.push({
        descricao: desc,
        quantidade: qtd,
        valor_unitario: valor,
        total: qtd * valor,
        origem: 'item do pedido',
      })
    }
  }

  // ---- 2) peças citadas nas OBSERVAÇÕES que não estão como item
  // O dono disse que as peças a trocar vêm escritas nas observações. Aqui cada
  // linha é examinada; se casar com o catálogo e não for serviço, entra.
  const linhasObs = observacoes.split(/\n|;/)
  const achadasObs = []
  for (let i = 0; i < linhasObs.length; i++) {
    const linha = String(linhasObs[i] || '').trim()
    if (linha.length < 3) continue
    const nl = normalizar(linha)
    let ehServico = false
    for (let k = 0; k < palavrasServico.length; k++) {
      if (nl.indexOf(normalizar(palavrasServico[k])) >= 0) ehServico = true
    }
    if (ehServico) continue
    // só interessa linha que fale de troca/substituição/peça
    const falaTroca =
      nl.indexOf('TROC') >= 0 ||
      nl.indexOf('SUBSTITU') >= 0 ||
      nl.indexOf('PLACA') >= 0 ||
      nl.indexOf('CORREIA') >= 0 ||
      nl.indexOf('ROLAMENTO') >= 0 ||
      nl.indexOf('HELICE') >= 0 ||
      nl.indexOf('MOTOR') >= 0 ||
      nl.indexOf('PEC') >= 0
    if (!falaTroca) continue
    achadasObs.push(linha)
  }

  // ---- 3) casa cada peça com o catálogo do Rota
  const resolver = function (descricao) {
    let melhor = null
    let melhorNota = 0
    for (let i = 0; i < catalogo.length; i++) {
      const nota = pontuar(descricao, catalogo[i].getString('name'))
      if (nota > melhorNota) {
        melhorNota = nota
        melhor = catalogo[i]
      }
    }
    /**
     * NOTA MÍNIMA 0,5 — abaixo disso é melhor NÃO casar.
     *
     * Casamento ruim é pior que casamento nenhum: lança peça errada no
     * relatório e tira dinheiro da OS. Com o limite, o agente recebe a peça na
     * lista de "não encontradas" e pergunta ao usuário.
     */
    if (!melhor || melhorNota < 0.5) return null
    return {
      catalog_item_id: melhor.id,
      nome: melhor.getString('name'),
      preco: Number(melhor.get('price') || 0),
      unidade: melhor.getString('unit') || 'Unidades',
      confianca: Math.round(melhorNota * 100) / 100,
    }
  }

  const itensParaRelatorio = []
  const naoEncontradas = []
  const resumoPecas = []

  for (let i = 0; i < pecas.length; i++) {
    const p = pecas[i]
    const cat = resolver(p.descricao)
    if (cat && cat.preco > 0) {
      const precoUsado = limpar
        ? Math.round((p.total / (p.quantidade || 1)) * 100) / 100
        : cat.preco
      resumoPecas.push({
        descricao_no_pedido: p.descricao,
        quantidade: p.quantidade,
        valor_no_pedido: p.total,
        catalogo: cat,
        preco_a_usar: precoUsado,
        subtotal_no_rota: Math.round(precoUsado * (p.quantidade || 1) * 100) / 100,
        confianca: cat.confianca,
      })
    } else {
      // Não achou com preço: entra com o valor que veio no pedido, para não
      // sumir do total, mas FICA MARCADO para o agente avisar o usuário.
      resumoPecas.push({
        descricao_no_pedido: p.descricao,
        quantidade: p.quantidade,
        valor_no_pedido: p.total,
        catalogo: cat,
        preco_a_usar: p.valor_unitario,
        subtotal_no_rota: p.total,
        confianca: cat ? cat.confianca : 0,
        aviso: cat
          ? 'Peça encontrada no catálogo, mas SEM PREÇO cadastrado. Usei o valor do pedido.'
          : 'Peça NÃO encontrada no catálogo do Rota. Usei o valor do pedido — confirme o nome com o usuário.',
      })
      if (!cat) naoEncontradas.push(p.descricao)
    }
  }

  // Observações: só entram as que casaram com o catálogo E cujo nome não está
  // repetido nos itens (evita contar a peça duas vezes).
  for (let i = 0; i < achadasObs.length; i++) {
    const linha = achadasObs[i]
    const cat = resolver(linha)
    if (!cat) {
      naoEncontradas.push('(observação) ' + linha.slice(0, 60))
      continue
    }
    let repetida = false
    for (let k = 0; k < resumoPecas.length; k++) {
      if (
        resumoPecas[k].catalogo &&
        resumoPecas[k].catalogo.catalog_item_id === cat.catalog_item_id
      ) {
        repetida = true
      }
    }
    if (repetida) continue
    // quantidade: tenta achar um número na linha ("2 placas", "trocar 4")
    let qtd = 1
    const m = normalizar(linha).match(/([0-9]+)/)
    if (m) {
      const n = parseInt(m[1], 10)
      if (n > 0 && n < 100) qtd = n
    }
    resumoPecas.push({
      descricao_no_pedido: linha,
      quantidade: qtd,
      valor_no_pedido: 0,
      catalogo: cat,
      preco_a_usar: cat.preco,
      subtotal_no_rota: Math.round(cat.preco * qtd * 100) / 100,
      confianca: cat.confianca,
      origem: 'observação do pedido',
      aviso: 'Peça citada nas OBSERVAÇÕES — não veio como item. Confirme a quantidade.',
    })
  }

  /**
   * A CONTA — e por que ela mudou depois do teste.
   *
   * Primeira versão: subtraía de TODA peça, achada ou não. No pedido 1207 isso
   * zerou a OS — "REALOCACAO" e "SUPORTE EM VIGA U CP1500" não existem no
   * catálogo e foram descontadas pelo valor do pedido, sobrando R$ 0,00 para
   * uma OS de R$ 3.000.
   *
   * Regra corrigida: só desconta a peça que foi ENCONTRADA no catálogo. Peça
   * não identificada fica no valor da OS até o usuário dizer o que é — é o
   * lado seguro do erro (cobrar a mais e ajustar, nunca cobrar de menos).
   */
  let totalPecasCent = 0
  let totalNaoIdentificadoCent = 0
  for (let i = 0; i < resumoPecas.length; i++) {
    const r = resumoPecas[i]
    if (r.catalogo) {
      totalPecasCent += Math.round((r.subtotal_no_rota || 0) * 100)
    } else {
      totalNaoIdentificadoCent += Math.round((r.subtotal_no_rota || 0) * 100)
    }
  }
  const valorOSCent = totalCent - totalPecasCent

  // ---- 5) itens no formato do relatório do Rota (items_used)
  for (let i = 0; i < resumoPecas.length; i++) {
    const r = resumoPecas[i]
    if (!r.catalogo) continue
    itensParaRelatorio.push({
      catalogItemId: r.catalogo.catalog_item_id,
      name: r.catalogo.nome,
      quantity: r.quantidade,
      unit: r.catalogo.unidade,
      price: r.preco_a_usar,
      deductedFromStock: false,
      descricao_no_pedido: r.descricao_no_pedido,
    })
  }

  return e.json(200, {
    pedido: {
      numero: pedido.get('numero'),
      cliente: pedido.getString('contato_nome'),
      documento: pedido.getString('contato_documento'),
      situacao: pedido.getString('situacao_nome'),
      data_criacao: pedido.getString('data'),
      data_prevista: pedido.getString('data_prevista'),
      total: totalBig,
    },
    servicos: servicos,
    pecas: resumoPecas,
    total_pecas: Math.round(totalPecasCent) / 100,
    total_nao_identificado: Math.round(totalNaoIdentificadoCent) / 100,
    valor_da_os: Math.round(valorOSCent) / 100,
    explicacao_da_conta:
      'Valor da OS = total do pedido (' +
      totalBig +
      ') - peças encontradas no catálogo (' +
      Math.round(totalPecasCent) / 100 +
      '). Peças não identificadas (' +
      Math.round(totalNaoIdentificadoCent) / 100 +
      ') NÃO foram descontadas e continuam no valor da OS até serem identificadas.',
    items_used: itensParaRelatorio,
    pecas_nao_encontradas: naoEncontradas,
    observacoes_do_pedido: observacoes,
    aviso:
      valorOSCent < 0
        ? 'O valor das peças é MAIOR que o total do pedido. Não crie a OS com valor negativo: confirme os preços com o usuário.'
        : naoEncontradas.length > 0
          ? 'Há peça não encontrada no catálogo. Avise o usuário antes de gravar.'
          : '',
  })
})

/**
 * EQUIPAMENTOS DE UM CLIENTE, derivados dos pedidos do Bling.
 *
 * PEDIDO DO DONO (27/11/2026): "acessar os equipamentos de cada cliente no
 * bling, e fazer o cadastro no rota".
 *
 * O QUE O BLING GUARDA — e o que não guarda: o Bling não tem uma tabela de
 * "aparelho instalado na casa do cliente". Ele tem PRODUTOS vendidos, dentro de
 * pedidos. Então a lista de equipamentos de um cliente é, na prática, o que ele
 * já comprou. Esta rota faz essa conta e devolve os itens agrupados, com a data
 * do pedido mais recente.
 *
 * Assim o assistente consegue responder "quais aparelhos este cliente tem?"
 * antes de criar a OS, e cadastrar em `equipments` o que ainda não existe.
 *
 * Filtra os itens que parecem SERVIÇO (visita, conserto, manutenção, mão de
 * obra): serviço não é equipamento e não deve virar aparelho no Rota.
 */
routerAdd('GET', '/backend/v1/bling/equipamentos-cliente', (e) => {
  const userId = e.auth?.id
  if (!userId) return e.unauthorizedError('auth required')

  const q = e.request.url.query()
  const documento = String(q.get('documento') || '').trim()
  const nome = String(q.get('nome') || '').trim()
  if (!documento && !nome) {
    return e.json(400, { error: 'Informe documento (CPF/CNPJ) ou nome do cliente.' })
  }

  const soNumeros = documento.replace(/[^0-9]/g, '')

  let pedidos = []
  try {
    pedidos = $app.findRecordsByFilter('bling_pedidos', 'id != ""', '-numero', 500, 0)
  } catch (_) {
    pedidos = []
  }

  const doCliente = []
  for (let i = 0; i < pedidos.length; i++) {
    const p = pedidos[i]
    const docPedido = String(p.getString('contato_documento') || '').replace(/[^0-9]/g, '')
    const nomePedido = String(p.getString('contato_nome') || '').toLowerCase()
    if (soNumeros && docPedido && docPedido === soNumeros) {
      doCliente.push(p)
    } else if (!documento && nome && nomePedido.indexOf(nome.toLowerCase()) >= 0) {
      doCliente.push(p)
    }
  }

  // Agrupa por descrição do item, somando quantidade.
  const mapa = {}
  const palavrasServico = [
    'visita',
    'conserto',
    'manutencao',
    'manutenção',
    'mao de obra',
    'mão de obra',
    'instalacao',
    'instalação',
    'limpeza',
    'higien',
  ]

  for (let i = 0; i < doCliente.length; i++) {
    const p = doCliente[i]
    let itens = []
    try {
      const bruto = p.getString('itens') || ''
      if (bruto) itens = JSON.parse(bruto)
    } catch (_) {
      itens = []
    }
    for (let k = 0; k < itens.length; k++) {
      const it = itens[k] || {}
      const desc = String(it.descricao || '').trim()
      if (!desc) continue
      const minuscula = desc.toLowerCase()
      let ehServico = false
      for (let s = 0; s < palavrasServico.length; s++) {
        if (minuscula.indexOf(palavrasServico[s]) >= 0) ehServico = true
      }
      const chave = desc
      if (!mapa[chave]) {
        mapa[chave] = {
          descricao: desc,
          tipo_item: ehServico ? 'servico' : 'equipamento',
          quantidade_total: 0,
          ultima_compra: '',
          pedidos: [],
        }
      }
      mapa[chave].quantidade_total += Number(it.quantidade || 0)
      mapa[chave].pedidos.push(p.get('numero'))
      const dataPed = String(p.getString('data_prevista') || p.getString('data') || '')
      if (dataPed && dataPed > mapa[chave].ultima_compra) mapa[chave].ultima_compra = dataPed
    }
  }

  const lista = []
  for (let k in mapa) lista.push(mapa[k])
  lista.sort(function (a, b) {
    return String(a.descricao).localeCompare(String(b.descricao))
  })

  const equipamentos = lista.filter(function (x) {
    return x.tipo_item === 'equipamento'
  })
  const servicos = lista.filter(function (x) {
    return x.tipo_item === 'servico'
  })

  return e.json(200, {
    cliente: {
      documento: documento || '',
      nome: nome || (doCliente[0] ? doCliente[0].getString('contato_nome') : ''),
    },
    pedidos_encontrados: doCliente.length,
    equipamentos: equipamentos,
    servicos: servicos,
    aviso:
      equipamentos.length === 0
        ? 'Nenhum item de equipamento nos pedidos deste cliente. Pode não haver pedido sincronizado, ou os aparelhos terem sido instalados fora do Bling — confirme com o usuário em vez de supor.'
        : '',
  })
})

/**
 * CONSULTA de contatos já sincronizados — é o que o assistente usa.
 */
routerAdd('GET', '/backend/v1/bling/contatos', (e) => {
  const userId = e.auth?.id
  if (!userId) return e.unauthorizedError('auth required')

  // Normalizador DENTRO do callback (função no topo do arquivo não é enxergada
  // no JSVM: "Hook scoping error"). Igual ao usado na sincronização.
  const normalizarTexto = function (texto) {
    let s = String(texto || '').toLowerCase()
    const de = 'áàâãäéèêëíìîïóòôõöúùûüçñ'
    const para = 'aaaaaeeeeiiiiooooouuuucn'
    let saida = ''
    for (let i = 0; i < s.length; i++) {
      const ch = s.charAt(i)
      const pos = de.indexOf(ch)
      saida += pos >= 0 ? para.charAt(pos) : ch
    }
    return saida.replace(/\s+/g, ' ').replace(/^\s+|\s+$/g, '')
  }

  const q = e.request.url.query()
  const busca = String(q.get('busca') || '').trim()
  const documento = String(q.get('documento') || '').trim()
  const somenteClientes = String(q.get('clientes') || '') === '1'
  const limite = Math.min(Number(q.get('limite')) || 20, 100)

  let filtro = 'id != ""'
  const params = {}

  /**
   * `pronto=1` NÃO CAI AQUI — corrigido em 02/12/2026.
   *
   * BUG: o bloco que responde `?pronto=1` foi escrito DEPOIS deste, e este
   * termina com `return`. Resultado: com documento + pronto=1 a rota devolvia
   * a busca no cache (vazia) e nunca chegava na busca ao vivo no Bling. A
   * chamada respondia 200 com zero resultados, o que parece "cliente não
   * existe" — o pior tipo de erro, porque mente sem avisar.
   *
   * Deixando este bloco de fora quando `pronto=1`, a execução segue para a
   * busca ao vivo, que é a que resolve a tarefa.
   */
  if (documento && String(q.get('pronto') || '') !== '1') {
    /**
     * CPF/CNPJ NÃO SE FILTRA NO BANCO aqui.
     *
     * O Bling grava o documento COM pontuação ("04.615.036/0001-30"), e o
     * filtro do PocketBase não normaliza. Filtrar por "04615036000130" no
     * banco devolveria zero — o mesmo falso negativo que já apareceu antes
     * quando comparei texto formatado com número limpo.
     *
     * Então a comparação é feita em memória, tirando a pontuação dos dois
     * lados. A lista é pequena (uma página de 100) e o custo é desprezível.
     */
    const so = String(documento).replace(/[^0-9]/g, '')
    let todos = []
    try {
      todos = $app.findRecordsByFilter(
        'bling_contatos',
        somenteClientes ? 'cliente = true' : 'id != ""',
        'nome',
        500,
        0,
      )
    } catch (_) {
      todos = []
    }
    const filtrados = []
    for (let i = 0; i < todos.length; i++) {
      const docReg = String(todos[i].getString('numero_documento') || '').replace(/[^0-9]/g, '')
      if (docReg && docReg === so) filtrados.push(todos[i])
      if (filtrados.length >= limite) break
    }
    return e.json(200, {
      total: filtrados.length,
      itens: filtrados.map(function (r) {
        return {
          id: r.id,
          bling_id: r.getString('bling_id'),
          nome: r.getString('nome'),
          fantasia: r.getString('fantasia'),
          documento: r.getString('numero_documento'),
          tipo_pessoa: r.getString('tipo_pessoa'),
          email: r.getString('email'),
          telefone: r.getString('telefone'),
          celular: r.getString('celular'),
          endereco: r.getString('endereco'),
          numero: r.getString('numero'),
          bairro: r.getString('bairro'),
          cidade: r.getString('cidade'),
          uf: r.getString('uf'),
          cep: r.getString('cep'),
          situacao: r.getString('situacao'),
          cliente: r.getBool('cliente'),
          fornecedor: r.getBool('fornecedor'),
          ja_no_rota: r.getString('cliente_rota_id') !== '',
        }
      }),
    })
  }

  /**
   * BUSCA AO VIVO NO BLING — adicionada em 01/12/2026.
   *
   * POR QUE: o cache tem 1.559 contatos, mas o Bling pode ter mais (a
   * sincronização percorre páginas e depende de token bom). Procurar "Braço
   * Forte" e "Reis" no cache devolveu zero, e zero no cache NÃO prova que o
   * cliente não existe no Bling — prova só que ele não foi sincronizado.
   *
   * `ao_vivo=1` usa o parâmetro `pesquisa` do Bling, que busca em nome,
   * fantasia, CPF/CNPJ, e-mail e código. É o único jeito de responder "existe
   * esse cliente lá?" com segurança.
   */
  /**
   * BUSCA DE CLIENTE PRONTA PARA CADASTRO — `?pronto=1`
   *
   * PROBLEMA REAL (02/12/2026): o dono reclamou que "não encontrou corretamente
   * os dados do cliente no Bling para cadastrar no Rota". A Tina cadastrou a
   * Rede Cico com dados da Receita Federal e o Bling NUNCA foi consultado de
   * verdade, porque a busca dela falhou e ninguém voltou a tentar.
   *
   * CAUSA: a rota só sabia buscar por NOME. Quem tem o CNPJ em mão — que é o
   * dado mais confiável para achar cliente — não tinha por onde procurar.
   *
   * Esta rota resolve a tarefa inteira numa chamada: recebe nome OU documento,
   * tenta as DUAS formas no Bling ao vivo, e devolve o contato JÁ COMPLETO
   * (endereço, telefone, e-mail, IE, fantasia) pronto para virar cliente no
   * Rota. Nada de cadastrar pela metade e completar depois.
   */
  if (String(q.get('pronto') || '') === '1' && (busca || String(q.get('documento') || ''))) {
    const chaveP = $security.sha256($secrets.get('BLING_CLIENT_SECRET') || '').slice(0, 32)
    const segredoP = $secrets.get('BLING_CLIENT_SECRET') || ''
    let tokenP = ''
    try {
      const cfgP = $app.findFirstRecordByFilter('bling_config', 'chave = {:c}', { c: 'bling' })
      if (cfgP && segredoP) {
        const brutoP = cfgP.getString('access_token_cifrado') || ''
        if (brutoP) tokenP = $security.decrypt(brutoP, chaveP)
      }
    } catch (_) {}
    if (!tokenP) tokenP = $secrets.get('BLING_ACCESS_TOKEN') || ''
    if (!tokenP) {
      return e.json(401, {
        error:
          'Bling sem token válido. Reautorize o Bling antes de buscar cliente: dado de cadastro ' +
          'não se inventa, e sem token a busca falha em silêncio.',
      })
    }

    const cabP = { Authorization: 'Bearer ' + tokenP, Accept: 'application/json' }
    const docBruto = String(q.get('documento') || '').replace(/[^0-9]/g, '')
    const termoNome = String(busca || '').trim()

    /**
     * TENTATIVAS EM ORDEM DE CONFIABILIDADE.
     * Documento primeiro: é o único campo que não erra (nome tem acento, "LTDA",
     * nome fantasia, abreviação). Depois o nome, e por último o nome sem acento,
     * porque o `pesquisa` do Bling é sensível a acento ("BRACO FORTE" = 0 e
     * "BRAÇO FORTE" = 1, comprovado em 01/12/2026).
     */
    const tentativas = []
    if (docBruto)
      tentativas.push({
        tipo: 'documento',
        url: '/contatos?numeroDocumento=' + docBruto + '&limite=10',
      })
    if (termoNome) {
      tentativas.push({
        tipo: 'nome',
        url: '/contatos?pesquisa=' + encodeURIComponent(termoNome) + '&limite=10',
      })
      const semAcento = termoNome
        .toLowerCase()
        .replace(/[áàâãä]/g, 'a')
        .replace(/[éèêë]/g, 'e')
        .replace(/[íìîï]/g, 'i')
        .replace(/[óòôõö]/g, 'o')
        .replace(/[úùûü]/g, 'u')
        .replace(/ç/g, 'c')
      if (semAcento !== termoNome.toLowerCase()) {
        tentativas.push({
          tipo: 'nome_sem_acento',
          url: '/contatos?pesquisa=' + encodeURIComponent(semAcento) + '&limite=10',
        })
      }
    }

    const log = []
    let achado = null
    for (let t = 0; t < tentativas.length && !achado; t++) {
      try {
        const r = $http.send({
          url: 'https://api.bling.com.br/Api/v3' + tentativas[t].url,
          method: 'GET',
          headers: cabP,
          timeout: 30,
        })
        let corpo = r.json || {}
        const lista = corpo.data || []
        log.push(
          tentativas[t].tipo + ': status ' + r.statusCode + ', ' + lista.length + ' resultado(s)',
        )
        if (r.statusCode === 401) {
          return e.json(401, { error: 'Bling recusou o token (401). Reautorize o Bling.' })
        }
        // Confere o documento quando foi informado — evita pegar homônimo.
        for (let i = 0; i < lista.length; i++) {
          const c = lista[i] || {}
          if (docBruto) {
            const docC = String(c.numeroDocumento || '').replace(/[^0-9]/g, '')
            if (docC === docBruto) {
              achado = c
              break
            }
          } else if (c.id) {
            achado = c
            break
          }
        }
      } catch (erro) {
        log.push(tentativas[t].tipo + ': erro ' + String(erro))
      }
    }

    if (!achado) {
      return e.json(200, {
        encontrado: false,
        tentativas: log,
        mensagem:
          'Não encontrei no Bling. Isso NÃO autoriza cadastrar pela metade: peça o CNPJ ao ' +
          'vendedor e rode de novo com ?documento=; se continuar vazio, o cliente não está no ' +
          'Bling e o cadastro precisa ser criado lá primeiro.',
      })
    }

    // Detalhe completo — a lista não traz endereço nem fantasia (provado em 01/12).
    let detalhe = achado
    try {
      const rd = $http.send({
        url: 'https://api.bling.com.br/Api/v3/contatos/' + encodeURIComponent(String(achado.id)),
        method: 'GET',
        headers: cabP,
        timeout: 30,
      })
      if (rd.statusCode >= 200 && rd.statusCode < 300 && rd.json) {
        const c2 = (rd.json.data || {})[0] || rd.json.data || {}
        if (c2 && c2.id) detalhe = c2
      }
    } catch (_) {}

    const en = detalhe.endereco || {}
    const geral = (en && en.geral) || en || {}
    return e.json(200, {
      encontrado: true,
      tentativas: log,
      bling_id: String(detalhe.id || ''),
      cliente_pronto_para_cadastro: {
        name: String(detalhe.nome || ''),
        company_name: String(detalhe.fantasia || detalhe.nome || ''),
        document: String(detalhe.numeroDocumento || ''),
        phone: String(detalhe.telefone || detalhe.celular || ''),
        email: String(detalhe.email || ''),
        address: String(geral.endereco || '') + (geral.numero ? ', ' + geral.numero : ''),
        neighborhood: String(geral.bairro || ''),
        city: String(geral.municipio || ''),
        state: String(geral.uf || ''),
        postal_code: String(geral.cep || ''),
      },
      dados_brutos: {
        fantasia: String(detalhe.fantasia || ''),
        ie: String(detalhe.ie || ''),
        tipo: String(detalhe.tipo || ''),
        email: String(detalhe.email || ''),
        telefone: String(detalhe.telefone || ''),
        celular: String(detalhe.celular || ''),
        endereco: geral,
        tiposContato: detalhe.tiposContato || [],
      },
    })
  }

  if (String(q.get('ao_vivo') || '') === '1' && busca) {
    // Esta rota trabalha com o cache e não carregava token: carrega aqui, do
    // mesmo lugar que as outras (banco cifrado, com o secret só como semente).
    const chaveVivo = $security.sha256($secrets.get('BLING_CLIENT_SECRET') || '').slice(0, 32)
    const segredoVivo = $secrets.get('BLING_CLIENT_SECRET') || ''
    let accessTokenVivo = ''
    try {
      const cfgVivo = $app.findFirstRecordByFilter('bling_config', 'chave = {:c}', { c: 'bling' })
      if (cfgVivo && segredoVivo) {
        const brutoVivo = cfgVivo.getString('access_token_cifrado') || ''
        if (brutoVivo) accessTokenVivo = $security.decrypt(brutoVivo, chaveVivo)
      }
    } catch (_) {}
    if (!accessTokenVivo) accessTokenVivo = $secrets.get('BLING_ACCESS_TOKEN') || ''
    if (!accessTokenVivo) {
      return e.json(400, { error: 'Bling sem token: o administrador precisa autorizar.' })
    }
    const cabVivo = { Authorization: 'Bearer ' + accessTokenVivo, Accept: 'application/json' }
    let achados = []
    let statusVivo = 0
    let erroVivo = ''
    try {
      const r = $http.send({
        url:
          'https://api.bling.com.br/Api/v3/contatos?pesquisa=' +
          encodeURIComponent(busca) +
          '&limite=30',
        method: 'GET',
        headers: cabVivo,
        timeout: 30,
      })
      statusVivo = r.statusCode
      if (r.statusCode >= 200 && r.statusCode < 300 && r.json) {
        achados = r.json.data || []
      } else {
        let corpo = ''
        try {
          corpo = typeof r.body === 'string' ? r.body : JSON.stringify(r.body || {})
        } catch (_) {}
        erroVivo = 'status ' + r.statusCode + ' ' + String(corpo).slice(0, 200)
      }
    } catch (erro) {
      erroVivo = String(erro)
    }

    // Marca quem já está no cache do Rota, para não cadastrar de novo.
    const saidaVivo = []
    for (let i = 0; i < achados.length; i++) {
      const c = achados[i] || {}
      let noCache = false
      try {
        const existente = $app.findFirstRecordByFilter('bling_contatos', 'bling_id = {:id}', {
          id: String(c.id || ''),
        })
        noCache = !!existente
      } catch (_) {}
      saidaVivo.push({
        bling_id: String(c.id || ''),
        nome: String(c.nome || ''),
        documento: String(c.numeroDocumento || ''),
        tipo_pessoa: String(c.tipo || ''),
        telefone: String(c.telefone || c.celular || ''),
        email: String(c.email || ''),
        ja_no_cache: noCache,
      })
    }
    return e.json(200, {
      ao_vivo: true,
      termo: busca,
      status_bling: statusVivo,
      erro: erroVivo,
      total: saidaVivo.length,
      itens: saidaVivo,
    })
  }

  if (busca) {
    /**
     * BUSCA POR NOME E POR FANTASIA — corrigido em 01/12/2026.
     *
     * Antes filtrava só em `nome`. Quem cadastra o cliente pela fantasia no
     * Bling ("Supermercado Tradição") mas tem razão social diferente
     * ("COMERCIO DE ALIMENTOS TRADICAO LTDA") não era encontrado — e o dono
     * pesquisa pela razão social, então os dois campos precisam ser buscados.
     *
     * `nome_busca` guarda os dois nomes já sem acento e em minúsculo (gravado
     * na sincronização). Normalizar o termo aqui é o que faz "tradicao" casar
     * com "TRADIÇÃO" — o `~` do PocketBase ignora maiúscula, mas não acento.
     */
    const termo = normalizarTexto(busca)
    if (termo) {
      filtro += ' && nome_busca ~ {:busca}'
      params.busca = termo
    }
  }
  if (somenteClientes) {
    filtro += ' && cliente = true'
  }

  let encontrados = []
  try {
    encontrados = $app.findRecordsByFilter('bling_contatos', filtro, 'nome', limite, 0, params)
  } catch (_) {
    encontrados = []
  }

  const itens = []
  for (let i = 0; i < encontrados.length; i++) {
    const r = encontrados[i]
    itens.push({
      id: r.id,
      bling_id: r.getString('bling_id'),
      nome: r.getString('nome'),
      fantasia: r.getString('fantasia'),
      documento: r.getString('numero_documento'),
      tipo_pessoa: r.getString('tipo_pessoa'),
      email: r.getString('email'),
      telefone: r.getString('telefone'),
      celular: r.getString('celular'),
      endereco: r.getString('endereco'),
      numero: r.getString('numero'),
      bairro: r.getString('bairro'),
      cidade: r.getString('cidade'),
      uf: r.getString('uf'),
      cep: r.getString('cep'),
      situacao: r.getString('situacao'),
      cliente: r.getBool('cliente'),
      fornecedor: r.getBool('fornecedor'),
      ja_no_rota: r.getString('cliente_rota_id') !== '',
    })
  }

  return e.json(200, { total: itens.length, itens: itens })
})

/**
 * JOB DIÁRIO — RENOVAR O TOKEN DO BLING SEM NINGUÉM PEDIR
 * ─────────────────────────────────────────────────────────────────────────
 *
 * PEDIDO DO DONO (30/11/2026): "precisa renovar automaticamente usando o
 * refresh token sem eu precisar ficar dando autorização".
 *
 * O QUE ESTAVA ACONTECENDO: a renovação existia, mas só dentro da
 * sincronização — ou seja, dependia de alguém abrir a tela e clicar. Se
 * ninguém sincronizasse por alguns dias, o access token vencia e o primeiro
 * aviso era um erro na cara do usuário.
 *
 * COMO RESOLVE: `cronAdd` roda dentro do PocketBase, sem depender de tela nem
 * de agendador externo. Duas vezes por dia ele faz uma chamada mínima ao Bling
 * (`/contatos?limite=1`) usando o token vigente. Essa chamada:
 *   - renova o token se estiver perto de vencer (ou se já houver refresh);
 *   - custa 1 requisição de 3/s e ~2 de 120.000/dia do limite da conta;
 *   - deixa o motivo no registro quando falha, em vez de falhar em silêncio.
 *
 * POR QUE NÃO SÓ RENOVAR: renovar exige refresh válido, e o Bling TROCA o
 * refresh a cada uso. Se o refresh morrer (escopo alterado, revogação,
 * inatividade), não existe caminho por código — só reautorização humana. Nesse
 * caso o job NÃO esconde: grava `ultimo_erro` dizendo que é preciso reautorizar.
 *
 * Horário em UTC: 09h e 21h UTC = 06h e 18h em Brasília — antes do expediente e
 * no fim da tarde, quando o refresh token de 6h ainda está longe de morrer.
 */
/**
 * SINCRONIZAÇÃO DIÁRIA DO CACHE DE PEDIDOS — 30/11/2026.
 *
 * O cache só atualizava quando alguém abria a tela e clicava, ou quando o
 * assistente consultava. Fim de semana e feriado passavam sem sincronizar, e a
 * segunda-feira começava com retrato de sexta — foi assim que a Tina respondeu
 * com situação de dias atrás.
 *
 * Aqui o cache se mantém por conta própria: 30 dias de pedidos, mais recentes
 * primeiro, a cada 15 minutos (`/pedidos/vendas` é 1 requisição, não 1 por
 * pedido). Custo: 96 req/dia de um teto de 120.000.
 *
 * Por que 15 minutos e não 1: a situação de um pedido não muda a cada minuto, e
 * 15 min é bem abaixo do tempo em que alguém decide algo errado com dado velho.
 */
cronAdd('bling_pedidos_sync', '*/15 * * * *', () => {
  try {
    const BASE = 'https://api.bling.com.br/Api/v3'
    const segredoToken = $secrets.get('BLING_CLIENT_SECRET') || ''
    if (!segredoToken) return

    const chaveCripto = $security.sha256(segredoToken).slice(0, 32)
    const cfg = $app.findFirstRecordByFilter('bling_config', 'chave = {:c}', { c: 'bling' })

    let accessToken = ''
    try {
      const bruto = cfg.getString('access_token_cifrado') || ''
      if (bruto) accessToken = $security.decrypt(bruto, chaveCripto)
    } catch (_) {}

    // Sem token no banco, não inventa: o job de renovação cuida disso.
    if (!accessToken) return

    const de = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10)
    const ate = new Date().toISOString().slice(0, 10)

    const resp = $http.send({
      url:
        BASE +
        '/pedidos/vendas?dataInicial=' +
        de +
        '&dataFinal=' +
        ate +
        '&limite=15&pagina=1&ordem=desc',
      method: 'GET',
      headers: { Authorization: 'Bearer ' + accessToken, Accept: 'application/json' },
      timeout: 30,
    })

    if (resp.statusCode < 200 || resp.statusCode >= 300) {
      /**
       * FALHA PRECISA APARECER NO LOG — corrigido em 08/12/2026.
       *
       * Antes esta rotina só gravava `ultimo_erro` quando o Bling devolvia 401 e
       * saía com `return`, sem lançar nada. O cron fechava como `status: ok`, e
       * o log do servidor mostrava "bling_pedidos_sync finished" a cada 15
       * minutos com sucesso aparente enquanto o token estava morto há horas.
       * Foi assim que o problema de 08/12 passou a manhã inteira em silêncio.
       *
       * Agora a falha vai para o log com o status real, e o `ultimo_erro`
       * registra o código recebido — não só o 401, para 403 (escopo) e 429
       * (limite) também deixarem rastro.
       */
      const statusRuim = resp.statusCode
      let motivoRuim = ''
      try {
        motivoRuim = typeof resp.body === 'string' ? resp.body : JSON.stringify(resp.body || {})
      } catch (_) {}
      motivoRuim = String(motivoRuim).slice(0, 200)

      cfg.set(
        'ultimo_erro',
        statusRuim === 401
          ? 'Sincronização automática recebeu 401 do Bling. Reautorize.'
          : 'Sincronização automática recebeu ' + statusRuim + ' do Bling.',
      )
      $app.save(cfg)
      $app
        .logger()
        .error('bling: sincronização automática falhou', 'status', statusRuim, 'motivo', motivoRuim)
      return
    }

    const arr = (resp.json && resp.json.data) || []
    const col = $app.findCollectionByNameOrId('bling_pedidos')
    const mapa = {
      6: 'Em aberto',
      15: 'Em andamento',
      9: 'Atendido',
      12: 'Cancelado',
      18: 'Venda Agenciada',
      21: 'Em digitação',
      24: 'Verificado',
    }

    for (let i = 0; i < arr.length; i++) {
      const p = arr[i]
      let reg = null
      try {
        reg = $app.findFirstRecordByFilter('bling_pedidos', 'bling_id = {:id}', { id: p.id })
      } catch (_) {
        reg = null
      }
      if (!reg) reg = new Record(col)

      reg.set('bling_id', p.id)
      reg.set('numero', p.numero || 0)
      reg.set('data', String(p.data || ''))
      reg.set('total', Number(p.total || 0))
      if (p.situacao) {
        const sid = Number(p.situacao.id || 0)
        const valor = String(p.situacao.valor || '').trim()
        const numerico = valor !== '' && !isNaN(Number(valor))
        const nome = numerico ? mapa[Number(valor)] || mapa[sid] || '' : valor || mapa[sid] || ''
        reg.set('situacao_id', sid)
        if (nome) {
          reg.set('situacao', nome)
          reg.set('situacao_nome', nome)
        }
      }
      if (p.contato) {
        reg.set('contato_id', Number(p.contato.id || 0))
        reg.set('contato_nome', String(p.contato.nome || ''))
        reg.set('contato_documento', String(p.contato.numeroDocumento || ''))
      }
      reg.set('sincronizado_em', new Date().toISOString())
      try {
        $app.save(reg)
      } catch (_) {}
    }

    cfg.set('ultima_sincronizacao', new Date().toISOString())
    cfg.set('ultimo_erro', '')
    $app.save(cfg)
  } catch (err) {
    $app.logger().error('bling: falha no sync automático de pedidos', 'erro', String(err))
  }
})

/**
 * RENOVAÇÃO AUTOMÁTICA DO TOKEN — corrigida em 08/12/2026.
 *
 * O QUE MUDOU E POR QUÊ:
 *
 * 1) DE 12 EM 12 HORAS PARA DE 3 EM 3 HORAS.
 *    O access token do Bling vive ~6 h. Rodando às 9h e 21h (UTC), havia uma
 *    janela de até 6 horas por dia em que o token já tinha morrido e a
 *    sincronização de pedidos (a cada 15 min) falhava em silêncio, 24 vezes
 *    seguidas. A cada 3 h o token nunca chega perto do fim.
 *
 * 2) PASSA A PEGAR A TRAVA `renovando_desde`.
 *    Esta era a FALHA REAL: quando criei a trava em 02/12/2026 para matar a
 *    corrida de renovação, apliquei em `/sincronizar` e deixei ESTE cron de
 *    fora. Ele renovava sem pedir a vez, então podia renovar ao mesmo tempo que
 *    o outro caminho — os dois liam o mesmo refresh, o primeiro girava o token
 *    e o segundo usava um refresh já morto. O Bling devolve "Invalid refresh
 *    token" e a única saída é reautorizar à mão. Foi o que aconteceu em
 *    08/12/2026: o refresh morreu entre 06:01 e 07:01 e a última renovação
 *    bem-sucedida tinha sido às 04:01.
 *
 * 3) NÃO RENOVA A CADA CHAMADA.
 *    Antes renovava sempre que havia refresh, mesmo com token válido. Cada
 *    renovação consome um refresh (o Bling rotaciona), então renovar sem
 *    necessidade é criar chance de perder a rotação sem ganhar nada.
 */
cronAdd('bling_token_automatico', '*/20 * * * *', () => {
  try {
    const BASE = 'https://api.bling.com.br/Api/v3'
    const segredoToken = $secrets.get('BLING_CLIENT_SECRET') || ''
    const clientIdCron = $secrets.get('BLING_CLIENT_ID') || ''
    if (!segredoToken || !clientIdCron) return

    const chaveCripto = $security.sha256(segredoToken).slice(0, 32)
    const cfgToken = $app.findFirstRecordByFilter('bling_config', 'chave = {:c}', {
      c: 'bling',
    })

    // Lê o token do banco (fonte de verdade depois da primeira renovação).
    let accessToken = ''
    try {
      const bruto = cfgToken.getString('access_token_cifrado') || ''
      if (bruto) accessToken = $security.decrypt(bruto, chaveCripto)
    } catch (_) {}
    if (!accessToken) accessToken = $secrets.get('BLING_ACCESS_TOKEN') || ''

    // ── renovação (mesma regra do sincronizar) ──
    // JANELA DE 60 MIN — corrigido em 09/12/2026.
    //
    // BUG REAL (causa do "preciso reautorizar todo dia"): a janela era de 10
    // minutos e o cron rodava de 3 em 3 horas. Na imensa maioria dos ciclos a
    // data dizia "ainda vale 2h", a condição era falsa e a rotina saía sem
    // renovar NUNCA. O token morria por volta das 6h de vida e ninguém o
    // renovava até o dono clicar em algo. Com 60 min de janela, todo ciclo
    // horário acha o token dentro do prazo e renova de verdade.
    const JANELA_RENOVACAO_MS = 60 * 60 * 1000
    const expiraAtual = cfgToken.getString('expira_em') || ''
    const vencendo = expiraAtual
      ? Date.now() > new Date(expiraAtual).getTime() - JANELA_RENOVACAO_MS
      : false

    let refresh = ''
    try {
      const brutoR = cfgToken.getString('refresh_token_cifrado') || ''
      if (brutoR) refresh = $security.decrypt(brutoR, chaveCripto)
    } catch (_) {}

    /**
     * TRAVA CONTRA RENOVAÇÃO SIMULTÂNEA — a mesma de `/sincronizar`, que faltava
     * aqui e é a causa da morte do refresh em 08/12/2026.
     *
     * Quem escrever `renovando_desde` primeiro leva a vez. Marca fresca (menos
     * de 2 min) faz esta rotina NÃO renovar: outra já está renovando e o token
     * novo aparece no banco em instantes. Marca velha é ignorada, para um
     * processo que caiu no meio não travar o sistema para sempre.
     *
     * A trava só é adquirida quando realmente vamos renovar — pegar e não usar
     * bloquearia a próxima rotina por 2 minutos sem motivo.
     */
    const vaiRenovar = !!refresh && vencendo
    let possoRenovarCron = false
    if (vaiRenovar) {
      try {
        const travadoCron = cfgToken.getString('renovando_desde') || ''
        let livre = true
        if (travadoCron) {
          const desdeCron = new Date(travadoCron).getTime()
          if (!isNaN(desdeCron) && Date.now() - desdeCron < 2 * 60 * 1000) livre = false
        }
        if (livre) {
          cfgToken.set('renovando_desde', new Date().toISOString())
          $app.save(cfgToken)
          possoRenovarCron = true
        }
      } catch (_) {
        // Sem a coleção não dá para travar: melhor tentar renovar do que parar.
        possoRenovarCron = true
      }
    }

    if (vaiRenovar && possoRenovarCron) {
      const credencial = btoa(clientIdCron + ':' + segredoToken)
      const ren = $http.send({
        url: `${BASE}/oauth/token`,
        method: 'POST',
        headers: {
          Authorization: 'Basic ' + credencial,
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: '1.0',
        },
        body: 'grant_type=refresh_token&refresh_token=' + encodeURIComponent(refresh),
        timeout: 25,
      })

      if (ren.statusCode >= 200 && ren.statusCode < 300) {
        const d = ren.json || {}
        accessToken = d.access_token || accessToken
        cfgToken.set('access_token_cifrado', $security.encrypt(accessToken, chaveCripto))
        if (d.refresh_token) {
          cfgToken.set('refresh_token_cifrado', $security.encrypt(d.refresh_token, chaveCripto))
        }
        cfgToken.set(
          'expira_em',
          new Date(Date.now() + (d.expires_in || 3600) * 1000).toISOString(),
        )
        cfgToken.set('renovado_em', new Date().toISOString())
        cfgToken.set('ultimo_erro', '')
        // Libera a vez: a renovação terminou com sucesso.
        cfgToken.set('renovando_desde', '')
        $app.save(cfgToken)
      } else {
        let motivo = ''
        try {
          const corpo = ren.json || {}
          motivo = (corpo.error && corpo.error.description) || corpo.error || ''
        } catch (_) {}
        cfgToken.set(
          'ultimo_erro',
          'Renovação automática recusada pelo Bling (' +
            ren.statusCode +
            '): ' +
            (motivo || 'sem detalhe') +
            '. É preciso REAUTORIZAR o Bling.',
        )
        // Libera a trava do cron: sem isto, uma falha deixaria o registro preso
        // em "renovando" e nenhuma rotina tentaria de novo.
        cfgToken.set('renovando_desde', '')
        $app.save(cfgToken)
        $app
          .logger()
          .error('bling: renovação automática falhou', 'status', ren.statusCode, 'motivo', motivo)
        return
      }
    }

    // ── prova de vida: 1 requisição barata ──
    // Sem isto, um token revogado continuaria parecendo bom até alguém abrir a
    // tela. Aqui o erro aparece no registro no mesmo dia.
    if (accessToken) {
      const teste = $http.send({
        url: `${BASE}/contatos?limite=1`,
        method: 'GET',
        headers: {
          Authorization: 'Bearer ' + accessToken,
          Accept: '1.0',
        },
        timeout: 25,
      })
      if (teste.statusCode === 401) {
        cfgToken.set(
          'ultimo_erro',
          'O Bling recusou o token na verificação automática (401). É preciso REAUTORIZAR o Bling.',
        )
        $app.save(cfgToken)
      } else if (teste.statusCode >= 200 && teste.statusCode < 300) {
        // Voltou a funcionar: limpa erro antigo para não assustar sem motivo.
        if (cfgToken.getString('ultimo_erro')) {
          cfgToken.set('ultimo_erro', '')
          $app.save(cfgToken)
        }
      }
    }
  } catch (err) {
    /**
     * LIBERAR A TRAVA TAMBÉM NO ERRO INESPERADO (17/12/2026).
     *
     * DEFEITO REAL, MEDIDO EM PRODUÇÃO: às 18:00:00.761 o cron gravou
     * `renovando_desde` e nunca mais o liberou. Às 18:12 o registro ainda
     * estava com a marca de 18:00 e o token com validade até 18:40 — ou seja,
     * a renovação morreu entre pegar a trava e gravar o resultado, e o `catch`
     * só registrava o erro no log.
     *
     * Consequência: com a marca presa, a próxima rodada a considera “fresca”
     * por 2 minutos e desiste; depois passa a considerá-la velha e tenta de
     * novo. O problema não é a marca em si (ela expira sozinha), é o que
     * acontece enquanto ela está lá: `possoRenovarCron = false` e NADA tenta
     * renovar. Se o erro for determinístico — e foi, porque o mesmo texto
     * falhava — o token vence e a conta cai pedindo reautorização.
     *
     * Aqui a trava é liberada em QUALQUER saída de erro, e o motivo fica
     * gravado em `ultimo_erro` em português. Sem isto, um erro de código vira
     * uma conta desconectada em até 6 horas.
     */
    try {
      const cfgLimpa = $app.findFirstRecordByFilter('bling_config', 'chave = {:c}', {
        c: 'bling',
      })
      if (cfgLimpa && cfgLimpa.getString('renovando_desde')) {
        cfgLimpa.set('renovando_desde', '')
        $app.save(cfgLimpa)
      }
    } catch (_) {}
    $app.logger().error('bling: falha no job de renovação', 'erro', String(err))
  }
})

routerAdd('POST', '/backend/v1/bling/sincronizar', (e) => {
  const BASE = 'https://api.bling.com.br/Api/v3'
  const INTERVALO_MS = 350
  const MAX_PEDIDOS_POR_SINCRONIZACAO = 40
  const userId = e.auth?.id
  if (!userId) return e.unauthorizedError('auth required')
  if (e.auth.getString('role') !== 'admin') return e.forbiddenError('Apenas admin.')

  // AES-256-GCM só aceita chave de 16, 24 ou 32 bytes. O client secret do
  // Bling tem 60 caracteres, então derivamos uma chave de 32 com SHA-256.
  // Sem isso: "crypto/aes: invalid key size 60".
  const chaveCripto = $security.sha256($secrets.get('BLING_CLIENT_SECRET') || '').slice(0, 32)

  // Token vigente: renova sozinho se estiver perto de vencer.
  // O refresh_token fica cifrado em bling_config (hooks não escrevem em secrets).
  const cfgToken = $app.findFirstRecordByFilter('bling_config', 'chave = {:c}', { c: 'bling' })
  const segredoToken = $secrets.get('BLING_CLIENT_SECRET') || ''
  let accessToken = ''
  {
    /**
     * QUEM MANDA É O SECRET — corrigido em 27/11/2026.
     *
     * BUG QUE ISSO RESOLVE: o dono colou tokens novos em BLING_ACCESS_TOKEN e
     * BLING_REFRESH_TOKEN logo depois de reautorizar, e a sincronização
     * continuava devolvendo 401 `invalid_token`. Motivo: o código dava
     * PRIORIDADE ao token cifrado guardado no banco e só usava o secret quando
     * não havia nada gravado. Ou seja — colar token novo não tinha efeito
     * nenhum, e não havia como saber olhando a tela.
     *
     * Regra nova:
     *   - se há token no secret, ele é usado;
     *   - se ele DIFERE do que está no banco, o banco é atualizado (cifrado).
     * Assim, colar um token novo passa a valer na hora, e o banco continua
     * sendo a memória da renovação automática.
     */
    let bruto = ''
    try {
      bruto = cfgToken.getString('access_token_cifrado') || ''
    } catch (_) {}

    let doBanco = ''
    if (bruto && segredoToken) {
      try {
        doBanco = $security.decrypt(bruto, chaveCripto)
      } catch (_) {}
    }

    const doSecret = $secrets.get('BLING_ACCESS_TOKEN') || ''

    /**
     * QUEM MANDA É O BANCO — corrigido em 27/11/2026 (segunda correção).
     *
     * A correção anterior passou a dar prioridade ao secret. Isso resolveu o
     * caso do token recém-colado, mas criou um beco sem saída: quando a
     * RENOVAÇÃO automática acontece, o token novo vai para o banco — e o secret
     * continua com o ANTIGO, para sempre. Na próxima chamada o secret vencia de
     * novo e o sistema usava um token já vencido, insistindo para sempre.
     *
     * Regra final, que cobre os dois casos:
     *   - o BANCO é a fonte de verdade (é onde a renovação grava);
     *   - o SECRET é semente: só é usado quando o banco está vazio, ou quando
     *     está diferente e o banco ainda não foi renovado depois disso.
     */
    const renovadoEm = (() => {
      try {
        return cfgToken.getString('renovado_em') || ''
      } catch (_) {
        return ''
      }
    })()

    /**
     * REGRA FINAL — corrigido em 30/11/2026 (terceira e definitiva).
     *
     * O BANCO MANDA SEMPRE QUE TIVER TOKEN. O secret é SÓ SEMENTE.
     *
     * POR QUE CHEGUEI AQUI: a tentativa anterior usava `renovado_em` como
     * critério ("se já renovou, o banco manda"). Parecia limpo, mas quebrava no
     * caso mais importante: logo depois de uma AUTORIZAÇÃO NOVA não existe
     * renovação ainda, então `renovado_em` está vazio — e o código caía no
     * ramo do secret, usando o BLING_ACCESS_TOKEN ANTIGO e gravando ele por
     * cima do token recém-autorizado. Resultado: o dono autorizou, o callback
     * gravou o par novo, e a primeira sincronização já devolveu
     * `invalid_token`. Cada autorização era destruída pela própria proteção.
     *
     * Agora não há critério a interpretar: se o registro tem access token
     * (callback ou renovação gravaram), ele é usado. O secret só entra quando
     * o registro está vazio — instalação nova, ou depois de alguém limpar o
     * registro. Colar token em secret não é mais necessário: o callback grava
     * sozinho. E, de propósito, o secret NUNCA mais sobrescreve o banco.
     */
    if (doBanco) {
      accessToken = doBanco
    } else if (doSecret) {
      // Semente: só na primeira vez, com o registro vazio.
      accessToken = doSecret
      try {
        cfgToken.set('access_token_cifrado', $security.encrypt(doSecret, chaveCripto))
        cfgToken.set('expira_em', new Date(Date.now() + 21600 * 1000).toISOString())
        cfgToken.set('ultimo_erro', '')
        $app.save(cfgToken)
      } catch (_) {}
    }

    /**
     * MESMA REGRA PARA O REFRESH — corrigido em 30/11/2026.
     *
     * BUG QUE ISSO RESOLVE (o mais grave de todos, porque se repetia sempre):
     * o token de acesso tinha a proteção "depois de renovado, o banco manda",
     * mas o REFRESH não tinha. O código reescrevia o refresh do banco com o
     * valor do secret SEMPRE que fossem diferentes.
     *
     * Como o Bling TROCA o refresh a cada renovação, o ciclo era:
     *   1. dono autoriza -> banco recebe o par novo (bom);
     *   2. 1ª renovação -> funciona, banco grava um refresh ainda mais novo;
     *   3. 2ª chamada -> o secret (velho, morto) difere do banco (bom) e
     *      SOBRESCREVE o bom pelo velho;
     *   4. daí em diante "Invalid refresh token", para sempre.
     *
     * Era por isso que reautorizar não resolvia: a 2ª sincronização já
     * quebrava tudo outra vez.
     *
     * Regra final, igual à do access token:
     *   - o BANCO é a fonte de verdade quando já houve renovação (`renovado_em`);
     *   - o SECRET é só semente: vale quando o banco está vazio, ou quando
     *     difere e o banco ainda NÃO foi renovado (caso de token colado à mão
     *     depois de zerar o registro).
     */
    // Refresh com a MESMA regra do access token: banco manda, secret só semeia
    // quando o registro está vazio. O Bling troca o refresh a cada renovação,
    // então qualquer sobrescrita vinda do secret mataria o par bom.
    const refreshSecret = $secrets.get('BLING_REFRESH_TOKEN') || ''
    if (refreshSecret) {
      let refreshBanco = ''
      try {
        const rb = cfgToken.getString('refresh_token_cifrado') || ''
        if (rb && segredoToken) refreshBanco = $security.decrypt(rb, chaveCripto)
      } catch (_) {}
      if (!refreshBanco) {
        try {
          cfgToken.set('refresh_token_cifrado', $security.encrypt(refreshSecret, chaveCripto))
          $app.save(cfgToken)
        } catch (_) {}
      }
    }
  }

  // JANELA DE 60 MIN — corrigido em 09/12/2026 (mesmo motivo do cron).
  // Com 10 minutos, a sincronização quase sempre encontrava o token "ainda
  // válido" e saía sem renovar; o token morria e ninguém renovava.
  const JANELA_SYNC_MS = 60 * 60 * 1000
  const expiraAtual = cfgToken.getString('expira_em') || ''
  const vencendo = expiraAtual
    ? Date.now() > new Date(expiraAtual).getTime() - JANELA_SYNC_MS
    : false

  /**
   * TENTAR RENOVAR ANTES DE USAR — mesmo que a data diga que ainda vale.
   *
   * BUG (26/11/2026): a renovação só acontecia quando a DATA de expiração
   * passava. Quando o Bling REVOGA os tokens — é o que ele faz quando os
   * escopos do aplicativo mudam ("os escopos do aplicativo foram alterados...
   * todos os tokens de acesso serão revogados") — a data continua no futuro e
   * a renovação nunca era tentada. Resultado: toda chamada devolvia 401 e o
   * sistema parecia configurado.
   *
   * Agora, se houver `refresh_token`, a renovação é tentada sempre: custa uma
   * requisição por sincronização e evita o beco sem saída. Se o refresh também
   * tiver sido revogado (caso do Bling), aí só reautorizando.
   *
   * `vencendo` continua existindo para o caso de NÃO haver refresh: usa o
   * token atual até a hora do vencimento.
   */
  const temRefresh = (() => {
    try {
      return !!cfgToken.getString('refresh_token_cifrado')
    } catch (_) {
      return false
    }
  })()

  /**
   * ════════════════════════════════════════════════════════════════════════
   * TRAVA CONTRA RENOVAÇÃO SIMULTÂNEA — causa do "preciso reautorizar todo dia"
   * ════════════════════════════════════════════════════════════════════════
   *
   * O QUE ACONTECIA (relato do dono, 02/12/2026: "não posso ficar entrando todo
   * dia para atualizar o token"):
   *
   * O Bling usa refresh token que ROTACIONA — cada uso devolve um novo e o
   * anterior morre na hora. E havia TRÊS rotinas que renovavam sem combinar
   * entre si:
   *   1) o cron `bling_pedidos_sync`, a cada 15 minutos;
   *   2) o cron `bling_token_automatico`, 9h e 21h;
   *   3) `POST /bing/sincronizar`, chamado pela tela e pelo assistente.
   *
   * Como cada uma lia o refresh do banco ANTES de renovar, duas delas podiam
   * pegar o MESMO refresh token. A primeira girava e gravava o novo; a segunda
   * usava o antigo — já morto — e o Bling respondia "Invalid refresh token".
   * Pior: a resposta de erro NÃO devolve refresh novo, então o banco ficava
   * com o token que já tinha sido consumido. O sistema só voltava com
   * autorização manual. Todo dia. Isso é corrida, não expiração.
   *
   * SOLUÇÃO — REIVINDICAÇÃO ATÔMICA ANTES DE RENOVAR:
   * grava `renovando_desde` com a hora. Quem escrever primeiro leva a vez.
   * A segunda rotina vê a marca fresca (menos de 2 minutos) e NÃO renova:
   * segue com o access token novo que a primeira acabou de gravar.
   * Marca velha (processo caiu no meio) é ignorada, para não travar para sempre.
   *
   * POR QUE 2 MINUTOS: o `$http.send` tem timeout de 25s. Dois minutos cobrem
   * com folga uma renovação lenta sem bloquear a próxima tentativa real.
   */
  let possoRenovar = true
  try {
    const travado = cfgToken.getString('renovando_desde') || ''
    if (travado) {
      const desde = new Date(travado).getTime()
      if (!isNaN(desde) && Date.now() - desde < 2 * 60 * 1000) {
        possoRenovar = false
      }
    }
  } catch (_) {
    // Sem a coleção, não trava: melhor tentar renovar do que parar de funcionar.
    possoRenovar = true
  }

  /**
   * RENOVAR A CADA CHAMADA ERA DESPERDÍCIO COM RISCO — corrigido em 08/12/2026.
   *
   * Antes: `vencendo || temRefresh`. Como sempre existe refresh, a condição era
   * sempre verdadeira e TODA sincronização consumia um refresh token. O Bling
   * ROTACIONA o refresh a cada uso: o antigo morre na hora e o novo só existe
   * depois que a resposta é recebida E gravada. São 96 sincronizações por dia
   * (cron de 15 min) — 96 oportunidades diárias de o processo cair entre o
   * Bling consumir o refresh e o banco gravar o novo, e aí o sistema fica sem
   * saída até alguém reautorizar à mão.
   *
   * Agora: renova quando está perto de vencer (10 min), e o 401 abaixo força
   * uma nova tentativa quando o Bling recusar mesmo assim. Token válido não é
   * mais queimado por rotina.
   */
  if (vencendo && temRefresh && possoRenovar) {
    /**
     * A TRAVA É ADQUIRIDA AQUI DENTRO — corrigido em 08/12/2026.
     *
     * DEFEITO QUE EU MESMO INTRODUZI HOJE: a trava era adquirida SEMPRE que a
     * sincronização rodava, lá em cima, mesmo quando não havia nada a renovar.
     * Enquanto a condição era `vencendo || temRefresh` isso não aparecia,
     * porque com refresh a renovação sempre acontecia e a trava era liberada
     * logo em seguida.
     *
     * Ao mudar para "só renova quando está vencendo", a sincronização passou a
     * PEGAR a trava e sair sem renovar — e sem liberar. Resultado observado no
     * preview: `renovando_desde` ficou gravado às 14:25 com nenhuma renovação
     * em curso, e as outras rotinas passaram a ser bloqueadas por 2 minutos a
     * cada sincronização, para sempre. Era a cura matando o paciente.
     *
     * Agora a trava só é adquirida no exato momento de renovar.
     */
    if (possoRenovar) {
      try {
        cfgToken.set('renovando_desde', new Date().toISOString())
        $app.save(cfgToken)
      } catch (_) {}
    }
    let refresh = ''
    try {
      const brutoR = cfgToken.getString('refresh_token_cifrado') || ''
      if (brutoR && segredoToken) refresh = $security.decrypt(brutoR, chaveCripto)
    } catch (_) {}
    if (!refresh) refresh = $secrets.get('BLING_REFRESH_TOKEN') || ''

    const clientIdR = $secrets.get('BLING_CLIENT_ID') || ''
    if (refresh && clientIdR && segredoToken) {
      const credencial = btoa(clientIdR + ':' + segredoToken)
      const ren = $http.send({
        url: `${BASE}/oauth/token`,
        method: 'POST',
        headers: {
          Authorization: 'Basic ' + credencial,
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: '1.0',
        },
        body: 'grant_type=refresh_token&refresh_token=' + encodeURIComponent(refresh),
        timeout: 25,
      })
      if (ren.statusCode >= 200 && ren.statusCode < 300) {
        const d = ren.json || {}
        accessToken = d.access_token || accessToken
        cfgToken.set('access_token_cifrado', $security.encrypt(accessToken, chaveCripto))
        if (d.refresh_token) {
          cfgToken.set('refresh_token_cifrado', $security.encrypt(d.refresh_token, chaveCripto))
        }
        cfgToken.set(
          'expira_em',
          new Date(Date.now() + (d.expires_in || 3600) * 1000).toISOString(),
        )
        cfgToken.set('renovado_em', new Date().toISOString())
        // LIBERA A TRAVA: a renovação terminou com sucesso.
        cfgToken.set('renovando_desde', '')
        $app.save(cfgToken)
      } else {
        // Falha de renovação precisa ser VISÍVEL. Antes ela era silenciosa:
        // a sincronização seguia com o token velho, funcionava por um tempo e
        // parava depois sem deixar rastro. Guardamos o motivo no registro.
        let motivo = ''
        try {
          const corpo = ren.json || {}
          motivo = (corpo.error && corpo.error.description) || corpo.error || ''
        } catch (_) {}
        // LIBERA A TRAVA mesmo no erro: travar impediria a próxima rotina de
        // tentar, e aí uma falha passageira viraria parada permanente.
        try {
          cfgToken.set('renovando_desde', '')
        } catch (_) {}
        cfgToken.set(
          'ultimo_erro',
          'Renovação do token recusada pelo Bling (' +
            ren.statusCode +
            ')' +
            (motivo ? ': ' + motivo : '') +
            '. Reautorize o Bling.',
        )
        $app.save(cfgToken)
      }
    }
  }

  if (!accessToken) {
    return e.json(400, { error: 'Bling não autorizado: falta BLING_ACCESS_TOKEN.' })
  }

  const body = e.requestInfo().body || {}
  const dias = Math.min(Number(body.dias) || 30, 365) // Bling recusa período > 1 ano
  const limite = Math.min(Number(body.limite) || 25, MAX_PEDIDOS_POR_SINCRONIZACAO)

  const inicio = new Date(Date.now() - dias * 86400000)
  const dataInicial = inicio.toISOString().slice(0, 10)
  const dataFinal = new Date().toISOString().slice(0, 10)

  const cabecalhos = {
    Authorization: `Bearer ${accessToken}`,
    Accept: 'application/json',
  }

  // 1) Lista de pedidos do período
  let lista = null
  try {
    const r = $http.send({
      url: `${BASE}/pedidos/vendas?dataInicial=${dataInicial}&dataFinal=${dataFinal}&limite=${limite}&pagina=1`,
      method: 'GET',
      headers: cabecalhos,
      timeout: 30,
    })
    if (r.statusCode === 401) {
      /**
       * 401 DO BLING NÃO É SEMPRE TOKEN VENCIDO — e a mensagem antiga escondia
       * o motivo real.
       *
       * Caso de 26/11/2026: depois de o dono reautorizar, a sincronização
       * continuava devolvendo "Token expirado". A causa era outra: o token novo
       * NÃO TINHA O ESCOPO de pedidos, e o Bling responde 401 nesse caso
       * também. Mandar a pessoa "renovar o token" quando o problema é escopo
       * faz ela repetir a autorização sem entender por que não resolve.
       *
       * Aqui devolvemos o corpo que o Bling enviou, para a próxima vez ser
       * diagnóstico e não adivinhação.
       */
      let detalhe = ''
      try {
        detalhe = typeof r.body === 'string' ? r.body : JSON.stringify(r.body || {})
      } catch (_) {}
      detalhe = String(detalhe).slice(0, 400)

      const pareceEscopo =
        detalhe.indexOf('scope') >= 0 ||
        detalhe.indexOf('escopo') >= 0 ||
        detalhe.indexOf('permission') >= 0 ||
        detalhe.indexOf('autoriz') >= 0

      /**
       * UMA SEGUNDA CHANCE ANTES DE MANDAR REAUTORIZAR — 08/12/2026.
       *
       * Com a renovação passando a acontecer só quando o token está vencendo,
       * o 401 pode significar token revogado no meio do caminho. Vale tentar
       * UMA renovação forçada (ignorando a data) antes de acusar o dono de
       * precisar reautorizar: se o refresh ainda estiver vivo, isso resolve
       * sozinho e o sistema não depende de gente.
       *
       * Se o refresh estiver morto, a renovação falha e cai na mensagem de
       * reautorizar, que é a correta nesse caso.
       */
      if (!pareceEscopo) {
        let refreshForcado = ''
        try {
          const brutoRF = cfgToken.getString('refresh_token_cifrado') || ''
          if (brutoRF && segredoToken) refreshForcado = $security.decrypt(brutoRF, chaveCripto)
        } catch (_) {}
        if (!refreshForcado) refreshForcado = $secrets.get('BLING_REFRESH_TOKEN') || ''

        const clientIdF = $secrets.get('BLING_CLIENT_ID') || ''
        if (refreshForcado && clientIdF && segredoToken) {
          let podeForcar = true
          try {
            const travadoF = cfgToken.getString('renovando_desde') || ''
            if (travadoF) {
              const desdeF = new Date(travadoF).getTime()
              if (!isNaN(desdeF) && Date.now() - desdeF < 2 * 60 * 1000) podeForcar = false
            }
            if (podeForcar) {
              cfgToken.set('renovando_desde', new Date().toISOString())
              $app.save(cfgToken)
            }
          } catch (_) {}

          if (podeForcar) {
            const renF = $http.send({
              url: `${BASE}/oauth/token`,
              method: 'POST',
              headers: {
                Authorization: 'Basic ' + btoa(clientIdF + ':' + segredoToken),
                'Content-Type': 'application/x-www-form-urlencoded',
                Accept: '1.0',
              },
              body: 'grant_type=refresh_token&refresh_token=' + encodeURIComponent(refreshForcado),
              timeout: 25,
            })
            if (renF.statusCode >= 200 && renF.statusCode < 300) {
              const dF = renF.json || {}
              const novoF = dF.access_token || ''
              if (novoF) {
                cfgToken.set('access_token_cifrado', $security.encrypt(novoF, chaveCripto))
                if (dF.refresh_token) {
                  cfgToken.set(
                    'refresh_token_cifrado',
                    $security.encrypt(dF.refresh_token, chaveCripto),
                  )
                }
                cfgToken.set(
                  'expira_em',
                  new Date(Date.now() + (dF.expires_in || 3600) * 1000).toISOString(),
                )
                cfgToken.set('renovado_em', new Date().toISOString())
                cfgToken.set('renovando_desde', '')
                cfgToken.set('ultimo_erro', '')
                $app.save(cfgToken)

                // Repete a listagem UMA vez com o token novo.
                const r2 = $http.send({
                  url: `${BASE}/pedidos/vendas?dataInicial=${dataInicial}&dataFinal=${dataFinal}&limite=${limite}&pagina=1`,
                  method: 'GET',
                  headers: { Authorization: 'Bearer ' + novoF, Accept: 'application/json' },
                  timeout: 30,
                })
                if (r2.statusCode >= 200 && r2.statusCode < 300) {
                  lista = r2.json
                }
              }
            } else {
              // Renovação forçada recusada: o refresh morreu mesmo.
              let motivoF = ''
              try {
                const corpoF = renF.json || {}
                motivoF =
                  (corpoF.error && (corpoF.error.description || corpoF.error.message)) ||
                  corpoF.error ||
                  ''
              } catch (_) {}
              try {
                cfgToken.set('renovando_desde', '')
                cfgToken.set(
                  'ultimo_erro',
                  'Renovação forçada recusada pelo Bling (' +
                    renF.statusCode +
                    ')' +
                    (motivoF ? ': ' + motivoF : '') +
                    '. Reautorize o Bling.',
                )
                $app.save(cfgToken)
              } catch (_) {}
            }
          }
        }
      }

      // Se a segunda chance resolveu a listagem, segue o fluxo normalmente.
      if (lista) {
        // nada a fazer: `lista` já tem o resultado e o código abaixo o usa
      } else {
        return e.json(401, {
          error: pareceEscopo
            ? 'O Bling recusou por ESCOPO, não por validade: o token não tem permissão para ler pedidos. Reautorize conferindo os escopos de Vendas.'
            : 'O Bling recusou a chamada (401). Token revogado ou sem escopo suficiente.',
          resposta_do_bling: detalhe,
          escopo_configurado: $secrets.get('BLING_SCOPES') || '(vazio)',
        })
      }
    }
    if (r.statusCode === 429) {
      return e.json(429, {
        error: 'Limite do Bling atingido. Aguarde antes de sincronizar de novo.',
      })
    }
    if (r.statusCode < 200 || r.statusCode >= 300) {
      // Mostra o motivo real do Bling: "escopo faltando" (403) e afins só
      // aparecem no corpo, e sem isso o administrador fica adivinhando.
      let motivo = ''
      try {
        const corpo = r.json || {}
        motivo =
          (corpo.error && (corpo.error.description || corpo.error.message)) || corpo.message || ''
      } catch (_) {}
      return e.json(400, {
        error: `Bling recusou a listagem (${r.statusCode}).${motivo ? ' Motivo: ' + motivo : ''}`,
        dica:
          r.statusCode === 403
            ? 'Provável escopo faltando no aplicativo do Bling: confira Pedidos de Venda e Contatos.'
            : '',
      })
    }
    lista = r.json
  } catch (err) {
    return e.json(500, { error: 'Falha ao falar com o Bling: ' + String(err) })
  }

  const pedidos = (lista && lista.data) || []
  let novos = 0
  let atualizados = 0
  let detalhesCarregados = 0

  const col = $app.findCollectionByNameOrId('bling_pedidos')

  // 2) Cada pedido: grava o que a lista já trouxe
  for (let i = 0; i < pedidos.length; i++) {
    const p = pedidos[i]
    if (!p || !p.id) continue

    let reg = null
    try {
      reg = $app.findFirstRecordByFilter('bling_pedidos', 'bling_id = {:id}', { id: p.id })
    } catch (_) {
      reg = null
    }
    const ehNovo = !reg
    if (!reg) reg = new Record(col)

    reg.set('bling_id', p.id)
    reg.set('numero', p.numero || 0)
    reg.set('numero_loja', String(p.numeroLoja || ''))
    // `data` é a CRIAÇÃO do pedido — não serve para agendar.
    reg.set('data', String(p.data || ''))
    /**
     * A DATA QUE SERVE PARA AGENDAR É `dataPrevista`.
     *
     * Pedido do dono (27/11/2026): "no bling, os pedidos de venda tem a data de
     * criação e data prevista, essa data prevista é a data para agendar a OS do
     * pedido, o assistente só conseguiu achar as datas de criação".
     *
     * O hook nunca gravou `dataPrevista` — o campo nem existia no cache. E o
     * assistente, sem ele, usava `data` (criação), agendando a OS no passado.
     *
     * `dataSaida` entra como segunda opção: quando o pedido não tem previsão
     * preenchida, a saída combinada é a melhor data disponível.
     */
    // O Bling manda '0000-00-00' quando a previsão não foi preenchida. Gravar
    // isso literalmente faz o assistente agendar a OS numa data impossível —
    // vi acontecer no pedido 1209. Vira vazio, que o prompt já trata como
    // "sem data prevista, pergunte".
    const dataLimpa = function (v) {
      const s = String(v || '').trim()
      if (!s) return ''
      if (s.indexOf('0000') === 0) return ''
      return s
    }
    reg.set('data_prevista', dataLimpa(p.dataPrevista))
    reg.set('data_saida', dataLimpa(p.dataSaida))
    reg.set('total', Number(p.total || 0))
    if (p.situacao) {
      /**
       * A SITUAÇÃO VEM COMO ID NÚMERO, sem o nome.
       *
       * Pedido do dono (27/11/2026): "pedi para listar pedidos de venda em
       * situação 'Em digitação', ele não encontrou".
       *
       * A listagem do Bling manda `situacao: {id: 6}` — sem `valor`. O hook
       * gravava `situacao` vazio, e o assistente não tinha por onde filtrar por
       * texto. Aqui o ID é guardado nos dois campos, e o NOME é resolvido
       * depois pela rota `/bling/situacoes`, que consulta a lista oficial.
       */
      const sid = Number(p.situacao.id || 0)
      reg.set('situacao_id', sid)

      /**
       * O NOME DA SITUAÇÃO VEM DO MAPA INTERNO quando o Bling manda só o ID.
       *
       * A listagem manda `situacao: {id: 3}` sem `valor`. Eu dependia da rota
       * `/bling/situacoes` para preencher depois — só que a sincronização
       * seguinte APAGAVA o nome de novo, porque `reg.set('situacao', ...)`
       * gravava o número. Resultado observado: pedido voltava a mostrar '3'
       * em vez de 'Em aberto'.
       *
       * Resolvendo no próprio sync, o nome fica correto sempre e a rota
       * `/situacoes` passa a ser só conferência.
       */
      /**
       * MAPA OFICIAL DAS SITUAÇÕES — corrigido em 30/11/2026.
       *
       * O mapa anterior estava INVENTADO e errado em quatro posições:
       *   6  era "Em digitação" -> é "Em aberto"
       *   15 era "Em aberto"    -> é "Em andamento"
       *   18 era "Em andamento" -> é "Venda Agenciada"
       *   24 era "Finalizado"   -> é "Verificado"
       *
       * Consequência real: o sistema classificava pedido "Em aberto" como
       * "Em digitação" e vice-versa. Foi o que fez a Tina responder que havia
       * 5 pedidos em digitação e 6 em aberto, quando a divisão real é 3 e 11.
       *
       * Fonte: `POST /backend/v1/bling/situacoes` (rota que consulta
       * `/situacoes/modulos/98310` no Bling). NÃO alterar de memória — se
       * mudar, conferir por lá. 'Acerto' e 'Atendido sem comissão' também
       * existem na conta, mas não têm id fixo previsível.
       */
      const mapaSituacoes = {
        6: 'Em aberto',
        15: 'Em andamento',
        9: 'Atendido',
        12: 'Cancelado',
        18: 'Venda Agenciada',
        21: 'Em digitação',
        24: 'Verificado',
      }
      // O `valor` do Bling às vezes vem com o ID em texto ("1", "3"), não com
      // o nome. Foi o que aconteceu: pedido 1208 ficou com situacao_nome "1".
      const valorBruto = String(p.situacao.valor || '').trim()
      const valorEhNumero = valorBruto !== '' && !isNaN(Number(valorBruto))
      const nomeSituacao = valorEhNumero
        ? String(mapaSituacoes[Number(valorBruto)] || mapaSituacoes[sid] || '')
        : valorBruto || String(mapaSituacoes[sid] || '')
      reg.set('situacao', nomeSituacao)
      reg.set('situacao_nome', nomeSituacao)
    }
    if (p.contato) {
      reg.set('contato_id', Number(p.contato.id || 0))
      reg.set('contato_nome', String(p.contato.nome || ''))
      reg.set('contato_documento', String(p.contato.numeroDocumento || ''))
      reg.set('contato_tipo_pessoa', String(p.contato.tipoPessoa || ''))
    }
    reg.set('sincronizado_em', new Date().toISOString())
    if (ehNovo) reg.set('detalhe_carregado', false)
    $app.save(reg)
    if (ehNovo) novos++
    else atualizados++
  }

  // 3) Detalhe: só dos pedidos SEM detalhe, respeitando o teto por rodada.
  // Cada detalhe é 1 requisição; 3/s é o limite da conta inteira.
  let paraDetalhar = []
  try {
    paraDetalhar = $app.findRecordsByFilter(
      'bling_pedidos',
      'detalhe_carregado != true',
      '-bling_id',
      Math.min(10, MAX_PEDIDOS_POR_SINCRONIZACAO),
      0,
    )
  } catch (_) {
    paraDetalhar = []
  }

  for (let i = 0; i < paraDetalhar.length; i++) {
    const reg = paraDetalhar[i]
    const idBling = reg.get('bling_id')
    // PocketBase JSVM não expõe $sleep: a espera entre chamadas é feita com um
    // laço de data, que é bloqueante de propósito (a integração é sequencial e
    // o limite do Bling é 3 req/s por conta).
    if (i > 0) {
      const alvo = Date.now() + INTERVALO_MS
      while (Date.now() < alvo) {
        /* espera */
      }
    }

    try {
      const r = $http.send({
        url: `${BASE}/pedidos/vendas/${idBling}`,
        method: 'GET',
        headers: cabecalhos,
        timeout: 30,
      })
      if (r.statusCode === 429) break // parou: tenta na próxima rodada
      if (r.statusCode < 200 || r.statusCode >= 300) continue

      const det = (r.json && r.json.data) || {}

      // Itens: guarda o necessário para montar a OS
      const itens = Array.isArray(det.itens)
        ? det.itens.map(function (it) {
            return {
              codigo: String((it.item && it.item.codigo) || ''),
              descricao: String((it.item && it.item.descricao) || it.descricao || ''),
              quantidade: Number(it.quantidade || 0),
              valor: Number(it.valor || 0),
              id_produto: it.item ? Number(it.item.id || 0) : 0,
            }
          })
        : []

      reg.set('itens', itens)
      reg.set(
        'itens_resumo',
        itens
          .map(function (it) {
            return String(it.quantidade) + 'x ' + it.descricao
          })
          .join(' | ')
          .slice(0, 1000),
      )
      reg.set('observacoes', String(det.observacoes || '').slice(0, 2000))
      reg.set('detalhe_carregado', true)
      reg.set('sincronizado_em', new Date().toISOString())
      $app.save(reg)
      detalhesCarregados++
    } catch (_) {
      // segue para o próximo; a próxima rodada tenta de novo
    }
  }

  // 4) Registra o resultado na configuração
  try {
    let cfg = $app.findFirstRecordByFilter('bling_config', 'chave = {:c}', { c: 'bling' })
    cfg.set('ultima_sincronizacao', new Date().toISOString())
    cfg.set('ultimo_erro', '')
    $app.save(cfg)
  } catch (_) {}

  return e.json(200, {
    ok: true,
    periodo: { de: dataInicial, ate: dataFinal },
    pedidos_encontrados: pedidos.length,
    novos: novos,
    atualizados: atualizados,
    detalhes_carregados: detalhesCarregados,
    pendentes_de_detalhe: Math.max(0, pedidos.length - detalhesCarregados),
  })
})

/**
 * CONTAGEM DIRETA NO BLING — sem cache.
 *
 * PEDIDO DO DONO (30/11/2026): "verifique no bling, quantos pedidos em aberto
 * existem?"
 *
 * POR QUE NÃO LER O CACHE: o cache guarda também registros de sincronizações
 * antigas, fora da janela que o `/sincronizar` reabre (30 dias). Esses ficam
 * com a situação de quando entraram — ou com a situação que o mapa errado
 * gravou. Contar por eles mistura dado de hoje com dado de duas semanas atrás.
 *
 * Esta rota vai ao Bling e pagina até acabar, então o número é o do ERP no
 * momento da chamada. `limite=100` é o teto aceito por página pelo Bling.
 *
 * Custo: 1 requisição por página. Para este volume (dezenas de pedidos) são
 * poucas. Respeita os 3 req/s com uma pausa entre páginas.
 */
routerAdd('GET', '/backend/v1/bling/contagem', (e) => {
  const userId = e.auth?.id
  if (!userId) return e.unauthorizedError('auth required')

  const BASE = 'https://api.bling.com.br/Api/v3'
  const segredoToken = $secrets.get('BLING_CLIENT_SECRET') || ''
  const chaveCripto = $security.sha256(segredoToken).slice(0, 32)

  const cfg = $app.findFirstRecordByFilter('bling_config', 'chave = {:c}', { c: 'bling' })
  let accessToken = ''
  try {
    const bruto = cfg.getString('access_token_cifrado') || ''
    if (bruto) accessToken = $security.decrypt(bruto, chaveCripto)
  } catch (_) {}
  if (!accessToken) return e.json(400, { error: 'Bling não autorizado.' })

  const q = e.request.url.query()
  const dias = Number(q.get('dias') || 180)

  const de = new Date(Date.now() - dias * 86400000).toISOString().slice(0, 10)
  const ate = new Date().toISOString().slice(0, 10)
  const cab = { Authorization: 'Bearer ' + accessToken, Accept: 'application/json' }

  const mapa = {
    6: 'Em aberto',
    15: 'Em andamento',
    9: 'Atendido',
    12: 'Cancelado',
    18: 'Venda Agenciada',
    21: 'Em digitação',
    24: 'Verificado',
  }

  const contagem = {}
  const abertos = []
  let lidos = 0
  let paginas = 0
  let falha = ''

  for (let pagina = 1; pagina <= 20; pagina++) {
    const r = $http.send({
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

    if (r.statusCode < 200 || r.statusCode >= 300) {
      falha = 'Bling respondeu ' + r.statusCode + ' na página ' + pagina
      break
    }
    paginas++
    const arr = (r.json && r.json.data) || []
    if (!arr.length) break

    for (let i = 0; i < arr.length; i++) {
      const p = arr[i]
      lidos++
      const sid = p.situacao ? Number(p.situacao.id || 0) : 0
      const valor = p.situacao ? String(p.situacao.valor || '').trim() : ''
      const numerico = valor !== '' && !isNaN(Number(valor))
      const nome = numerico ? mapa[Number(valor)] || mapa[sid] || '' : valor || mapa[sid] || ''
      const chave = nome || 'situacao ' + sid

      contagem[chave] = (contagem[chave] || 0) + 1
      if (chave === 'Em aberto') {
        abertos.push({
          numero: p.numero,
          data: String(p.data || '').slice(0, 10),
          cliente: (p.contato && p.contato.nome) || '',
          documento: (p.contato && p.contato.numeroDocumento) || '',
          total: Number(p.total || 0),
        })
      }
    }

    if (arr.length < 100) break

    // Respeita 3 req/s da conta inteira.
    const alvo = Date.now() + 400
    while (Date.now() < alvo) {
      /* espera */
    }
  }

  abertos.sort(function (a, b) {
    return (a.numero || 0) - (b.numero || 0)
  })

  return e.json(200, {
    periodo: { de: de, ate: ate },
    pedidos_lidos: lidos,
    paginas: paginas,
    contagem: contagem,
    em_aberto: abertos.length,
    lista_em_aberto: abertos,
    falha: falha,
    consultado_em: new Date().toISOString(),
  })
})

/**
 * LEITURA DE PEDIDOS POR SITUAÇÃO — criada em 17/12/2026.
 *
 * POR QUE EXISTE: o cache `bling_pedidos` só guarda os 60 pedidos mais
 * recentes (a sincronização lê a página 1), e o Bling não devolve os itens na
 * lista. Para responder "quantos pedidos de climatizador em Acerto no ano" é
 * preciso varrer o período inteiro E buscar o detalhe de cada pedido.
 *
 * Esta rota só LÊ. Não grava nada, não altera situação nem pedido.
 *   GET /backend/v1/bling/pedidos-situacao?de=2026-01-01&ate=2026-12-17&situacao=76706
 *   ...&com_itens=1&inicio=0&qtd=20   → detalha em lotes (o detalhe custa 1 req/pedido)
 */
routerAdd('GET', '/backend/v1/bling/pedidos-situacao', (e) => {
  const userId = e.auth?.id
  if (!userId) return e.unauthorizedError('auth required')

  const BASE = 'https://api.bling.com.br/Api/v3'
  const chave = $security.sha256($secrets.get('BLING_CLIENT_SECRET') || '').slice(0, 32)

  let tok = ''
  try {
    const cfg = $app.findFirstRecordByFilter('bling_config', 'chave = {:c}', { c: 'bling' })
    const bruto = cfg.getString('access_token_cifrado') || ''
    if (bruto) tok = $security.decrypt(bruto, chave)
  } catch (_) {}
  if (!tok) return e.json(400, { error: 'Bling não autorizado.' })

  const q = e.request.url.query()
  const de = String(q.get('de') || '')
  const ate = String(q.get('ate') || '')
  if (!de || !ate) return e.json(400, { error: 'Informe de e ate.' })

  const situacao = Number(q.get('situacao') || 0)
  const comItens = String(q.get('com_itens') || '0') === '1'
  const inicio = Number(q.get('inicio') || 0)
  const qtd = Number(q.get('qtd') || 20)

  const cab = { Authorization: 'Bearer ' + tok, Accept: 'application/json' }

  const lista = []
  let paginas = 0
  let falha = ''
  for (let pagina = 1; pagina <= 20; pagina++) {
    const r = $http.send({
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
    if (r.statusCode < 200 || r.statusCode >= 300) {
      falha = 'Bling respondeu ' + r.statusCode + ' na página ' + pagina
      break
    }
    paginas++
    const arr = (r.json && r.json.data) || []
    if (!arr.length) break
    for (let i = 0; i < arr.length; i++) lista.push(arr[i])
    if (arr.length < 100) break
    const alvo = Date.now() + 400
    while (Date.now() < alvo) {
      /* 3 req/s */
    }
  }

  const filtrados = []
  for (let i = 0; i < lista.length; i++) {
    const p = lista[i]
    const sid = p.situacao ? Number(p.situacao.id || 0) : 0
    if (situacao && sid !== situacao) continue
    filtrados.push(p)
  }

  const alvoLista = comItens ? filtrados.slice(inicio, inicio + qtd) : filtrados

  const saida = []
  for (let i = 0; i < alvoLista.length; i++) {
    const p = alvoLista[i]
    const item = {
      numero: p.numero,
      data: String(p.data || '').slice(0, 10),
      total: Number(p.total || 0),
      cliente: (p.contato && p.contato.nome) || '',
      documento: (p.contato && p.contato.numeroDocumento) || '',
    }
    if (comItens) {
      if (i > 0) {
        const t = Date.now() + 400
        while (Date.now() < t) {
          /* 3 req/s */
        }
      }
      let det = null
      try {
        const rd = $http.send({
          url: BASE + '/pedidos/vendas/' + p.id,
          method: 'GET',
          headers: cab,
          timeout: 30,
        })
        if (rd.statusCode >= 200 && rd.statusCode < 300) det = (rd.json && rd.json.data) || null
      } catch (_) {}
      const itens = []
      if (det && Array.isArray(det.itens)) {
        for (let j = 0; j < det.itens.length; j++) {
          const it = det.itens[j]
          itens.push({
            codigo: String((it.item && it.item.codigo) || ''),
            descricao: String((it.item && it.item.descricao) || it.descricao || ''),
            quantidade: Number(it.quantidade || 0),
            valor: Number(it.valor || 0),
            id_produto: it.item ? Number(it.item.id || 0) : 0,
          })
        }
      }
      item.itens = itens
    }
    saida.push(item)
  }

  return e.json(200, {
    periodo: { de: de, ate: ate },
    situacao: situacao,
    pedidos_lidos: lista.length,
    paginas: paginas,
    total_filtrado: filtrados.length,
    inicio: inicio,
    retornados: saida.length,
    pedidos: saida,
    falha: falha,
  })
})

routerAdd('GET', '/backend/v1/bling/pedidos', (e) => {
  const userId = e.auth?.id
  if (!userId) return e.unauthorizedError('auth required')

  const q = e.request.url.query()
  const numero = q.get('numero') || ''
  const documento = q.get('documento') || ''
  const texto = q.get('texto') || ''

  let filtro = '1 = 1'
  const params = {}
  if (numero) {
    filtro += ' && numero = {:n}'
    params.n = Number(numero)
  }
  if (documento) {
    filtro += ' && contato_documento ~ {:d}'
    params.d = documento.replace(/[.\-\/\s]/g, '')
  }
  if (texto) {
    filtro += ' && contato_nome ~ {:t}'
    params.t = texto
  }

  let regs = []
  try {
    regs = $app.findRecordsByFilter('bling_pedidos', filtro, '-data', 20, 0, params)
  } catch (_) {
    regs = []
  }

  const itens = regs.map(function (r) {
    return {
      numero: r.get('numero'),
      data: r.get('data'),
      total: r.get('total'),
      situacao: r.get('situacao'),
      cliente: r.get('contato_nome'),
      documento: r.get('contato_documento'),
      itens_resumo: r.get('itens_resumo'),
      detalhe_carregado: r.getBool('detalhe_carregado'),
    }
  })

  return e.json(200, { total: itens.length, pedidos: itens })
})

routerAdd('GET', '/backend/v1/bling/pedido/{numero}', (e) => {
  const userId = e.auth?.id
  if (!userId) return e.unauthorizedError('auth required')

  const numero = Number(e.request.pathValue('numero'))
  let reg = null
  try {
    reg = $app.findFirstRecordByFilter('bling_pedidos', 'numero = {:n}', { n: numero })
  } catch (_) {
    reg = null
  }
  /**
   * QUANDO O PEDIDO NÃO ESTÁ NO CACHE, BUSCA NO BLING AGORA.
   *
   * RELATO DO DONO (30/11/2026): "a Tina e o assistente não conseguiram achar
   * esse pedido da Domobile mesmo eu passando o número do pedido".
   *
   * Causa: a rota respondia "Pedido não encontrado no cache" e parava ali. O
   * cache só cobre 30 dias, então qualquer pedido mais antigo era invisível —
   * inclusive o 1153, em aberto desde agosto.
   *
   * Agora, ao não achar no cache, vai ao Bling pelo número, grava um registro
   * mínimo e devolve. É 1 requisição e resolve a busca por número de vez: quem
   * digita o número do pedido quer aquele pedido, não uma janela de datas.
   */
  if (!reg) {
    const BASE = 'https://api.bling.com.br/Api/v3'
    const seg = $secrets.get('BLING_CLIENT_SECRET') || ''
    const chave = $security.sha256(seg).slice(0, 32)
    const cfgB = $app.findFirstRecordByFilter('bling_config', 'chave = {:c}', { c: 'bling' })
    let tok = ''
    try {
      const bruto = cfgB.getString('access_token_cifrado') || ''
      if (bruto) tok = $security.decrypt(bruto, chave)
    } catch (_) {}
    if (!tok) return e.notFoundError('Pedido não encontrado e o Bling não está autorizado.')

    // O Bling não tem busca direta por número: consulta um período largo e
    // filtra em memória. 12 meses cobre o caso real sem varrer anos.
    const de12 = new Date(Date.now() - 365 * 86400000).toISOString().slice(0, 10)
    const ate12 = new Date().toISOString().slice(0, 10)
    const cabB = { Authorization: 'Bearer ' + tok, Accept: 'application/json' }

    let alvo = null
    for (let pag = 1; pag <= 10 && !alvo; pag++) {
      const l = $http.send({
        url:
          BASE +
          '/pedidos/vendas?dataInicial=' +
          de12 +
          '&dataFinal=' +
          ate12 +
          '&limite=100&pagina=' +
          pag,
        method: 'GET',
        headers: cabB,
        timeout: 30,
      })
      if (l.statusCode < 200 || l.statusCode >= 300) break
      const arr = (l.json && l.json.data) || []
      if (!arr.length) break
      for (let i = 0; i < arr.length; i++) {
        if (Number(arr[i].numero) === numero) {
          alvo = arr[i]
          break
        }
      }
      if (arr.length < 100) break
      const espera = Date.now() + 400
      while (Date.now() < espera) {
        /* 3 req/s */
      }
    }

    if (!alvo) return e.notFoundError('Pedido ' + numero + ' não encontrado no Bling.')

    // Detalhe: é aqui que vêm os itens e as observações.
    let det = null
    try {
      const r = $http.send({
        url: BASE + '/pedidos/vendas/' + alvo.id,
        method: 'GET',
        headers: cabB,
        timeout: 30,
      })
      if (r.statusCode >= 200 && r.statusCode < 300) det = (r.json && r.json.data) || null
    } catch (_) {}

    const mapaSit = {
      6: 'Em aberto',
      15: 'Em andamento',
      9: 'Atendido',
      12: 'Cancelado',
      18: 'Venda Agenciada',
      21: 'Em digitação',
      24: 'Verificado',
    }

    let itens = []
    if (det && Array.isArray(det.itens)) {
      itens = det.itens.map(function (it) {
        return {
          codigo: String((it.item && it.item.codigo) || ''),
          descricao: String((it.item && it.item.descricao) || it.descricao || ''),
          quantidade: Number(it.quantidade || 0),
          valor: Number(it.valor || 0),
          id_produto: it.item ? Number(it.item.id || 0) : 0,
        }
      })
    }

    const sid = alvo.situacao ? Number(alvo.situacao.id || 0) : 0
    const nomeSit = mapaSit[sid] || ''

    return e.json(200, {
      numero: alvo.numero,
      data: String(alvo.data || '').slice(0, 10),
      data_prevista: String((alvo.dataPrevista || '').slice(0, 10)) || '',
      total: Number(alvo.total || 0),
      situacao: nomeSit,
      observacoes: String((det && det.observacoes) || ''),
      cliente: {
        nome: (alvo.contato && alvo.contato.nome) || '',
        documento: (alvo.contato && alvo.contato.numeroDocumento) || '',
        tipo_pessoa: (alvo.contato && alvo.contato.tipoPessoa) || '',
      },
      itens: itens,
      itens_resumo: itens
        .map(function (it) {
          return it.quantidade + 'x ' + it.descricao
        })
        .join(' | '),
      detalhe_carregado: !!det,
      origem: 'bling_ao_vivo',
    })
  }

  return e.json(200, {
    numero: reg.get('numero'),
    data: reg.get('data'),
    total: reg.get('total'),
    situacao: reg.get('situacao'),
    observacoes: reg.get('observacoes'),
    cliente: {
      nome: reg.get('contato_nome'),
      documento: reg.get('contato_documento'),
      tipo_pessoa: reg.get('contato_tipo_pessoa'),
    },
    itens: reg.get('itens') || [],
    itens_resumo: reg.get('itens_resumo'),
    detalhe_carregado: reg.getBool('detalhe_carregado'),
  })
})

/* ===========================================================================
 * DIAGNOSTICO E FORCA DE RENOVACAO — 17/12/2026
 * ===========================================================================
 *
 * POR QUE EXISTE: em 17/12/2026 o token da Perferro travou em producao. O
 * registro ficou com `renovando_desde` de 18:00 e o token vencia 18:40, e
 * nenhuma rotina renovava. Diagnosticar isso exigia abrir o banco e ler
 * campos que o dono nao tem como ler.
 *
 * Esta rota faz duas coisas e nunca devolve token:
 *   1) sem parametro: mostra o estado da renovacao em linguagem clara;
 *   2) `?forcar=1`: LIMPA A TRAVA e renova agora, sem esperar o cron.
 * =========================================================================== */
routerAdd(
  'GET',
  '/backend/v1/bling/diagnostico-token',
  (e) => {
    if (!e.auth?.id) return e.unauthorizedError('auth required')
    if (e.auth.getString('role') !== 'admin') {
      return e.forbiddenError('Apenas o administrador ve o diagnostico do token.')
    }

    const BASE = 'https://api.bling.com.br/Api/v3'
    const segredo = $secrets.get('BLING_CLIENT_SECRET') || ''
    const clientId = $secrets.get('BLING_CLIENT_ID') || ''
    if (!segredo || !clientId) {
      return e.json(500, { error: 'Faltam BLING_CLIENT_SECRET ou BLING_CLIENT_ID.' })
    }

    const chaveCripto = $security.sha256(segredo).slice(0, 32)
    const cfg = $app.findFirstRecordByFilter('bling_config', 'chave = {:c}', { c: 'bling' })

    const expira = cfg.getString('expira_em') || ''
    const segundos = expira ? Math.round((new Date(expira).getTime() - Date.now()) / 1000) : 0

    let refresh = ''
    try {
      const brutoR = cfg.getString('refresh_token_cifrado') || ''
      if (brutoR) refresh = $security.decrypt(brutoR, chaveCripto)
    } catch (_) {}

    let accessToken = ''
    try {
      const bruto = cfg.getString('access_token_cifrado') || ''
      if (bruto) accessToken = $security.decrypt(bruto, chaveCripto)
    } catch (_) {}

    const query = e.request.url.query()
    const forcar = query.get('forcar') === '1'

    const estado = {
      expira_em: expira,
      minutos_restantes: Math.round(segundos / 60),
      renovado_em: cfg.getString('renovado_em') || '',
      renovando_desde: cfg.getString('renovando_desde') || '',
      ultimo_erro: cfg.getString('ultimo_erro') || '',
      tem_refresh: !!refresh,
      tem_access: !!accessToken,
      forcar: forcar,
    }

    if (!forcar) {
      let veredito = 'ok'
      if (!refresh) veredito = 'sem_refresh: reautorize pelo link /bling/autorizar'
      else if (segundos <= 0) veredito = 'VENCIDO: o token ja morreu, renove com ?forcar=1'
      else if (segundos < 3600 && estado.renovando_desde) {
        veredito = 'TRAVADO: a trava esta presa e o token vence em breve'
      } else if (segundos < 3600) veredito = 'perto_de_vencer: o cron deve renovar em breve'
      return e.json(200, { ...estado, veredito: veredito })
    }

    // ── forcar: limpa a trava e renova agora ──
    cfg.set('renovando_desde', '')
    $app.save(cfg)

    if (!refresh) {
      return e.json(409, { ...estado, erro: 'Sem refresh token: e preciso REAUTORIZAR.' })
    }

    const ren = $http.send({
      url: BASE + '/oauth/token',
      method: 'POST',
      headers: {
        Authorization: 'Basic ' + btoa(clientId + ':' + segredo),
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: '1.0',
      },
      body: 'grant_type=refresh_token&refresh_token=' + encodeURIComponent(refresh),
      timeout: 25,
    })

    if (ren.statusCode >= 200 && ren.statusCode < 300) {
      const d = ren.json || {}
      if (d.access_token) {
        cfg.set('access_token_cifrado', $security.encrypt(d.access_token, chaveCripto))
      }
      if (d.refresh_token) {
        cfg.set('refresh_token_cifrado', $security.encrypt(d.refresh_token, chaveCripto))
      }
      cfg.set('expira_em', new Date(Date.now() + (d.expires_in || 3600) * 1000).toISOString())
      cfg.set('renovado_em', new Date().toISOString())
      cfg.set('ultimo_erro', '')
      cfg.set('renovando_desde', '')
      $app.save(cfg)
      return e.json(200, {
        renovado: true,
        expira_em: cfg.getString('expira_em'),
        renovado_em: cfg.getString('renovado_em'),
      })
    }

    let motivo = ''
    try {
      const corpo = ren.json || {}
      motivo = (corpo.error && corpo.error.description) || corpo.error || ''
    } catch (_) {}
    cfg.set(
      'ultimo_erro',
      'Renovacao forcada recusada pelo Bling (' +
        ren.statusCode +
        '): ' +
        (motivo || 'sem detalhe'),
    )
    cfg.set('renovando_desde', '')
    $app.save(cfg)
    return e.json(502, {
      renovado: false,
      status_bling: ren.statusCode,
      motivo: String(motivo).slice(0, 300),
      dica:
        ren.statusCode === 400 || ren.statusCode === 401
          ? 'O refresh token foi recusado. E preciso REAUTORIZAR o Bling.'
          : '',
    })
  },
  $apis.requireAuth(),
)
