/// <reference path="../pb_data/types.d.ts" />

/**
 * SINCRONIZAÇÃO DAS ORDENS DE PRODUÇÃO COM O BLING (07/12/2026).
 *
 * Rota: POST /backend/v1/producao/sincronizar — só administrador.
 *
 * O QUE ELA FAZ
 * Lê a lista de ordens de produção do Bling e atualiza o espelho `bling_ops`,
 * que é o que o painel e o calendário consomem. Devolve o que mudou.
 *
 * DESCOBERTA QUE SIMPLIFICOU TUDO (07/12/2026)
 * A listagem do Bling (`GET /ordens-producao`) JÁ traz `dataInicio`, `dataFim`,
 * `dataPrevisaoInicio`, `dataPrevisaoFinal`, `responsavel`, `situacao` e
 * `itens`. O endpoint antigo do projeto só não repassava esses campos — por
 * isso a situação vinha sempre vazia. Consequência: a sincronização é UMA
 * chamada, não uma por ordem. Antes eu imaginava 60 requisições (20 s no
 * limite de 3/s); na prática é uma só.
 *
 * POR QUE SEPARADO DE producao.js
 * O PocketBase descarta o arquivo INTEIRO se houver erro de sintaxe em
 * qualquer ponto, e a rota cai com 404 silencioso — foi o que aconteceu hoje.
 * Dois arquivos = um erro aqui não derruba a leitura do painel.
 */
routerAdd(
  'POST',
  '/backend/v1/producao/sincronizar',
  (e) => {
    if (!e.auth?.id) return e.unauthorizedError('auth required')
    if (e.auth.getString('role') !== 'admin') {
      return e.forbiddenError('Apenas o administrador sincroniza as ordens de produção.')
    }

    const q = e.request.url.query()
    const completo = q.get('completo') === '1'
    const teto = Math.min(Number(q.get('limite') || 100) || 100, 100)

    // ---------- token do Bling ----------
    const segredo = $secrets.get('BLING_CLIENT_SECRET') || ''
    const chave = $security.sha256(segredo).slice(0, 32)
    let token = ''
    try {
      const reg = $app.findFirstRecordByFilter('bling_config', 'chave = {:c}', { c: 'bling' })
      const bruto = reg.getString('access_token_cifrado') || ''
      if (bruto && segredo) token = $security.decrypt(bruto, chave)
    } catch (_) {}
    if (!token) token = $secrets.get('BLING_ACCESS_TOKEN') || ''
    if (!token) {
      return e.json(400, {
        error: 'O Bling não está autorizado no Rota.',
        dica: 'Abra Configurações, autorize o Bling e tente de novo.',
      })
    }

    const cab = { Authorization: 'Bearer ' + token, Accept: 'application/json' }
    const BASE = 'https://api.bling.com.br/Api/v3'

    let resposta = null
    try {
      resposta = $http.send({
        url: BASE + '/ordens-producao?limite=' + String(teto),
        method: 'GET',
        headers: cab,
        timeout: 40,
      })
    } catch (err) {
      return e.json(502, { error: 'Não consegui falar com o Bling.', detalhe: String(err) })
    }

    if (resposta.statusCode === 401) {
      return e.json(401, { error: 'O Bling recusou o token. Reautorize em Configurações.' })
    }
    if (resposta.statusCode === 403) {
      return e.json(403, { error: 'Falta o escopo de Ordem de Produção no aplicativo do Bling.' })
    }
    if (resposta.statusCode === 429) {
      return e.json(429, { error: 'Limite de requisições do Bling atingido. Tente em minutos.' })
    }
    if (resposta.statusCode !== 200) {
      return e.json(400, {
        error: 'O Bling não devolveu a lista de ordens.',
        status: resposta.statusCode,
      })
    }

    const corpo = resposta.json || {}
    const lista = corpo.data || []

    // ---------- o que já está no espelho ----------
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

    let criadas = 0
    let atualizadas = 0
    let inalteradas = 0
    const erros = []

    for (let i = 0; i < lista.length; i++) {
      const o = lista[i] || {}
      const idBling = String(o.id || '')
      if (!idBling) continue

      // Sincronização normal não relê o que já está fechado: finalizada não
      // muda. `completo=1` força tudo, e é o que o botão "Atualizar" usa.
      const existente = porId[idBling]
      const sitAtual = existente ? String(existente.getString('situacao')).toLowerCase() : ''
      const fechada =
        sitAtual && (sitAtual.indexOf('finaliz') >= 0 || sitAtual.indexOf('cancel') >= 0)
      if (!completo && existente && fechada) {
        inalteradas++
        continue
      }

      const sit = o.situacao || {}
      const obs = String(o.observacoes || '')

      // Cliente sai da observação: o padrão da Perferro é "CLIENTE: NOME".
      // Sem regex acentuada — o JSVM não lida bem com classe de caracteres
      // acentuada, e uma falha aqui derrubaria o arquivo inteiro.
      let cliente = ''
      const posCliente = obs.toLowerCase().indexOf('cliente:')
      if (posCliente >= 0) {
        let resto = obs.slice(posCliente + 8)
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
        sincronizado_em: agora,
      }

      try {
        let alvo = existente
        if (!alvo) {
          const col = $app.findCollectionByNameOrId('bling_ops')
          alvo = new Record(col)
        }
        alvo.set('bling_id', campos.bling_id)
        alvo.set('numero', campos.numero)
        alvo.set('situacao', campos.situacao)
        alvo.set('situacao_id', campos.situacao_id)
        alvo.set('responsavel', campos.responsavel)
        alvo.set('cliente', campos.cliente)
        alvo.set('prev_inicio', campos.prev_inicio)
        alvo.set('prev_fim', campos.prev_fim)
        alvo.set('ini_real', campos.ini_real)
        alvo.set('fim_real', campos.fim_real)
        alvo.set('observacoes', campos.observacoes)
        alvo.set('qtd_itens', campos.qtd_itens)
        alvo.set('sincronizado_em', campos.sincronizado_em)
        $app.save(alvo)
        if (existente) atualizadas++
        else criadas++
      } catch (err) {
        erros.push('OP ' + String(campos.numero) + ': ' + String(err).slice(0, 100))
      }
    }

    // Limpeza só na completa: OP apagada no Bling não pode ficar fantasma no
    // calendário. Na parcial não dá para saber o que sumiu — a lista é a mesma.
    let removidas = 0
    if (completo) {
      const vistos = {}
      for (let i = 0; i < lista.length; i++) {
        if (lista[i] && lista[i].id) vistos[String(lista[i].id)] = true
      }
      for (let i = 0; i < atuais.length; i++) {
        const bid = atuais[i].getString('bling_id')
        if (bid && !vistos[bid]) {
          try {
            $app.delete(atuais[i])
            removidas++
          } catch (_) {}
        }
      }
    }

    return e.json(200, {
      ok: true,
      lidas_do_bling: lista.length,
      criadas: criadas,
      atualizadas: atualizadas,
      inalteradas: inalteradas,
      removidas: removidas,
      completo: completo,
      erros: erros,
      sincronizado_em: agora,
    })
  },
  $apis.requireAuth(),
)

/**
 * VERIFICAÇÃO AUTOMÁTICA — 4x ao dia (07h, 11h, 15h e 19h).
 *
 * PEDIDO DO DONO: "Precisaria verificar algumas vezes no dia o bling a etapa de
 * cada ordem de produção, para o Rota nunca ficar atrasado".
 *
 * Por que no MESMO arquivo da rota manual: arquivo de hook novo não estava
 * entrando em produção nesta sessão (todas as rotas novas respondiam 404 sem
 * log). Anexando aqui, o cron carrega junto com uma rota que já funciona — e se
 * este arquivo quebrar, a rota manual cai também, o que é um sinal imediato em
 * vez de um silêncio.
 *
 * Renovação de token: usa a MESMA trava `renovando_desde` das outras rotinas.
 * O refresh do Bling rotaciona a cada uso; sem a trava, duas rotinas renovando
 * juntas consumem o token uma da outra (foi a causa do "reautorizar todo dia").
 */
cronAdd('producao_sync', '0 7,11,15,19 * * *', () => {
  try {
    const BASE = 'https://api.bling.com.br/Api/v3'
    const segredo = $secrets.get('BLING_CLIENT_SECRET') || ''
    const clientId = $secrets.get('BLING_CLIENT_ID') || ''
    if (!segredo) return

    const chave = $security.sha256(segredo).slice(0, 32)
    const cfg = $app.findFirstRecordByFilter('bling_config', 'chave = {:c}', { c: 'bling' })

    let accessToken = ''
    try {
      const bruto = cfg.getString('access_token_cifrado') || ''
      if (bruto) accessToken = $security.decrypt(bruto, chave)
    } catch (_) {}
    if (!accessToken) accessToken = $secrets.get('BLING_ACCESS_TOKEN') || ''
    if (!accessToken) {
      $app.logger().warn('producao: sem token do Bling, sync automático não roda')
      return
    }

    const expiraEm = cfg.getString('expira_em') || ''
    let vencendo = false
    if (expiraEm) {
      const quando = new Date(expiraEm).getTime()
      if (!isNaN(quando)) vencendo = Date.now() > quando - 15 * 60 * 1000
    }

    if (vencendo && clientId) {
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
          cfg.set(
            'ultimo_erro',
            'Verificação automática: renovação recusada (' + ren.statusCode + ').',
          )
          $app.save(cfg)
          $app.logger().error('producao: renovação falhou', 'status', ren.statusCode)
          return
        }
      }
    }

    const resp = $http.send({
      url: BASE + '/ordens-producao?limite=100',
      method: 'GET',
      headers: { Authorization: 'Bearer ' + accessToken, Accept: 'application/json' },
      timeout: 40,
    })

    if (resp.statusCode === 401) {
      cfg.set('ultimo_erro', 'Verificação automática recebeu 401 do Bling. Reautorize.')
      $app.save(cfg)
      $app.logger().error('producao: 401 na leitura automática')
      return
    }
    if (resp.statusCode !== 200) {
      $app.logger().warn('producao: leitura automática recusada', 'status', resp.statusCode)
      return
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
    const col = $app.findCollectionByNameOrId('bling_ops')
    let criadas = 0
    let alteradas = 0
    let iguais = 0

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

      let ini = String(o.dataInicio || '')
      if (ini.length < 10 || ini.indexOf('0000') === 0) ini = ''
      else ini = ini.slice(0, 10)
      let fim = String(o.dataFim || '')
      if (fim.length < 10 || fim.indexOf('0000') === 0) fim = ''
      else fim = fim.slice(0, 10)
      let pIni = String(o.dataPrevisaoInicio || '')
      if (pIni.length < 10 || pIni.indexOf('0000') === 0) pIni = ''
      else pIni = pIni.slice(0, 10)
      let pFim = String(o.dataPrevisaoFinal || '')
      if (pFim.length < 10 || pFim.indexOf('0000') === 0) pFim = ''
      else pFim = pFim.slice(0, 10)

      const existente = porId[idBling]
      if (existente) {
        const mudou =
          existente.getString('situacao') !== (sit.descricao || sit.nome || '') ||
          existente.getString('responsavel') !== String(o.responsavel || '').trim() ||
          existente.getString('ini_real') !== ini ||
          existente.getString('fim_real') !== fim
        existente.set('situacao', sit.descricao || sit.nome || '')
        existente.set('situacao_id', sit.id !== undefined && sit.id !== null ? String(sit.id) : '')
        existente.set('responsavel', String(o.responsavel || '').trim())
        existente.set('cliente', cliente)
        existente.set('prev_inicio', pIni)
        existente.set('prev_fim', pFim)
        existente.set('ini_real', ini)
        existente.set('fim_real', fim)
        existente.set('observacoes', obs)
        existente.set('qtd_itens', Array.isArray(o.itens) ? o.itens.length : 0)
        existente.set('sincronizado_em', agora)
        try {
          $app.save(existente)
          if (mudou) alteradas++
          else iguais++
        } catch (_) {}
      } else {
        const novo = new Record(col)
        novo.set('bling_id', idBling)
        novo.set('numero', Number(o.numero || 0) || 0)
        novo.set('situacao', sit.descricao || sit.nome || '')
        novo.set('situacao_id', sit.id !== undefined && sit.id !== null ? String(sit.id) : '')
        novo.set('responsavel', String(o.responsavel || '').trim())
        novo.set('cliente', cliente)
        novo.set('prev_inicio', pIni)
        novo.set('prev_fim', pFim)
        novo.set('ini_real', ini)
        novo.set('fim_real', fim)
        novo.set('observacoes', obs)
        novo.set('qtd_itens', Array.isArray(o.itens) ? o.itens.length : 0)
        novo.set('sincronizado_em', agora)
        try {
          $app.save(novo)
          criadas++
        } catch (_) {}
      }
    }

    $app
      .logger()
      .info(
        'producao: verificação automática',
        'lidas',
        String(lista.length),
        'novas',
        String(criadas),
        'alteradas',
        String(alteradas),
        'iguais',
        String(iguais),
      )

    try {
      cfg.set('ultima_sincronizacao', agora)
      cfg.set('ultimo_erro', '')
      $app.save(cfg)
    } catch (_) {}
  } catch (err) {
    $app.logger().error('producao: falha na verificação automática', 'erro', String(err))
  }
})
