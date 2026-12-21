/// <reference path="../pb_data/types.d.ts" />

/**
 * VERIFICAR AGORA — sincronização de produção sob demanda (07/12/2026).
 *
 * Rota: POST /backend/v1/producao/verificar — só administrador.
 *
 * POR QUE EXISTE: o cron `producao_sync` (producao_cron.js) roda às 07h, 11h,
 * 15h e 19h. Entre duas execuções, o administrador precisa poder dizer "confere
 * agora" sem esperar o próximo horário — e o painel usa esta mesma rota para se
 * atualizar sozinho quando o dado passa de 30 minutos.
 *
 * É o MESMO caminho do cron: token do banco, renovação com a trava
 * `renovando_desde`, leitura de `/ordens-producao` e gravação em `bling_ops`.
 * Se esta rota funciona, o cron funciona — é por isso que ela serve de teste.
 *
 * POR QUE NÃO SUBSTITUI producao_sync.js: aquele arquivo é a versão "completa"
 * (rempe o espelho quando `?completo=1`). Este é a versão do dia a dia, sem
 * limpeza. Os dois existem porque um erro de sintaxe derruba o arquivo inteiro
 * e a rota cai com 404 silencioso — já aconteceu duas vezes hoje.
 */
routerAdd(
  'POST',
  '/backend/v1/producao/verificar',
  (e) => {
    if (!e.auth?.id) return e.unauthorizedError('auth required')
    if (e.auth.getString('role') !== 'admin') {
      return e.forbiddenError('Apenas o administrador verifica a produção.')
    }

    const configs = $app.findRecordsByFilter(
      'bling_config', 'chave = {:c}', '', 1, 0, { c: 'bling' },
    )
    if (!configs[0]?.getBool('importar_ops')) {
      return e.json(409, { error: 'A importação de OPs do Bling está desativada.' })
    }

    const BASE = 'https://api.bling.com.br/Api/v3'
    const segredo = $secrets.get('BLING_CLIENT_SECRET') || ''
    const clientId = $secrets.get('BLING_CLIENT_ID') || ''
    if (!segredo) return e.json(400, { error: 'Sem BLING_CLIENT_SECRET configurado.' })

    const chave = $security.sha256(segredo).slice(0, 32)
    const cfg = configs[0]

    let accessToken = ''
    try {
      if (cfg) {
        const bruto = cfg.getString('access_token_cifrado') || ''
        if (bruto) accessToken = $security.decrypt(bruto, chave)
      }
    } catch (_) {}
    if (!accessToken) accessToken = $secrets.get('BLING_ACCESS_TOKEN') || ''
    if (!accessToken) return e.json(400, { error: 'O Bling não tem token. Autorize antes.' })

    // ---------- renovação (mesma trava do cron) ----------
    const expiraEm = cfg ? cfg.getString('expira_em') || '' : ''
    let vencendo = false
    if (expiraEm) {
      const quando = new Date(expiraEm).getTime()
      if (!isNaN(quando)) vencendo = Date.now() > quando - 15 * 60 * 1000
    }
    if (vencendo && cfg && clientId) {
      let refresh = ''
      try {
        const brutoR = cfg.getString('refresh_token_cifrado') || ''
        if (brutoR) refresh = $security.decrypt(brutoR, chave)
      } catch (_) {}
      if (!refresh) refresh = $secrets.get('BLING_REFRESH_TOKEN') || ''

      let possoRenovar = true
      try {
        const travado = cfg.getString('renovando_desde') || ''
        if (travado) {
          const desde = new Date(travado).getTime()
          if (!isNaN(desde) && Date.now() - desde < 2 * 60 * 1000) possoRenovar = false
        }
        if (possoRenovar) {
          cfg.set('renovando_desde', new Date().toISOString())
          $app.save(cfg)
        }
      } catch (_) {
        possoRenovar = true
      }

      if (possoRenovar && refresh) {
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
        try {
          cfg.set('renovando_desde', '')
        } catch (_) {}
        if (ren.statusCode >= 200 && ren.statusCode < 300) {
          const d = ren.json || {}
          if (d.access_token) accessToken = d.access_token
          cfg.set('access_token_cifrado', $security.encrypt(accessToken, chave))
          if (d.refresh_token) {
            cfg.set('refresh_token_cifrado', $security.encrypt(d.refresh_token, chave))
          }
          cfg.set('expira_em', new Date(Date.now() + (d.expires_in || 3600) * 1000).toISOString())
          cfg.set('renovado_em', new Date().toISOString())
          cfg.set('ultimo_erro', '')
          $app.save(cfg)
        } else {
          cfg.set('ultimo_erro', 'A renovação do Bling foi recusada (' + ren.statusCode + ').')
          $app.save(cfg)
          return e.json(401, {
            error: 'O Bling recusou a renovação. É preciso reautorizar em Configurações.',
          })
        }
      }
    }

    // ---------- leitura ----------
    const resp = $http.send({
      url: BASE + '/ordens-producao?limite=100',
      method: 'GET',
      headers: { Authorization: 'Bearer ' + accessToken, Accept: 'application/json' },
      timeout: 40,
    })

    if (resp.statusCode === 401) {
      if (cfg) {
        try {
          cfg.set('ultimo_erro', 'O Bling recusou o token na verificação. Reautorize.')
          $app.save(cfg)
        } catch (_) {}
      }
      return e.json(401, { error: 'O Bling recusou o token. Reautorize em Configurações.' })
    }
    if (resp.statusCode === 403) {
      return e.json(403, { error: 'Falta o escopo de Ordem de Produção no aplicativo do Bling.' })
    }
    if (resp.statusCode !== 200) {
      return e.json(400, {
        error: 'O Bling não devolveu a lista de ordens.',
        status: resp.statusCode,
      })
    }

    const lista = (resp.json && resp.json.data) || []

    let atuais = []
    try {
      atuais = $app.findRecordsByFilter('bling_ops', 'id != ""', '-id', 500, 0)
    } catch (_) {
      atuais = []
    }
    const porId = {}
    for (let i = 0; i < atuais.length; i++) {
      porId[atuais[i].getString('bling_id')] = atuais[i]
    }

    const agora = new Date().toISOString()
    const limpaData = function (v) {
      const s = String(v || '')
      if (s.length < 10) return ''
      if (s.indexOf('0000') === 0) return ''
      return s.slice(0, 10)
    }
    const col = $app.findCollectionByNameOrId('bling_ops')

    let criadas = 0
    let atualizadas = 0
    let iguais = 0
    const mudancas = []

    for (let i = 0; i < lista.length; i++) {
      const o = lista[i] || {}
      const idBling = String(o.id || '')
      if (!idBling) continue

      const sit = o.situacao || {}
      const obs = String(o.observacoes || '')
      let cliente = ''
      const pos = obs.toLowerCase().indexOf('cliente:')
      if (pos >= 0) {
        let resto = obs.slice(pos + 8)
        const quebra = resto.indexOf('\n')
        if (quebra >= 0) resto = resto.slice(0, quebra)
        cliente = resto.trim()
      }

      const campos = {
        bling_id: idBling,
        numero: Number(o.numero || 0) || 0,
        situacao: sit.descricao || sit.nome || '',
        situacao_id: sit.id !== undefined && sit.id !== null ? String(sit.id) : '',
        responsavel: String(o.responsavel || '').trim(),
        cliente: cliente,
        prev_inicio: limpaData(o.dataPrevisaoInicio),
        prev_fim: limpaData(o.dataPrevisaoFinal),
        ini_real: limpaData(o.dataInicio),
        fim_real: limpaData(o.dataFim),
        observacoes: obs,
        qtd_itens: Array.isArray(o.itens) ? o.itens.length : 0,
      }

      const existente = porId[idBling]

      if (existente) {
        const antesSit = existente.getString('situacao')
        const mudou =
          antesSit !== campos.situacao ||
          existente.getString('responsavel') !== campos.responsavel ||
          existente.getString('ini_real') !== campos.ini_real ||
          existente.getString('fim_real') !== campos.fim_real

        existente.set('situacao', campos.situacao)
        existente.set('situacao_id', campos.situacao_id)
        existente.set('responsavel', campos.responsavel)
        existente.set('cliente', campos.cliente)
        existente.set('prev_inicio', campos.prev_inicio)
        existente.set('prev_fim', campos.prev_fim)
        existente.set('ini_real', campos.ini_real)
        existente.set('fim_real', campos.fim_real)
        existente.set('observacoes', campos.observacoes)
        existente.set('qtd_itens', campos.qtd_itens)
        existente.set('sincronizado_em', agora)
        $app.save(existente)

        if (mudou) {
          atualizadas++
          if (antesSit !== campos.situacao) {
            mudancas.push({ op: campos.numero, de: antesSit, para: campos.situacao })
          }
        } else {
          iguais++
        }
      } else {
        const novo = new Record(col)
        novo.set('bling_id', campos.bling_id)
        novo.set('numero', campos.numero)
        novo.set('situacao', campos.situacao)
        novo.set('situacao_id', campos.situacao_id)
        novo.set('responsavel', campos.responsavel)
        novo.set('cliente', campos.cliente)
        novo.set('prev_inicio', campos.prev_inicio)
        novo.set('prev_fim', campos.prev_fim)
        novo.set('ini_real', campos.ini_real)
        novo.set('fim_real', campos.fim_real)
        novo.set('observacoes', campos.observacoes)
        novo.set('qtd_itens', campos.qtd_itens)
        novo.set('sincronizado_em', agora)
        $app.save(novo)
        criadas++
      }
    }

    if (cfg) {
      try {
        cfg.set('ultima_sincronizacao', agora)
        cfg.set('ultimo_erro', '')
        $app.save(cfg)
      } catch (_) {}
    }

    return e.json(200, {
      ok: true,
      lidas_do_bling: lista.length,
      criadas: criadas,
      atualizadas: atualizadas,
      iguais: iguais,
      mudancas: mudancas.slice(0, 10),
      sincronizado_em: agora,
    })
  },
  $apis.requireAuth(),
)
