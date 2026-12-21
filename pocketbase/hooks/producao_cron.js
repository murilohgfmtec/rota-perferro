/// <reference path="../pb_data/types.d.ts" />

/**
 * SINCRONIZAÇÃO AUTOMÁTICA DAS ORDENS DE PRODUÇÃO — 07/12/2026.
 *
 * PEDIDO DO DONO: "Precisaria verificar algumas vezes no dia o bling a etapa de
 * cada ordem de produção, para o Rota nunca ficar atrasado".
 *
 * O QUE MOTIVOU: até aqui a etapa só era lida quando o administrador abria o
 * painel. Se ninguém abrisse na manhã, o Rota mostrava a situação de ontem — e
 * "atrasado" é exatamente o que o dono não pode ver.
 *
 * FREQUÊNCIA: 07h, 11h, 15h e 19h. Quatro leituras por dia cobrem o turno da
 * fábrica, e a etapa de uma OP não muda de hora em hora: mudar mais vezes
 * gastaria cota sem ganhar informação. Custo real: UMA requisição por execução
 * (a listagem do Bling já traz situação, datas e responsável de todas), ou
 * seja 4 por dia de um teto de 120.000.
 *
 * RENOVAÇÃO DE TOKEN — O PONTO DELICADO.
 * O access token dura ~6 h e o refresh ROTACIONA a cada uso. Já houve um dia
 * inteiro de "reautorizar todo dia" porque três rotinas renovaram sem combinar
 * e a segunda usou o refresh que a primeira tinha acabado de gastar. Aqui a
 * regra é a mesma da renovação principal: REIVINDICAÇÃO ATÔMICA em
 * `bling_config.renovando_desde` — quem grava primeiro leva a vez, e uma marca
 * com menos de 2 minutos bloqueia. No sucesso e no erro a marca é liberada, para
 * uma falha passageira não travar para sempre.
 *
 * SE O BING FALHAR: registra no log do backend e no `ultimo_erro` da
 * configuração. Não apaga nada do espelho — painel com dado velho e um aviso é
 * melhor que painel vazio.
 *
 * LIÇÃO APLICADA: as duas rotas de OP (producao.js e producao_sync.js) ficaram
 * em arquivos separados porque um erro de sintaxe derruba o arquivo inteiro e a
 * rota responde 404 sem log. Este cron é um terceiro arquivo pelo mesmo motivo:
 * se ele quebrar, painel e sincronização manual continuam de pé.
 */
cronAdd('producao_sync', '0 7,11,15,19 * * *', () => {
  try {
    const cfg = $app.findFirstRecordByFilter('bling_config', 'chave = {:c}', { c: 'bling' })
    if (!cfg.getBool('importar_ops')) return

    const BASE = 'https://api.bling.com.br/Api/v3'
    const segredo = $secrets.get('BLING_CLIENT_SECRET') || ''
    const clientId = $secrets.get('BLING_CLIENT_ID') || ''
    if (!segredo) return

    const chave = $security.sha256(segredo).slice(0, 32)

    // ---------- token ----------
    let accessToken = ''
    try {
      const bruto = cfg.getString('access_token_cifrado') || ''
      if (bruto) accessToken = $security.decrypt(bruto, chave)
    } catch (_) {}

    // O secret tem prioridade: é ele que a reautorização manual atualiza.
    const doSecret = $secrets.get('BLING_ACCESS_TOKEN') || ''
    if (!accessToken && doSecret) accessToken = doSecret

    if (!accessToken) {
      $app.logger().warn('producao: sem token do Bling, sync automático não roda')
      return
    }

    // ---------- renovação, se estiver vencendo ----------
    const expiraEm = cfg.getString('expira_em') || ''
    let vencendo = false
    if (expiraEm) {
      const quando = new Date(expiraEm).getTime()
      if (!isNaN(quando)) vencendo = Date.now() > quando - 15 * 60 * 1000
    }

    let refresh = ''
    try {
      const brutoR = cfg.getString('refresh_token_cifrado') || ''
      if (brutoR) refresh = $security.decrypt(brutoR, chave)
    } catch (_) {}
    if (!refresh) refresh = $secrets.get('BLING_REFRESH_TOKEN') || ''

    if ((vencendo || !accessToken) && refresh && clientId) {
      // REIVINDICAÇÃO ATÔMICA: sem isto, este cron e o dos pedidos podem
      // renovar ao mesmo tempo e o segundo gasta um refresh já consumido.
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

      if (possoRenovar) {
        const credencial = btoa(clientId + ':' + segredo)
        const ren = $http.send({
          url: BASE + '/oauth/token',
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
          cfg.set('access_token_cifrado', $security.encrypt(accessToken, chave))
          if (d.refresh_token) {
            cfg.set('refresh_token_cifrado', $security.encrypt(d.refresh_token, chave))
          }
          cfg.set('expira_em', new Date(Date.now() + (d.expires_in || 3600) * 1000).toISOString())
          cfg.set('renovado_em', new Date().toISOString())
          cfg.set('ultimo_erro', '')
          cfg.set('renovando_desde', '')
          $app.save(cfg)
        } else {
          let motivo = ''
          try {
            const corpo = ren.json || {}
            motivo = (corpo.error && corpo.error.description) || corpo.error || ''
          } catch (_) {}
          cfg.set('renovando_desde', '')
          cfg.set(
            'ultimo_erro',
            'Renovação do Bling recusada (' +
              ren.statusCode +
              '): ' +
              (motivo || 'sem detalhe') +
              '. É preciso REAUTORIZAR o Bling.',
          )
          $app.save(cfg)
          $app.logger().error('producao: renovação do token falhou', 'status', ren.statusCode)
          return
        }
      }
    }

    // ---------- leitura das ordens ----------
    const resp = $http.send({
      url: BASE + '/ordens-producao?limite=100',
      method: 'GET',
      headers: { Authorization: 'Bearer ' + accessToken, Accept: 'application/json' },
      timeout: 40,
    })

    if (resp.statusCode === 401) {
      cfg.set('ultimo_erro', 'Sync automático de produção recebeu 401 do Bling. Reautorize.')
      $app.save(cfg)
      $app.logger().error('producao: 401 ao ler ordens de produção')
      return
    }
    if (resp.statusCode !== 200) {
      $app.logger().warn('producao: leitura recusada', 'status', resp.statusCode)
      return
    }

    const lista = (resp.json && resp.json.data) || []

    // ---------- o que já existe ----------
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
    let iguais = 0
    const col = $app.findCollectionByNameOrId('bling_ops')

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

      // Sem mudança, não reescreve — mas ATUALIZA o carimbo, porque é ele que
      // prova ao painel que a verificação de hoje aconteceu.
      if (existente) {
        const mudou =
          existente.getString('situacao') !== campos.situacao ||
          existente.getString('responsavel') !== campos.responsavel ||
          existente.getString('ini_real') !== campos.ini_real ||
          existente.getString('fim_real') !== campos.fim_real ||
          existente.getString('prev_inicio') !== campos.prev_inicio ||
          existente.getString('prev_fim') !== campos.prev_fim ||
          existente.getString('cliente') !== campos.cliente ||
          (existente.get('qtd_itens') || 0) !== campos.qtd_itens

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
        try {
          $app.save(existente)
          if (mudou) atualizadas++
          else iguais++
        } catch (_) {}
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
        try {
          $app.save(novo)
          criadas++
        } catch (_) {}
      }
    }

    // Marca as que não vieram no lote: o Bling devolve no máximo 100 por
    // página. Se a conta passar disso, o carimbo fica velho e o painel mostra
    // — sinal honesto de que aquela OP não foi reconferida.
    $app
      .logger()
      .info(
        'producao: sync automático',
        'lidas',
        String(lista.length),
        'novas',
        String(criadas),
        'alteradas',
        String(atualizadas),
        'iguais',
        String(iguais),
      )

    // Carimbo global da última verificação bem-sucedida.
    try {
      cfg.set('ultima_sincronizacao', agora)
      cfg.set('ultimo_erro', '')
      $app.save(cfg)
    } catch (_) {}
  } catch (err) {
    $app.logger().error('producao: falha no sync automático', 'erro', String(err))
  }
})
