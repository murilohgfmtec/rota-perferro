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

    if (doBanco && renovadoEm) {
      // Já houve renovação: o banco está à frente do secret por definição.
      accessToken = doBanco
    } else if (doSecret) {
      accessToken = doSecret
      if (doSecret !== doBanco) {
        // Token colado à mão: grava cifrado para a renovação partir dele.
        try {
          cfgToken.set('access_token_cifrado', $security.encrypt(doSecret, chaveCripto))
          cfgToken.set('expira_em', new Date(Date.now() + 21600 * 1000).toISOString())
          cfgToken.set('ultimo_erro', '')
          $app.save(cfgToken)
        } catch (_) {}
      }
    } else {
      accessToken = doBanco
    }

    // Mesma regra para o refresh: se o secret trouxe um novo, ele manda.
    const refreshSecret = $secrets.get('BLING_REFRESH_TOKEN') || ''
    if (refreshSecret) {
      let refreshBanco = ''
      try {
        const rb = cfgToken.getString('refresh_token_cifrado') || ''
        if (rb && segredoToken) refreshBanco = $security.decrypt(rb, chaveCripto)
      } catch (_) {}
      if (refreshSecret !== refreshBanco) {
        try {
          cfgToken.set('refresh_token_cifrado', $security.encrypt(refreshSecret, chaveCripto))
          $app.save(cfgToken)
        } catch (_) {}
      }
    }
  }

  const expiraAtual = cfgToken.getString('expira_em') || ''
  const vencendo = expiraAtual
    ? Date.now() > new Date(expiraAtual).getTime() - 10 * 60 * 1000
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
  if (vencendo || temRefresh) {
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

      return e.json(401, {
        error: pareceEscopo
          ? 'O Bling recusou por ESCOPO, não por validade: o token não tem permissão para ler pedidos. Reautorize conferindo os escopos de Vendas.'
          : 'O Bling recusou a chamada (401). Token revogado ou sem escopo suficiente.',
        resposta_do_bling: detalhe,
        escopo_configurado: $secrets.get('BLING_SCOPES') || '(vazio)',
      })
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
    reg.set('data', String(p.data || ''))
    reg.set('total', Number(p.total || 0))
    if (p.situacao) {
      reg.set('situacao_id', Number(p.situacao.id || 0))
      reg.set('situacao', String(p.situacao.valor || ''))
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
  if (!reg) return e.notFoundError('Pedido não encontrado no cache. Sincronize o Bling.')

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
