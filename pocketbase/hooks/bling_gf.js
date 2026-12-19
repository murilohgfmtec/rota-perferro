/// <reference path="../pb_data/types.d.ts" />

/**
 * BLING DA GF CLIMATIZAÇÃO — SEGUNDA CONTA (dono, 17/12/2026).
 *
 * PEDIDO: "Quero que do mesmo jeito que tem acesso ao Bling da Perferro o rota
 * tenha acesso ao bling da GF e faça as mesmas coisas."
 *
 * ===========================================================================
 * POR QUE ESTE ARQUIVO É SEPARADO, E NÃO UMA ALTERAÇÃO EM `bling.js`
 *
 * O `bling.js` tem 130 KB e é o arquivo que sustenta a conta da PERFERRO, que
 * hoje renova o token sozinho a cada 20 min sem falhar há dias. Mexer nele para
 * acrescentar uma segunda conta significaria reescrever ou repatchar um arquivo
 * grande — e neste projeto eu já destruí esse mesmo tipo de arquivo três vezes
 * com `skip_file_write`, perdendo rotas publicadas.
 *
 * Separado, o risco é assimétrico: se algo aqui estiver errado, a Perferro não
 * sente. Se eu tivesse colocado no arquivo dela, um erro derrubaria as duas.
 * ===========================================================================
 *
 * ===========================================================================
 * COMO AS DUAS CONTAS CONVIVEM — UMA CHAVE DIFERENTE EM `bling_config`
 *
 * O banco já tem o lugar: `bling_config` tem índice ÚNICO em `chave`, e hoje
 * existe um registro com `chave = 'bling'` (Perferro). A GF ocupa
 * `chave = 'bling_gf'`. Valores diferentes, índice único satisfeito — ou seja,
 * **nenhuma migration é necessária** para separar as duas.
 *
 * CONSEQUÊNCIA IMPORTANTE E INTENCIONAL: as rotas de PEDIDO, CATÁLOGO,
 * ESTOQUE e CONTATO que já existem em `bling.js` continuam lendo apenas
 * `chave = 'bling'`. Esta entrega conecta e mantém viva a SEGUNDA CONTA
 * (autorização + renovação automática). Apontar pedido/estoque de cada empresa
 * para a conta certa é o passo seguinte, e é feito sabendo de propósito que
 * hoje ele ainda usa a Perferro.
 * ===========================================================================
 *
 * ===========================================================================
 * AS TRÊS ARMADILHAS QUE JÁ CUSTARAM CARO NA PRIMEIRA CONTA (e como trato)
 *
 * 1) O REFRESH ROTACIONA A CADA USO. Dois refresh simultâneos da MESMA conta
 *    invalidam um ao outro e o Bling derruba a conexão. Por isso existe a trava
 *    `renovando_desde`. Aqui a trava é do registro da GF — uma renovação da GF
 *    NÃO bloqueia a da Perferro, porque são registros distintos. Isso só
 *    funciona porque a GF tem linha própria; se as duas dividissem `chave`, uma
 *    esperaria a outra e as duas venceriam.
 *
 * 2) JANELA DE RENOVAÇÃO. A primeira conta morreu porque a janela era de 10 min
 *    com cron de 3 em 3 horas: em quase todo ciclo a condição era falsa e a
 *    rotina saía sem renovar NUNCA. Aqui: janela de 60 min e cron de 20 em 20.
 *
 * 3) CIFRA COM A CHAVE DA PRÓPRIA CONTA. O token da GF é cifrado com
 *    sha256(BLING_GF_CLIENT_SECRET)[0:32], não com o secret da Perferro. Se
 *    usasse a chave da Perferro, decifrar com a chave da GF falharia e o token
 *    pareceria corrompido — erro que só aparece na renovação, horas depois.
 * ===========================================================================
 *
 * ROTAS (todas admin, exceto o callback que o Bling chama):
 *   GET /backend/v1/bling/gf/autorizar  → devolve o link de autorização
 *   GET /backend/v1/bling/gf/callback   → recebe o código e grava os tokens
 *   GET /backend/v1/bling/gf/status     → conferência (nunca mostra o token)
 *
 * CRON:
 *   bling_gf_token_automatico — a cada 20 min, renova e testa vida do token
 *
 * SEGREDOS (só nomes; valores nunca saem daqui):
 *   BLING_GF_CLIENT_ID, BLING_GF_CLIENT_SECRET, BLING_GF_STATE
 *   BLING_REDIRECT_BASE (compartilhado — a base do endereço é a mesma)
 */

/* ===========================================================================
 * 1) AUTORIZAR — monta o link que o dono abre no Bling da GF
 * =========================================================================== */
routerAdd(
  'GET',
  '/backend/v1/bling/gf/autorizar',
  (e) => {
    // Só administrador conecta conta. A GF é a mesma empresa do dono, mas
    // continua sendo credencial de integração: técnico e vendedor não mexem.
    if (!e.auth?.id) return e.unauthorizedError('auth required')
    if (e.auth.getString('role') !== 'admin') {
      return e.forbiddenError('Apenas o administrador conecta o Bling da GF.')
    }

    const clientId = $secrets.get('BLING_GF_CLIENT_ID') || ''
    if (!clientId) {
      return e.json(500, {
        error: 'Configure o secret BLING_GF_CLIENT_ID com o client_id do aplicativo da GF.',
      })
    }

    // `state`: vai na ida e precisa voltar igual na volta. Protege contra alguém
    // forjar uma resposta. Se não existir, devolvo um sugerido em vez de
    // inventar e gravar sozinho — gravar segredo não é decisão minha.
    const state = $secrets.get('BLING_GF_STATE') || ''
    if (!state) {
      return e.json(500, {
        error:
          'Configure o secret BLING_GF_STATE com um valor aleatório de 32+ caracteres e tente de novo.',
        state_sugerido: $security.randomString(32),
      })
    }

    const base = ($secrets.get('BLING_REDIRECT_BASE') || '').replace(/\/$/, '')
    if (!base) {
      return e.json(500, {
        error:
          'Configure o secret BLING_REDIRECT_BASE com o endereço do backend (ex.: https://gestao-de-campo-8fdb1.shrd01.internal.goskip.dev).',
      })
    }

    /**
     * O CAMINHO `/gf/callback` É O QUE DIZ DE QUAL CONTA É.
     *
     * Foi o dono quem escolheu assim (17/12/2026), e é a decisão que mantém a
     * rota da Perferro intocada: em vez de carregar a empresa num parâmetro
     * (que pode se perder), a empresa está no ENDEREÇO. O Bling devolve para o
     * caminho exato que foi cadastrado no aplicativo dele.
     */
    const redirect = base + '/backend/v1/bling/gf/callback'

    /**
     * SEM `scope`, de propósito — mesma decisão da primeira conta.
     * Omitido, o Bling concede todos os escopos cadastrados no aplicativo, e o
     * dono marcou no painel exatamente os que quer. Mandar escopo com nome
     * errado (a primeira conta sofreu isso) pode fazer a tela falhar.
     */
    const url =
      'https://www.bling.com.br/Api/v3/oauth/authorize' +
      '?response_type=code&client_id=' +
      encodeURIComponent(clientId) +
      '&state=' +
      encodeURIComponent(state) +
      '&redirect_uri=' +
      encodeURIComponent(redirect)

    return e.json(200, {
      empresa: 'GF',
      url_autorizacao: url,
      redirect_uri: redirect,
      escopo_solicitado: '(padrao do aplicativo)',
      aviso:
        'Abra o link logado na conta da GF (nao na Perferro). Confira no topo do Bling qual empresa esta ativa antes de confirmar.',
    })
  },
  $apis.requireAuth(),
)

/* ===========================================================================
 * 2) CALLBACK — troca o código pelos tokens e grava cifrado
 * =========================================================================== */
routerAdd('GET', '/backend/v1/bling/gf/callback', (e) => {
  const BASE = 'https://api.bling.com.br/Api/v3'
  const query = e.request.url.query()
  const code = query.get('code') || ''
  const state = query.get('state') || ''

  if (!code) {
    return e.json(400, {
      error: 'O Bling nao devolveu o codigo de autorizacao.',
      detalhe: 'Se voce negou o acesso na tela do Bling, autorize de novo.',
    })
  }

  // O state tem de bater EXATAMENTE. Sem isso, qualquer um poderia chamar este
  // endereco com um código de outro lugar e conectar uma conta alheia.
  const stateEsperado = $secrets.get('BLING_GF_STATE') || ''
  if (!stateEsperado || state !== stateEsperado) {
    return e.json(400, { error: 'Estado invalido: a autorizacao pode ter sido forjada.' })
  }

  const clientId = $secrets.get('BLING_GF_CLIENT_ID') || ''
  const clientSecret = $secrets.get('BLING_GF_CLIENT_SECRET') || ''
  if (!clientId || !clientSecret) {
    return e.json(500, {
      error: 'Faltam BLING_GF_CLIENT_ID e/ou BLING_GF_CLIENT_SECRET.',
    })
  }

  const base = ($secrets.get('BLING_REDIRECT_BASE') || '').replace(/\/$/, '')
  const redirect = base + '/backend/v1/bling/gf/callback'

  try {
    // Basic auth: base64 de "client_id:client_secret", formato que o Bling exige.
    const autorizacao = 'Basic ' + btoa(clientId + ':' + clientSecret)

    const resposta = $http.send({
      url: BASE + '/oauth/token',
      method: 'POST',
      headers: {
        Authorization: autorizacao,
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: '1.0',
      },
      body:
        'grant_type=authorization_code&code=' +
        encodeURIComponent(code) +
        '&redirect_uri=' +
        encodeURIComponent(redirect),
      timeout: 20,
    })

    if (resposta.statusCode < 200 || resposta.statusCode >= 300) {
      /**
       * O caso mais provável de cair aqui: o dono autorizou com a conta da
       * PERFERRO logada no navegador, e o código veio emitido para ela. O
       * Bling recusa porque o aplicativo da GF é outro. Dizer isso na mensagem
       * evita a leitura "a integração está quebrada".
       */
      return e.json(400, {
        error:
          'O Bling recusou a troca do codigo (' +
          resposta.statusCode +
          '). Causa mais comum: a autorizacao foi feita com a conta da Perferro logada. ' +
          'Abra o link logado na conta da GF e confirme.',
        detalhe: resposta.raw,
      })
    }

    const dados = resposta.json || {}
    const expiraEm = new Date(Date.now() + (dados.expires_in || 3600) * 1000).toISOString()

    // Registro da GF: `chave = 'bling_gf'`. O da Perferro (`chave = 'bling'`)
    // não é lido nem escrito por este arquivo.
    let cfg = null
    try {
      cfg = $app.findFirstRecordByFilter('bling_config', 'chave = {:c}', { c: 'bling_gf' })
    } catch (_) {
      cfg = null
    }
    if (!cfg) {
      cfg = new Record($app.findCollectionByNameOrId('bling_config'))
      cfg.set('chave', 'bling_gf')
    }

    // Cifra com a chave DA PRÓPRIA CONTA (ver armadilha 3 no topo).
    const chaveCifra = $security.sha256(clientSecret).slice(0, 32)
    try {
      if (dados.access_token) {
        cfg.set('access_token_cifrado', $security.encrypt(dados.access_token, chaveCifra))
      }
      if (dados.refresh_token) {
        cfg.set('refresh_token_cifrado', $security.encrypt(dados.refresh_token, chaveCifra))
      }
    } catch (erroCifra) {
      // Falhar a cifra é grave: sem token gravado a conexão não persiste.
      $app.logger().error('callback bling GF: falha ao cifrar tokens', 'erro', String(erroCifra))
      return e.json(500, {
        error: 'Autorizou no Bling, mas nao consegui guardar o token com seguranca.',
      })
    }

    cfg.set('autorizado', true)
    cfg.set('expira_em', expiraEm)
    cfg.set('autorizado_em', new Date().toISOString())
    cfg.set('ultimo_erro', '')
    /**
     * `renovado_em` nasce VAZIO.
     *
     * Ele significa "a renovação automática já rodou nesta autorização". Se eu
     * herdar o valor antigo, a tela mostra uma renovação que não aconteceu com
     * o token atual. Vazio = autorização recém-feita, ainda não renovada.
     */
    cfg.set('renovado_em', '')
    cfg.set('renovando_desde', '')
    $app.save(cfg)

    $app
      .logger()
      .info('bling GF: autorizado', 'expira_em', expiraEm, 'tem_refresh', !!dados.refresh_token)

    // Resposta legível: o dono cai nesta página depois de autorizar no Bling.
    return e.html(
      200,
      '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">' +
        '<meta name="viewport" content="width=device-width,initial-scale=1">' +
        '<title>Bling da GF conectado</title></head>' +
        '<body style="font-family:system-ui,-apple-system,sans-serif;background:#0d131f;color:#e2e8f0;' +
        'display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0">' +
        '<div style="max-width:420px;padding:32px;text-align:center">' +
        '<div style="font-size:48px;line-height:1">&#9989;</div>' +
        '<h1 style="font-size:20px;margin:16px 0 8px">Bling da GF conectado</h1>' +
        '<p style="font-size:14px;color:#94a3b8;margin:0 0 8px">' +
        'Os tokens foram guardados com seguranca e a renovacao automatica ja esta ativa ' +
        '(a cada 20 minutos).</p>' +
        '<p style="font-size:12px;color:#64748b;margin:0">' +
        'Pode fechar esta aba e voltar ao Rota.</p>' +
        '</div></body></html>',
    )
  } catch (err) {
    $app.logger().error('callback bling GF falhou', 'erro', String(err))
    return e.json(500, { error: 'Falha ao concluir a autorizacao da GF.' })
  }
})

/* ===========================================================================
 * 3) STATUS — conferência sem expor token
 * =========================================================================== */
routerAdd(
  'GET',
  '/backend/v1/bling/gf/status',
  (e) => {
    if (!e.auth?.id) return e.unauthorizedError('auth required')
    if (e.auth.getString('role') !== 'admin') {
      return e.forbiddenError('Apenas o administrador ve o estado do Bling da GF.')
    }

    let cfg = null
    try {
      cfg = $app.findFirstRecordByFilter('bling_config', 'chave = {:c}', { c: 'bling_gf' })
    } catch (_) {
      cfg = null
    }

    if (!cfg) {
      return e.json(200, {
        conectado: false,
        motivo: 'A conta da GF ainda nao foi autorizada. Abra /bling/gf/autorizar.',
      })
    }

    const expira = cfg.getString('expira_em') || ''
    const segundos = expira ? Math.round((new Date(expira).getTime() - Date.now()) / 1000) : 0

    return e.json(200, {
      conectado: cfg.getBool('autorizado'),
      expira_em: expira,
      minutos_restantes: Math.round(segundos / 60),
      vencido: segundos <= 0,
      renovado_em: cfg.getString('renovado_em') || '',
      autorizado_em: cfg.getString('autorizado_em') || '',
      ultimo_erro: cfg.getString('ultimo_erro') || '',
      tem_refresh: !!cfg.getString('refresh_token_cifrado'),
      // A janela é 60 min: abaixo disso o cron já deve ter renovado.
      janela_renovacao_min: 60,
      // Deixa explícito que a separação por empresa ainda é da fase seguinte.
      aviso:
        'Esta entrega conecta e mantem o token da GF. Pedido, estoque e catalogo ' +
        'ainda saem pela conta da Perferro ate a fase seguinte.',
    })
  },
  $apis.requireAuth(),
)

/* ===========================================================================
 * 4) EMPRESA DONA DO TOKEN DA GF — criada em 17/12/2026
 * ===========================================================================
 *
 * O dono perguntou se o Bling conectado e o da GF ou o da Perferro. O
 * `/bling/gf/status` so diz que ha token; nao diz de quem. GET
 * /empresas/me/dados-basicos responde nome, CNPJ e e-mail da empresa dona do
 * token. Serve tambem de prova de que os DOIS tokens sao de contas diferentes.
 * =========================================================================== */
routerAdd(
  'GET',
  '/backend/v1/bling/gf/empresa',
  (e) => {
    if (!e.auth?.id) return e.unauthorizedError('auth required')

    const clientSecret = $secrets.get('BLING_GF_CLIENT_SECRET') || ''
    if (!clientSecret) return e.json(500, { error: 'Falta o secret BLING_GF_CLIENT_SECRET.' })

    let cfg = null
    try {
      cfg = $app.findFirstRecordByFilter('bling_config', 'chave = {:c}', { c: 'bling_gf' })
    } catch (_) {
      cfg = null
    }
    if (!cfg)
      return e.json(409, { conectado: false, erro: 'A conta da GF ainda nao foi autorizada.' })

    const chaveCifra = $security.sha256(clientSecret).slice(0, 32)
    let token = ''
    try {
      const bruto = cfg.getString('access_token_cifrado') || ''
      if (bruto) token = $security.decrypt(bruto, chaveCifra)
    } catch (_) {}
    if (!token) return e.json(409, { conectado: false, erro: 'O token da GF nao pode ser lido.' })

    const r = $http.send({
      url: 'https://api.bling.com.br/Api/v3/empresas/me/dados-basicos',
      method: 'GET',
      headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' },
      timeout: 30,
    })

    let corpo = null
    try {
      corpo = r.json || null
    } catch (_) {}

    return e.json(200, {
      status_bling: r.statusCode,
      empresa: (corpo && corpo.data) || null,
      erro: r.statusCode >= 200 && r.statusCode < 300 ? '' : String(r.body || '').slice(0, 300),
    })
  },
  $apis.requireAuth(),
)

/* ===========================================================================
 * 5) TESTE VIVO DO TOKEN DA GF — prova que o token FUNCIONA, não só existe
 * ===========================================================================
 *
 * POR QUE ESTA ROTA EXISTE (17/12/2026):
 *
 * O dono autorizou a conta da GF e o `/bling/gf/status` respondeu
 * `conectado: true`. Isso prova que os tokens foram GRAVADOS — não prova que
 * o Bling os ACEITA. A Perferro já passou por exatamente esse engodo em
 * 26/11/2026: token gravado, data de expiração no futuro, e toda chamada
 * voltando 401 porque os ESCOPOS do aplicativo não incluíam o recurso.
 *
 * Uma conta "conectada" que não lê nada é pior que uma conta desconectada,
 * porque ninguém mais olha para ela.
 *
 * Esta rota faz UMA chamada barata de verdade (`GET /contatos?limite=1`) com o
 * token da GF e devolve o que o Bling respondeu. Nunca devolve o token.
 * =========================================================================== */
routerAdd(
  'GET',
  '/backend/v1/bling/gf/teste',
  (e) => {
    if (!e.auth?.id) return e.unauthorizedError('auth required')
    if (e.auth.getString('role') !== 'admin') {
      return e.forbiddenError('Apenas o administrador testa o Bling da GF.')
    }

    const clientSecret = $secrets.get('BLING_GF_CLIENT_SECRET') || ''
    if (!clientSecret) {
      return e.json(500, { error: 'Falta o secret BLING_GF_CLIENT_SECRET.' })
    }

    let cfg = null
    try {
      cfg = $app.findFirstRecordByFilter('bling_config', 'chave = {:c}', { c: 'bling_gf' })
    } catch (_) {
      cfg = null
    }
    if (!cfg) {
      return e.json(409, { conectado: false, erro: 'A conta da GF ainda nao foi autorizada.' })
    }

    const chaveCifra = $security.sha256(clientSecret).slice(0, 32)
    let token = ''
    try {
      const bruto = cfg.getString('access_token_cifrado') || ''
      if (bruto) token = $security.decrypt(bruto, chaveCifra)
    } catch (_) {}
    if (!token) {
      return e.json(409, {
        conectado: false,
        erro: 'O token da GF nao pode ser lido. Reautorize a conta.',
      })
    }

    // Chamada real e barata: nao mexe em nada, so prova a credencial.
    const r = $http.send({
      url: 'https://api.bling.com.br/Api/v3/contatos?limite=1',
      method: 'GET',
      headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' },
      timeout: 30,
    })

    let corpo = ''
    try {
      corpo = typeof r.body === 'string' ? r.body : JSON.stringify(r.body || {})
    } catch (_) {}
    corpo = String(corpo).slice(0, 600)

    const ok = r.statusCode >= 200 && r.statusCode < 300

    // Deixa o motivo legivel: escopo, validade ou conta travada sao problemas
    // diferentes e pedem acoes diferentes do dono.
    let motivo = ''
    if (!ok) {
      const baixo = corpo.toLowerCase()
      if (r.statusCode === 401 && (baixo.indexOf('scope') >= 0 || baixo.indexOf('escopo') >= 0)) {
        motivo = 'O Bling recusou por ESCOPO: o token nao tem permissao de contatos.'
      } else if (r.statusCode === 401) {
        motivo = 'O Bling recusou o token (401): vencido ou revogado. Reautorize a conta.'
      } else {
        motivo = 'O Bling respondeu ' + r.statusCode + '.'
      }
    }

    return e.json(ok ? 200 : 502, {
      conectado: true,
      token_aceito: ok,
      status_bling: r.statusCode,
      tempo_resposta_ms: r.timeout || '',
      motivo: motivo,
      resposta_do_bling: ok ? '' : corpo,
      expira_em: cfg.getString('expira_em') || '',
      renovado_em: cfg.getString('renovado_em') || '',
      ultimo_erro: cfg.getString('ultimo_erro') || '',
    })
  },
  $apis.requireAuth(),
)

/* ===========================================================================
 * 5) CRON — renovação automática do token da GF
 * ===========================================================================
 *
 * MESMA ENGENHARIA DA PERFERRO (que hoje funciona), com uma diferença que
 * importa: aqui tudo aponta para `chave = 'bling_gf'` e para os secrets da GF.
 * Nenhum comando deste bloco toca no registro da Perferro.
 * =========================================================================== */
cronAdd('bling_gf_token_automatico', '*/20 * * * *', () => {
  try {
    const BASE = 'https://api.bling.com.br/Api/v3'
    const clientId = $secrets.get('BLING_GF_CLIENT_ID') || ''
    const clientSecret = $secrets.get('BLING_GF_CLIENT_SECRET') || ''
    // Sem credencial não há o que renovar. Não é erro: a conta pode ainda não
    // ter sido conectada.
    if (!clientId || !clientSecret) return

    let cfg = null
    try {
      cfg = $app.findFirstRecordByFilter('bling_config', 'chave = {:c}', { c: 'bling_gf' })
    } catch (_) {
      cfg = null
    }
    // Nunca autorizado: nada a fazer. O cron não cria registro vazio, senão a
    // tela passaria a mostrar uma conta "existente" que ninguém conectou.
    if (!cfg) return

    const chaveCifra = $security.sha256(clientSecret).slice(0, 32)

    let accessToken = ''
    try {
      const bruto = cfg.getString('access_token_cifrado') || ''
      if (bruto) accessToken = $security.decrypt(bruto, chaveCifra)
    } catch (_) {}

    let refresh = ''
    try {
      const brutoR = cfg.getString('refresh_token_cifrado') || ''
      if (brutoR) refresh = $security.decrypt(brutoR, chaveCifra)
    } catch (_) {}

    // Sem refresh não há renovação possível: só reautorizar pelo link resolve.
    if (!refresh) return

    /**
     * JANELA DE 60 MINUTOS.
     *
     * O access token do Bling vive ~6 h. Com janela de 60 min e cron de 20 em
     * 20, todo token é renovado quando ainda tem entre 40 e 60 min de vida —
     * margem folgada para o cron atrasar sem o token morrer.
     */
    const JANELA_MS = 60 * 60 * 1000
    const expiraAtual = cfg.getString('expira_em') || ''
    const vencendo = expiraAtual ? Date.now() > new Date(expiraAtual).getTime() - JANELA_MS : false

    if (!vencendo) return

    /**
     * TRAVA CONTRA RENOVAÇÃO SIMULTÂNEA.
     *
     * Quem gravar `renovando_desde` primeiro leva a vez. Marca com menos de
     * 2 minutos = alguém já está renovando, esta rodada desiste (o token novo
     * aparece no banco em instantes). Marca velha é ignorada, para um processo
     * que morreu no meio não travar a conta para sempre.
     */
    try {
      const travado = cfg.getString('renovando_desde') || ''
      if (travado) {
        const desde = new Date(travado).getTime()
        if (!isNaN(desde) && Date.now() - desde < 2 * 60 * 1000) return
      }
      cfg.set('renovando_desde', new Date().toISOString())
      $app.save(cfg)
    } catch (_) {
      // Sem conseguir travar, é melhor tentar renovar do que deixar vencer.
    }

    const ren = $http.send({
      url: BASE + '/oauth/token',
      method: 'POST',
      headers: {
        Authorization: 'Basic ' + btoa(clientId + ':' + clientSecret),
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: '1.0',
      },
      body: 'grant_type=refresh_token&refresh_token=' + encodeURIComponent(refresh),
      timeout: 25,
    })

    if (ren.statusCode >= 200 && ren.statusCode < 300) {
      const d = ren.json || {}
      if (d.access_token) {
        cfg.set('access_token_cifrado', $security.encrypt(d.access_token, chaveCifra))
      }
      // O Bling ROTACIONA o refresh: guardar o novo é obrigatório, senão a
      // próxima renovação falha e a conta cai.
      if (d.refresh_token) {
        cfg.set('refresh_token_cifrado', $security.encrypt(d.refresh_token, chaveCifra))
      }
      cfg.set('expira_em', new Date(Date.now() + (d.expires_in || 3600) * 1000).toISOString())
      cfg.set('renovado_em', new Date().toISOString())
      cfg.set('ultimo_erro', '')
      cfg.set('renovando_desde', '')
      $app.save(cfg)

      $app.logger().info('bling GF: token renovado', 'expira_em', cfg.getString('expira_em'))
      return
    }

    // Falhou: registra o motivo em português e LIBERA a trava — sem isso uma
    // falha deixaria a conta presa em "renovando" e ninguém tentaria de novo.
    let motivo = ''
    try {
      const corpo = ren.json || {}
      motivo = (corpo.error && corpo.error.description) || corpo.error || ''
    } catch (_) {}
    cfg.set(
      'ultimo_erro',
      'Renovacao automatica recusada pelo Bling (' +
        ren.statusCode +
        '): ' +
        (motivo || 'sem detalhe') +
        '. E preciso REAUTORIZAR o Bling da GF.',
    )
    cfg.set('renovando_desde', '')
    $app.save(cfg)
    $app.logger().error('bling GF: renovacao falhou', 'status', ren.statusCode, 'motivo', motivo)
  } catch (err) {
    // Cron nunca pode derrubar o servidor: erro fica no log e a próxima
    // rodada (20 min depois) tenta de novo.
    $app.logger().error('bling GF: cron de token falhou', 'erro', String(err))
  }
})

/* ===========================================================================
 * 5b) SITUACOES DA GF — os nomes das situacoes desta conta (17/12/2026)
 * ===========================================================================
 *
 * POR QUE EXISTE: os ids de situacao sao POR CONTA. A GF tem ids proprios que
 * nao estao no mapa fixo do `bling.js` (74791, 468742, 884037) e sem o nome eu
 * teria que adivinhar qual deles e "Acerto" — exatamente o erro que o dono
 * alertou ao falar das situacoes parecidas. Esta rota pergunta ao Bling, com o
 * token da GF, o nome de cada id. So leitura.
 * =========================================================================== */
routerAdd(
  'GET',
  '/backend/v1/bling/gf/situacoes',
  (e) => {
    if (!e.auth?.id) return e.unauthorizedError('auth required')

    const chave = $security.sha256($secrets.get('BLING_GF_CLIENT_SECRET') || '').slice(0, 32)
    let tok = ''
    try {
      const cfg = $app.findFirstRecordByFilter('bling_config', 'chave = {:c}', { c: 'bling_gf' })
      const bruto = cfg.getString('access_token_cifrado') || ''
      if (bruto) tok = $security.decrypt(bruto, chave)
    } catch (_) {}
    if (!tok) return e.json(400, { error: 'Bling da GF nao autorizado.' })

    const cab = { Authorization: 'Bearer ' + tok, Accept: 'application/json' }

    // Passo 1: qual e o modulo de Pedidos de Venda nesta conta.
    let idModulo = 0
    try {
      const rm = $http.send({
        url: 'https://api.bling.com.br/Api/v3/situacoes/modulos',
        method: 'GET',
        headers: cab,
        timeout: 20,
      })
      if (rm.statusCode >= 200 && rm.statusCode < 300) {
        const mods = (rm.json && rm.json.data) || []
        for (let i = 0; i < mods.length; i++) {
          const desc = String((mods[i] && (mods[i].descricao || mods[i].nome)) || '').toLowerCase()
          if (desc.indexOf('pedidos de venda') >= 0) {
            idModulo = Number(mods[i].id || 0)
            break
          }
          if (!idModulo && desc.indexOf('vendas') >= 0) idModulo = Number(mods[i].id || 0)
        }
      }
    } catch (_) {}

    // Passo 2: as situacoes do modulo. Sem id descoberto, cai no 98310.
    const tentar = idModulo ? idModulo : 98310
    let lista = []
    let statusBling = 0
    try {
      const r = $http.send({
        url: 'https://api.bling.com.br/Api/v3/situacoes/modulos/' + tentar,
        method: 'GET',
        headers: cab,
        timeout: 20,
      })
      statusBling = r.statusCode
      if (r.statusCode >= 200 && r.statusCode < 300) {
        const corpo = r.json || {}
        lista = corpo.data || corpo || []
      }
    } catch (_) {}

    const saida = []
    for (let i = 0; i < lista.length; i++) {
      const s = lista[i]
      if (!s) continue
      saida.push({ id: Number(s.id || 0), nome: String(s.nome || s.descricao || s.valor || '') })
    }

    return e.json(200, { conta: 'GF', modulo: tentar, status_bling: statusBling, situacoes: saida })
  },
  $apis.requireAuth(),
)

/* ===========================================================================
 * 6) PEDIDOS DA GF — leitura por situacao, espelho da rota da Perferro
 * ===========================================================================
 *
 * POR QUE EXISTE (17/12/2026): o dono pediu que o Rota conseguisse fazer na GF
 * "as mesmas coisas" que faz na Perferro. Até aqui a GF tinha só o token vivo:
 * nenhuma rota lia pedido dela. Esta é a primeira, e responde a pergunta mais
 * frequente — quais pedidos estao em cada situacao.
 *
 * So LEITURA. Nao grava, nao altera pedido, nao sincroniza cache.
 *   GET /backend/v1/bling/gf/contagem?dias=N    -> contagem por situacao
 *   GET /backend/v1/bling/gf/pedidos-situacao?de=&ate=&situacao=&com_itens=1&inicio=&qtd=
 * =========================================================================== */
routerAdd(
  'GET',
  '/backend/v1/bling/gf/pedidos-situacao',
  (e) => {
    const userId = e.auth?.id
    if (!userId) return e.unauthorizedError('auth required')

    const BASE = 'https://api.bling.com.br/Api/v3'
    const chave = $security.sha256($secrets.get('BLING_GF_CLIENT_SECRET') || '').slice(0, 32)

    let tok = ''
    try {
      const cfg = $app.findFirstRecordByFilter('bling_config', 'chave = {:c}', { c: 'bling_gf' })
      const bruto = cfg.getString('access_token_cifrado') || ''
      if (bruto) tok = $security.decrypt(bruto, chave)
    } catch (_) {}
    if (!tok) return e.json(400, { error: 'Bling da GF nao autorizado.' })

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
      if (r.statusCode === 429) {
        falha =
          'O Bling limitou as chamadas (429) na pagina ' +
          pagina +
          '. Tente de novo em alguns segundos; nada foi gravado.'
        break
      }
      if (r.statusCode < 200 || r.statusCode >= 300) {
        falha = 'Bling respondeu ' + r.statusCode + ' na pagina ' + pagina
        break
      }
      paginas++
      const arr = (r.json && r.json.data) || []
      if (!arr.length) break
      for (let i = 0; i < arr.length; i++) lista.push(arr[i])
      if (arr.length < 100) break
      /**
       * R-22 (19/12/2026): aqui havia `while (Date.now() < alvo) {}` para
       * respeitar os 3 req/s do Bling. O JSVM roda os hooks numa thread unica:
       * essa espera BLOQUEIA o servidor inteiro e, com varias paginas, trava
       * login e OS de todo mundo. Nao existe espera segura no hook — o ritmo
       * tem que vir do cliente. Um 429 e tratado acima, sem esperar.
       */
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
        situacao_id: p.situacao ? Number(p.situacao.id || 0) : 0,
      }
      if (comItens) {
        /**
         * R-22 (19/12/2026): a espera ativa de 400 ms entre um pedido e outro
         * foi removida — bloqueava a thread unica do JSVM. Se o Bling limitar
         * (429), o item sai com o aviso `limite_bling` em vez de travar o app.
         */
        let det = null
        let limiteBling = false
        try {
          const rd = $http.send({
            url: BASE + '/pedidos/vendas/' + p.id,
            method: 'GET',
            headers: cab,
            timeout: 30,
          })
          if (rd.statusCode === 429) limiteBling = true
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
            })
          }
        }
        item.itens = itens
        if (limiteBling) item.limite_bling = true
      }
      saida.push(item)
    }

    return e.json(200, {
      conta: 'GF',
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
  },
  $apis.requireAuth(),
)

/**
 * PEDIDO CRU DO BLING DA GF — `GET /backend/v1/bling/gf/pedido-raw?numero=281`
 * (18/12/2026)
 *
 * POR QUE EXISTE: para ligar a escrita da GF é preciso saber os NOMES EXATOS dos
 * campos que o Bling da GF usa para "Loja" e "Unidade de negócio". Chutar o nome
 * do campo faz o Bling aceitar o pedido e ignorar o dado — o pedido nasce na
 * empresa errada e ninguém percebe. Esta rota devolve o JSON como o Bling
 * entrega, para eu LER em vez de supor.
 *
 * Só LEITURA. Não grava, não altera.
 */
routerAdd(
  'GET',
  '/backend/v1/bling/gf/pedido-raw',
  (e) => {
    if (!e.auth?.id) return e.unauthorizedError('auth required')
    const BASE = 'https://api.bling.com.br/Api/v3'
    const chave = $security.sha256($secrets.get('BLING_GF_CLIENT_SECRET') || '').slice(0, 32)
    let tok = ''
    try {
      const cfg = $app.findFirstRecordByFilter('bling_config', 'chave = {:c}', { c: 'bling_gf' })
      const bruto = cfg.getString('access_token_cifrado') || ''
      if (bruto) tok = $security.decrypt(bruto, chave)
    } catch (_) {}
    if (!tok) return e.json(400, { error: 'Bling da GF nao autorizado.' })

    const numero = String(e.request.url.query().get('numero') || '')
    if (!numero) return e.json(400, { error: 'Informe o numero do pedido.' })

    const cab = { Authorization: 'Bearer ' + tok, Accept: 'application/json' }
    const busca = $http.send({
      url: BASE + '/pedidos/vendas?numero=' + encodeURIComponent(numero),
      method: 'GET',
      headers: cab,
      timeout: 30,
    })
    if (busca.statusCode < 200 || busca.statusCode >= 300) {
      return e.json(400, {
        error: 'Bling respondeu ' + busca.statusCode + ' na busca.',
        detalhe: busca.raw,
      })
    }
    const lista = (busca.json && busca.json.data) || []
    if (!lista.length) return e.json(404, { error: 'Pedido ' + numero + ' nao encontrado.' })
    const idBling = lista[0].id
    const det = $http.send({
      url: BASE + '/pedidos/vendas/' + encodeURIComponent(String(idBling)),
      method: 'GET',
      headers: cab,
      timeout: 30,
    })
    if (det.statusCode < 200 || det.statusCode >= 300) {
      return e.json(400, {
        error: 'Bling respondeu ' + det.statusCode + ' no detalhe.',
        detalhe: det.raw,
      })
    }
    const p = (det.json && det.json.data) || {}
    return e.json(200, {
      numero: numero,
      id_bling: idBling,
      pedido: p,
    })
  },
  $apis.requireAuth(),
)

/**
 * LOJAS E UNIDADES DE NEGÓCIO DO BLING DA GF
 * `GET /backend/v1/bling/gf/lojas`
 *
 * O pedido tem o campo `loja: { id, unidadeNegocio: { id } }` — descoberto
 * lendo o pedido 281 cru. Para abrir pedido pela empresa certa preciso do ID
 * numérico da loja ("GF CLIMATIZAÇÃO") e o da unidade de negócio ("Matriz" ou
 * a filial). Nome não serve: o Bling grava id.
 *
 * Só LEITURA.
 */
routerAdd(
  'GET',
  '/backend/v1/bling/gf/lojas',
  (e) => {
    if (!e.auth?.id) return e.unauthorizedError('auth required')
    const BASE = 'https://api.bling.com.br/Api/v3'
    const chave = $security.sha256($secrets.get('BLING_GF_CLIENT_SECRET') || '').slice(0, 32)
    let tok = ''
    try {
      const cfg = $app.findFirstRecordByFilter('bling_config', 'chave = {:c}', { c: 'bling_gf' })
      const bruto = cfg.getString('access_token_cifrado') || ''
      if (bruto) tok = $security.decrypt(bruto, chave)
    } catch (_) {}
    if (!tok) return e.json(400, { error: 'Bling da GF nao autorizado.' })
    const cab = { Authorization: 'Bearer ' + tok, Accept: 'application/json' }

    const tentativas = [
      '/lojas',
      '/lojas?limite=100',
      '/unidades-negocio',
      '/unidades-negocio?limite=100',
    ]
    const saida = {}
    for (let i = 0; i < tentativas.length; i++) {
      const caminho = tentativas[i]
      try {
        const r = $http.send({ url: BASE + caminho, method: 'GET', headers: cab, timeout: 25 })
        saida[caminho] = { status: r.statusCode, corpo: r.json !== undefined ? r.json : r.raw }
      } catch (err) {
        saida[caminho] = { status: 0, erro: String(err) }
      }
    }
    return e.json(200, { conta: 'GF', respostas: saida })
  },
  $apis.requireAuth(),
)

/**
 * ABRE PEDIDO DE VENDA NO BLING DA GF — `POST /backend/v1/bling/gf/pedido`
 * (18/12/2026)
 *
 * PEDIDO DO DONO:
 *   1. "Negociação de serviço precisa gerar pedido em aberto no bling ao virar venda."
 *   2. "Negociação de instalação precisa gerar pedido em aberto no bling e ao virar
 *      venda e criar OS agendada no rota e OP no rota."
 *   3. "Para abrir um pedido no bling da gf... preencher o campo Loja como GF
 *      CLIMATIZAÇÃO, e o campo Unidade de negócio, Matriz se for feito pela GF
 *      matriz, ou GF CLIMATIZAÇÃO LTDA se for uma negociação da GF filial."
 *
 * O QUE FOI MEDIDO (18/12/2026), em vez de suposto:
 *  a) O pedido tem `loja: { id, unidadeNegocio: { id } }`. NÃO existe campo
 *     texto "Loja": o Bling grava ID numérico.
 *  b) A API v3 NÃO expõe `/lojas` nem `/unidades-negocio` — 404 nos dois. Os IDs
 *     só podem ser descobertos pelos pedidos EXISTENTES.
 *  c) Varrendo os 61 pedidos de 2026 da conta GF, só DUAS combinações
 *     aparecem preenchidas:
 *       loja 204479969 · unidade 1403903 → 10 pedidos, TODOS de cliente do Mato
 *           Grosso (Brito Pneus/Guarantã do Norte, Studio Taurus, Rosana/
 *           Marcelândia, Vilson/MT...) ⇒ FILIAL (CNPJ 0002-08)
 *       loja 204479969 · unidade 1403881 → 3 pedidos com o contato "GF
 *           CLIMATIZACAO LTDA" de CNPJ 48.059.076/0001-19 (matriz, Peabiru/PR)
 *           ⇒ MATRIZ (CNPJ 0001-19)
 *     A LOJA é a mesma nas duas (é sempre "GF CLIMATIZAÇÃO"). Quem separa
 *     matriz de filial é a UNIDADE DE NEGÓCIO.
 *  d) 46 dos 61 pedidos estão com loja 0 / unidade 0 — é o defeito a corrigir.
 *
 * TRAVAS: só admin; simulação por padrão; registro em `bling_escritas`; não
 * cria contato. JSVM: nada de função no topo; rota com 3º parâmetro.
 */
routerAdd(
  'POST',
  '/backend/v1/bling/gf/pedido',
  (e) => {
    if (!e.auth?.id) return e.unauthorizedError('auth required')
    if (e.auth.getString('role') !== 'admin') {
      return e.forbiddenError('Apenas o administrador abre pedido no Bling da GF.')
    }

    const BASE = 'https://api.bling.com.br/Api/v3'
    const LOJA_GF = 204479969
    const UNIDADE_MATRIZ = 1403881
    const UNIDADE_FILIAL = 1403903

    const chave = $security.sha256($secrets.get('BLING_GF_CLIENT_SECRET') || '').slice(0, 32)
    let token = ''
    try {
      const cfg = $app.findFirstRecordByFilter('bling_config', 'chave = {:c}', { c: 'bling_gf' })
      const bruto = cfg.getString('access_token_cifrado') || ''
      if (bruto) token = $security.decrypt(bruto, chave)
    } catch (_) {}
    if (!token) {
      return e.json(400, {
        error: 'Bling da GF sem token. Reautorize a conta da GF antes de abrir pedido.',
      })
    }
    const cab = { Authorization: 'Bearer ' + token, Accept: 'application/json' }

    const body = e.requestInfo().body || {}
    const confirmar = !!body.confirmar

    const empresaId = String(body.empresa_id || '')
    const unidadePedida = String(body.unidade || '').toLowerCase()
    let unidade = 0
    let qualUnidade = ''

    if (empresaId) {
      let empresa = null
      try {
        empresa = $app.findRecordById('empresa', empresaId)
      } catch (_) {}
      if (!empresa) return e.json(400, { error: 'Empresa ' + empresaId + ' nao encontrada.' })
      const cnpj = String(empresa.getString('cnpj') || '').replace(/\D/g, '')
      if (cnpj === '48059076000208') {
        unidade = UNIDADE_FILIAL
        qualUnidade = 'GF CLIMATIZACAO LTDA (filial MT)'
      } else if (cnpj === '48059076000119') {
        unidade = UNIDADE_MATRIZ
        qualUnidade = 'GF CLIMATIZACAO LTDA (matriz PR)'
      } else {
        return e.json(400, {
          error:
            'A empresa ' +
            (empresa.getString('apelido') || empresa.getString('razao_social') || empresaId) +
            ' nao e da GF (CNPJ ' +
            cnpj +
            '). Pedido da conta GF so sai pela matriz (48.059.076/0001-19) ou pela filial ' +
            '(48.059.076/0002-08).',
        })
      }
    } else if (unidadePedida === 'matriz') {
      unidade = UNIDADE_MATRIZ
      qualUnidade = 'GF CLIMATIZACAO LTDA (matriz PR)'
    } else if (unidadePedida === 'filial') {
      unidade = UNIDADE_FILIAL
      qualUnidade = 'GF CLIMATIZACAO LTDA (filial MT)'
    } else {
      return e.json(400, {
        error:
          'Informe a empresa (empresa_id) ou a unidade ("matriz"/"filial"). Sem isso o pedido ' +
          'sairia sem loja definida — que e o defeito que estamos corrigindo.',
      })
    }

    const itens = body.itens || []
    if (!itens.length) {
      return e.json(400, { error: 'Informe ao menos um item (produto_codigo e quantidade).' })
    }

    let contato = null
    const documento = String(body.numero_documento || '').replace(/\D/g, '')
    if (body.contato_id) {
      try {
        const r = $http.send({
          url: BASE + '/contatos/' + encodeURIComponent(String(body.contato_id)),
          method: 'GET',
          headers: cab,
          timeout: 25,
        })
        if (r.statusCode === 401) {
          return e.json(401, { error: 'Bling da GF recusou o token (401). Reautorize.' })
        }
        /**
         * R-13 (19/12/2026): 429 tratado ANTES do ramo generico. Sem isto, um
         * limite do Bling caia em "contato nao encontrado" e mandava o usuario
         * cadastrar um cliente que ja existe.
         */
        if (r.statusCode === 429) {
          return e.json(429, {
            error:
              'O Bling da GF limitou as chamadas (429) ao procurar o contato. ' +
              'Tente de novo em alguns segundos; nada foi criado.',
          })
        }
        if (r.statusCode >= 200 && r.statusCode < 300 && r.json) {
          const c = (r.json.data || {})[0] || r.json.data || {}
          contato = {
            id: Number(c.id || body.contato_id),
            nome: String(c.nome || ''),
            tipoPessoa: String(c.tipo || 'J'),
            numeroDocumento: String(c.numeroDocumento || ''),
          }
        }
      } catch (_) {}
    } else if (documento) {
      try {
        const r = $http.send({
          url: BASE + '/contatos?numeroDocumento=' + encodeURIComponent(documento) + '&limite=5',
          method: 'GET',
          headers: cab,
          timeout: 25,
        })
        if (r.statusCode === 401) {
          return e.json(401, { error: 'Bling da GF recusou o token (401). Reautorize.' })
        }
        /* R-13 (19/12/2026): mesmo tratamento do 429 do bloco por contato_id. */
        if (r.statusCode === 429) {
          return e.json(429, {
            error:
              'O Bling da GF limitou as chamadas (429) ao procurar o contato. ' +
              'Tente de novo em alguns segundos; nada foi criado.',
          })
        }
        if (r.statusCode >= 200 && r.statusCode < 300 && r.json) {
          const lista = r.json.data || []
          for (let i = 0; i < lista.length; i++) {
            const c = lista[i] || {}
            if (String(c.numeroDocumento || '').replace(/\D/g, '') === documento) {
              contato = {
                id: Number(c.id),
                nome: String(c.nome || ''),
                tipoPessoa: String(c.tipo || 'J'),
                numeroDocumento: documento,
              }
              break
            }
          }
        }
      } catch (_) {}
    }

    if (!contato || !contato.id) {
      return e.json(400, {
        error:
          'Contato nao encontrado no Bling da GF pelo documento informado. Cadastre o cliente la ' +
          'antes: contato novo nao e criado sozinho, para nao duplicar cadastro.',
        documento: documento,
      })
    }

    const itensFinal = []
    for (let i = 0; i < itens.length; i++) {
      const it = itens[i] || {}
      const qtd = Number(it.quantidade || 0)
      const valor = Number(it.valor || 0)
      if (!(qtd > 0)) {
        return e.json(400, {
          error: 'Quantidade precisa ser maior que zero (item ' + (i + 1) + ').',
        })
      }
      let idProduto = Number(it.produto_id || 0)
      let nomeProduto = String(it.descricao || '')
      const codigo = String(it.produto_codigo || it.codigo || '').trim()
      if (!idProduto && codigo) {
        let r = null
        try {
          r = $http.send({
            url: BASE + '/produtos?codigo=' + encodeURIComponent(codigo) + '&limite=5',
            method: 'GET',
            headers: cab,
            timeout: 25,
          })
        } catch (_) {}
        if (r && r.statusCode === 429) {
          return e.json(429, {
            error: 'Limite do Bling (3 req/s) atingido ao buscar o produto. Tente em segundos.',
          })
        }
        const arr = r && r.json && Array.isArray(r.json.data) ? r.json.data : []
        for (let k = 0; k < arr.length; k++) {
          if (String(arr[k].codigo) === codigo && arr[k].id) {
            idProduto = Number(arr[k].id)
            if (!nomeProduto) nomeProduto = String(arr[k].nome || '')
            break
          }
        }
        if (!idProduto) {
          return e.json(400, {
            error:
              'Produto "' +
              codigo +
              '" nao existe no Bling da GF. Cadastre o produto na conta da GF: o cadastro da ' +
              'Perferro e outra conta e tem outros IDs.',
          })
        }
      }
      /**
       * R-07 (19/12/2026): TRAVA PRODUTO x CONTA.
       *
       * Antes desta trava, `produto_id` vindo do corpo passava direto para o
       * Bling da GF sem nenhuma conferida. Id de produto da Perferro existe
       * como numero na conta da GF, mas aponta para OUTRO produto: o pedido
       * saia com o item errado e ninguem percebia.
       *
       * A rota nova `pedido-empresa` ja fazia esta conferida; agora a legada
       * faz igual: le o produto no Bling DA GF e, se veio um codigo, exige que
       * o codigo bata. Sem isso, recusa.
       */
      if (!idProduto) {
        return e.json(400, {
          error: 'Cada item precisa de produto_id ou produto_codigo (ex.: CP840).',
        })
      }
      try {
        const rc = $http.send({
          url: BASE + '/produtos/' + encodeURIComponent(String(idProduto)),
          method: 'GET',
          headers: cab,
          timeout: 25,
        })
        if (rc.statusCode === 429) {
          return e.json(429, {
            error: 'Limite do Bling (3 req/s) ao conferir o produto. Tente em segundos.',
          })
        }
        if (rc.statusCode === 404) {
          return e.json(400, {
            error:
              'O produto_id ' +
              idProduto +
              ' nao existe no Bling da GF. Id de produto vale so dentro da conta que o criou: ' +
              'use produto_codigo (ex.: CP840) para a busca ser feita na conta certa.',
          })
        }
        if (rc.statusCode >= 200 && rc.statusCode < 300) {
          const prod = (rc.json && rc.json.data) || {}
          const codigoBling = String(prod.codigo || '')
          if (codigo && codigoBling && codigo !== codigoBling) {
            return e.json(400, {
              error:
                'Divergencia de produto: o id ' +
                idProduto +
                ' no Bling da GF e o codigo "' +
                codigoBling +
                '", nao "' +
                codigo +
                '". Nada foi criado.',
            })
          }
          if (!nomeProduto) nomeProduto = String(prod.nome || '')
        }
      } catch (err) {
        return e.json(400, {
          error: 'Nao consegui conferir o produto no Bling da GF: ' + String(err),
        })
      }

      if (!idProduto) {
        return e.json(400, {
          error: 'Cada item precisa de produto_id ou produto_codigo (ex.: CP840).',
        })
      }
      itensFinal.push({
        produto: { id: idProduto },
        quantidade: qtd,
        valor: valor,
        descricao: String(it.descricao || nomeProduto || ''),
        unidade: String(it.unidade || 'UN'),
      })
    }

    const hoje = new Date().toISOString().slice(0, 10)
    const payload = {
      data: String(body.data || hoje),
      dataSaida: String(body.data_saida || body.data || hoje),
      dataPrevista: String(body.data_prevista || body.data || hoje),
      contato: {
        id: contato.id,
        nome: contato.nome,
        tipoPessoa: contato.tipoPessoa,
        numeroDocumento: contato.numeroDocumento,
      },
      itens: itensFinal,
      /**
       * O PONTO DESTA ENTREGA: `loja` com `id` e `unidadeNegocio.id`.
       * Sem estes dois, o pedido nasce com loja 0 / unidade 0 — como estão 46
       * dos 61 pedidos de 2026. Com eles, sai no CNPJ certo.
       */
      loja: {
        id: LOJA_GF,
        unidadeNegocio: { id: unidade },
      },
      observacoes: String(body.observacoes || ''),
      observacoesInternas: String(body.observacoes_internas || ''),
    }
    /**
     * R-09 (19/12/2026): terceiro ponto. `situacao` na criacao faz o Bling
     * recusar com VALIDATION_ERROR 50. Quem muda situacao usa a rota de PATCH.
     */
    if (false && body.situacao_id) payload.situacao = { id: Number(body.situacao_id) }
    if (body.vendedor_id) payload.vendedor = { id: Number(body.vendedor_id) }

    const registrar = function (dados) {
      try {
        const col = $app.findCollectionByNameOrId('bling_escritas')
        const reg = new Record(col)
        reg.set('tipo', dados.tipo || 'pedido')
        reg.set('referencia', String(dados.referencia || '').slice(0, 120))
        reg.set('status', dados.status || 'erro')
        reg.set('bling_id', String(dados.bling_id || ''))
        reg.set('bling_numero', String(dados.bling_numero || ''))
        reg.set('bling_situacao', String(dados.bling_situacao || ''))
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
        $app.logger().error('bling GF escrita: falha ao registrar', 'erro', String(erro))
      }
    }

    if (!confirmar) {
      let soma = 0
      for (let i = 0; i < itensFinal.length; i++) {
        soma += itensFinal[i].quantidade * itensFinal[i].valor
      }
      registrar({
        tipo: 'pedido_gf',
        referencia: 'simulacao',
        status: 'simulado',
        confirmado: false,
        payload: payload,
      })
      return e.json(200, {
        modo: 'simulacao',
        nada_foi_criado: true,
        conta: 'GF',
        loja: { id: LOJA_GF, nome: 'GF CLIMATIZACAO LTDA' },
        unidade_negocio: { id: unidade, nome: qualUnidade },
        contato: contato,
        total: soma,
        corpo_que_seria_enviado: payload,
        proximo_passo: 'Chame de novo com confirmar: true para abrir o pedido de verdade.',
      })
    }

    let resposta = null
    try {
      resposta = $http.send({
        url: BASE + '/pedidos/vendas',
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + token,
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
        timeout: 40,
      })
    } catch (erro) {
      registrar({
        tipo: 'pedido_gf',
        referencia: 'erro-rede',
        status: 'erro',
        erro: String(erro),
        payload: payload,
        confirmado: true,
      })
      return e.json(502, {
        error: 'Falha ao falar com o Bling da GF: ' + String(erro).slice(0, 300),
      })
    }

    const ok = resposta && resposta.statusCode >= 200 && resposta.statusCode < 300
    const corpo = (resposta && resposta.json) || {}

    if (!ok) {
      let msg = 'Bling da GF recusou (' + (resposta ? resposta.statusCode : '?') + ')'
      try {
        const err = corpo.error || {}
        msg += ': ' + (err.message || '') + ' ' + (err.description || '')
      } catch (_) {}
      registrar({
        tipo: 'pedido_gf',
        referencia: String(body.referencia || 'venda'),
        status: 'erro',
        erro: msg,
        payload: payload,
        resposta: corpo,
        confirmado: true,
      })
      return e.json(400, { error: msg, corpo_enviado: payload, resposta_bling: corpo })
    }

    const criado = corpo.data || {}
    registrar({
      tipo: 'pedido_gf',
      referencia: String(body.referencia || 'venda'),
      status: 'criado',
      bling_id: criado.id,
      bling_numero: criado.numero,
      bling_situacao: 'Em aberto',
      payload: payload,
      resposta: corpo,
      confirmado: true,
    })

    return e.json(200, {
      ok: true,
      conta: 'GF',
      id: criado.id,
      numero: criado.numero,
      loja: { id: LOJA_GF, nome: 'GF CLIMATIZACAO LTDA' },
      unidade_negocio: { id: unidade, nome: qualUnidade },
      total: Number(criado.total || 0),
    })
  },
  $apis.requireAuth(),
)

/**
 * PRODUTOS DO BLING DA GF — `GET /backend/v1/bling/gf/produtos?codigo=CP840`
 *
 * O pedido de venda exige o ID NUMÉRICO do produto. O catálogo do Rota guarda
 * `bling_produto_id` de UMA conta (a da Perferro). A GF tem cadastro próprio,
 * com IDs próprios: usar o id da Perferro no pedido da GF apontaria para
 * produto inexistente ou, pior, para outro produto.
 *
 * Esta rota procura o produto NA CONTA DA GF, por código.
 * Só LEITURA.
 */
routerAdd(
  'GET',
  '/backend/v1/bling/gf/produtos',
  (e) => {
    if (!e.auth?.id) return e.unauthorizedError('auth required')
    const BASE = 'https://api.bling.com.br/Api/v3'
    const chave = $security.sha256($secrets.get('BLING_GF_CLIENT_SECRET') || '').slice(0, 32)
    let tok = ''
    try {
      const cfg = $app.findFirstRecordByFilter('bling_config', 'chave = {:c}', { c: 'bling_gf' })
      const bruto = cfg.getString('access_token_cifrado') || ''
      if (bruto) tok = $security.decrypt(bruto, chave)
    } catch (_) {}
    if (!tok) return e.json(400, { error: 'Bling da GF nao autorizado.' })
    const cab = { Authorization: 'Bearer ' + tok, Accept: 'application/json' }

    const q = e.request.url.query()
    const codigo = String(q.get('codigo') || '').trim()
    const busca = String(q.get('busca') || '').trim()
    const limite = Math.min(Number(q.get('limite')) || 20, 100)

    let url = BASE + '/produtos?limite=' + limite
    if (codigo) url += '&codigo=' + encodeURIComponent(codigo)
    if (busca) url += '&nome=' + encodeURIComponent(busca)

    const r = $http.send({ url: url, method: 'GET', headers: cab, timeout: 30 })
    if (r.statusCode === 401) {
      return e.json(401, { error: 'Bling da GF recusou o token (401). Reautorize.' })
    }
    if (r.statusCode === 429) {
      return e.json(429, { error: 'Limite do Bling atingido (3 req/s). Tente em segundos.' })
    }
    if (r.statusCode < 200 || r.statusCode >= 300) {
      return e.json(400, { error: 'Bling respondeu ' + r.statusCode, detalhe: r.raw })
    }

    const lista = (r.json && r.json.data) || []
    const itens = []
    for (let i = 0; i < lista.length; i++) {
      const p = lista[i] || {}
      itens.push({
        id: Number(p.id || 0),
        codigo: String(p.codigo || ''),
        nome: String(p.nome || ''),
        preco: Number(p.preco || 0),
        situacao: String(p.situacao || ''),
      })
    }
    return e.json(200, { conta: 'GF', total: itens.length, itens: itens })
  },
  $apis.requireAuth(),
)

/**
 * SONDAGEM DA LOJA/UNIDADE DE NEGÓCIO NO PEDIDO DA GF
 * `GET /backend/v1/bling/gf/loja-sonda`
 *
 * A API v3 NÃO expõe `/lojas` nem `/unidades-negocio` (medido: 404 nos dois).
 * Sem a lista, só existem os IDs que aparecem nos pedidos gravados:
 *   - loja 204479969 / unidade 1403903  (pedidos 277 e 279)
 *   - loja 0 / unidade 0                (todos os outros)
 *
 * Esta rota busca o cadastro por rotas alternativas e devolve o que responder.
 * Só LEITURA: não grava, não cria pedido.
 */
routerAdd(
  'GET',
  '/backend/v1/bling/gf/loja-sonda',
  (e) => {
    if (!e.auth?.id) return e.unauthorizedError('auth required')
    const BASE = 'https://api.bling.com.br/Api/v3'
    const chave = $security.sha256($secrets.get('BLING_GF_CLIENT_SECRET') || '').slice(0, 32)
    let tok = ''
    try {
      const cfg = $app.findFirstRecordByFilter('bling_config', 'chave = {:c}', { c: 'bling_gf' })
      const bruto = cfg.getString('access_token_cifrado') || ''
      if (bruto) tok = $security.decrypt(bruto, chave)
    } catch (_) {}
    if (!tok) return e.json(400, { error: 'Bling da GF nao autorizado.' })
    const cab = { Authorization: 'Bearer ' + tok, Accept: 'application/json' }

    const caminhos = ['/lojas/204479969', '/unidades-negocio/1403903', '/depositos?limite=100']
    const saida = {}
    for (let i = 0; i < caminhos.length; i++) {
      const c = caminhos[i]
      try {
        const r = $http.send({ url: BASE + c, method: 'GET', headers: cab, timeout: 25 })
        saida[c] = {
          status: r.statusCode,
          corpo: r.json !== undefined ? r.json : String(r.raw || '').slice(0, 400),
        }
      } catch (err) {
        saida[c] = { status: 0, erro: String(err) }
      }
      /**
       * R-22 (19/12/2026): removida a espera ativa de 400 ms entre as tres
       * chamadas desta rota de diagnostico. Ela travava a thread unica do JSVM
       * — requisicao mais cara do sistema por causa de uma rota de teste.
       */
    }
    return e.json(200, { conta: 'GF', respostas: saida })
  },
  $apis.requireAuth(),
)
