/// <reference path="../pb_data/types.d.ts" />

/**
 * SINCRONIZAÇÃO DAS ORDENS DE PRODUÇÃO COM O BLING (07/12/2026, ampliada 08/12).
 *
 * Rota: POST /backend/v1/producao/sincronizar — só administrador.
 * Cron:  producao_sync, 07h, 11h, 15h e 19h.
 *
 * O QUE FAZ
 * Lê a lista de ordens do Bling, atualiza o espelho `bling_ops` e completa o
 * DETALHE (modelo, descrição, observações) de até 4 ordens abertas por rodada.
 *
 * O QUE A LISTAGEM TRAZ — E O QUE NÃO TRAZ (corrigido em 08/12/2026)
 * `GET /ordens-producao` traz `dataInicio`, `dataFim`, `dataPrevisaoInicio`,
 * `dataPrevisaoFinal`, `responsavel` e `situacao` — mas NÃO traz `itens` nem
 * `observacoes`. Eu tinha concluído que trazia, e o espelho provou o contrário:
 * 100 de 100 ordens com `qtd_itens = 0` e observação vazia. Esses dois campos
 * só existem no DETALHE (`GET /ordens-producao/{id}`), uma requisição por
 * ordem. Por isso a sincronização continua sendo 1 chamada, e o detalhe é
 * buscado à parte, em lote pequeno e com cache de 6 h.
 *
 * RENOVAÇÃO DE TOKEN: usa a trava `renovando_desde` (2 min) das outras
 * rotinas. O refresh do Bling rotaciona a cada uso; sem a trava, duas rotinas
 * renovando juntas consomem o token uma da outra — foi a causa do
 * "reautorizar todo dia" de 02/12.
 *
 * POR QUE SEPARADO DE producao.js: um erro de sintaxe faz o PocketBase
 * descartar o arquivo inteiro e a rota responder 404 SEM log.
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
      // muda. `completo=1` força tudo, e é o que o botão "Verificar agora" usa.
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
        // Cliente só é sobrescrito quando a listagem trouxe algo: a listagem
        // normalmente manda observação vazia, e sobrescrever apagaria o que o
        // detalhe já havia gravado.
        if (campos.cliente) alvo.set('cliente', campos.cliente)
        alvo.set('prev_inicio', campos.prev_inicio)
        alvo.set('prev_fim', campos.prev_fim)
        alvo.set('ini_real', campos.ini_real)
        alvo.set('fim_real', campos.fim_real)
        alvo.set('sincronizado_em', campos.sincronizado_em)
        $app.save(alvo)
        if (existente) atualizadas++
        else criadas++
      } catch (err) {
        erros.push('OP ' + String(campos.numero) + ': ' + String(err).slice(0, 100))
      }
    }

    /**
     * COMPLETA O DETALHE — modelo, descrição e observações.
     *
     * A listagem não traz esses campos; só o DETALHE traz, e é uma requisição
     * por ordem. Fazer todas aqui estouraria o tempo do cron, então cada
     * rodada completa até 4 ordens abertas. Em 4 rodadas por dia, as que
     * importam ficam completas sem ninguém tocar em nada. Ordem lida nas
     * últimas 6 h não é relida (campo `detalhe_em`).
     */
    let detalhesBuscados = 0
    let comModelo = 0
    try {
      const aEnriquecer = []
      for (let i = 0; i < lista.length && aEnriquecer.length < 4; i++) {
        const o = lista[i] || {}
        const idB = String(o.id || '')
        if (!idB) continue
        const reg = porId[idB]
        if (!reg) continue
        if (reg.getString('fim_real')) continue
        const sit = String(reg.getString('situacao')).toLowerCase()
        if (sit.indexOf('finaliz') >= 0 || sit.indexOf('cancel') >= 0) continue
        const lido = reg.getString('detalhe_em') || ''
        if (lido) {
          const quando = new Date(lido).getTime()
          if (!isNaN(quando) && Date.now() - quando < 6 * 3600 * 1000) continue
        }
        aEnriquecer.push(reg)
      }

      for (let i = 0; i < aEnriquecer.length; i++) {
        const reg = aEnriquecer[i]
        const idBling = reg.getString('bling_id')
        if (!idBling) continue
        const r = $http.send({
          url: BASE + '/ordens-producao/' + encodeURIComponent(idBling),
          method: 'GET',
          headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' },
          timeout: 25,
        })
        if (r.statusCode !== 200) continue
        const det = (r.json && r.json.data) || null
        if (!det) continue

        const itens = det.itens || []
        if (itens.length > 0) {
          const it = itens[0] || {}
          const p = it.produto || {}
          let nome = String(p.nome || '').trim()
          const qt = Number(it.quantidade || 0)
          if (qt > 1) nome = nome + ' (x' + qt + ')'
          reg.set('modelo', nome)
          reg.set('modelo_codigo', String(p.codigo || '').trim())
          reg.set('modelo_descricao', String(p.descricao || '').trim())
          if (nome) comModelo++
        }
        const obsDet = String(det.observacoes || '')
        if (obsDet) {
          reg.set('observacoes', obsDet)
          const posC = obsDet.toLowerCase().indexOf('cliente:')
          if (posC >= 0) {
            let resto = obsDet.slice(posC + 8)
            const quebra = resto.indexOf('\n')
            if (quebra >= 0) resto = resto.slice(0, quebra)
            reg.set('cliente', resto.trim())
          }
        }
        reg.set('qtd_itens', Array.isArray(itens) ? itens.length : 0)
        reg.set('detalhe_em', new Date().toISOString())
        const iniD = String(det.dataInicio || '')
        const fimD = String(det.dataFim || '')
        if (iniD.length >= 10 && iniD.indexOf('0000') !== 0) reg.set('ini_real', iniD.slice(0, 10))
        if (fimD.length >= 10 && fimD.indexOf('0000') !== 0) reg.set('fim_real', fimD.slice(0, 10))

        try {
          $app.save(reg)
          detalhesBuscados++
        } catch (_) {}
      }
    } catch (errDet) {
      $app.logger().warn('producao: falha ao completar detalhe', 'erro', String(errDet))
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
      detalhes_buscados: detalhesBuscados,
      com_modelo: comModelo,
      erros: erros,
      sincronizado_em: agora,
    })
  },
  $apis.requireAuth(),
)

/**
 * CRON — verificação automática 4x ao dia (07h, 11h, 15h e 19h).
 *
 * PEDIDO DO DONO: "Precisaria verificar algumas vezes no dia o bling a etapa de
 * cada ordem de produção, para o Rota nunca ficar atrasado".
 *
 * Roda no mesmo arquivo da rota manual de propósito: rota nova em arquivo novo
 * não estava entrando em produção nesta sessão (404 silencioso), e anexar a um
 * arquivo que já carrega é o caminho que funciona. Se este arquivo quebrar, a
 * rota manual cai junto — o que é um sinal imediato, não um silêncio.
 *
 * Custo por execução: 1 requisição para a lista + até 4 para completar o
 * detalhe de ordens abertas = 5 no pior caso. Em 4 rodadas/dia, ~20 de um teto
 * de 120.000.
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

      // Trava de renovação: quem grava `renovando_desde` primeiro leva a vez.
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
        if (cliente) existente.set('cliente', cliente)
        existente.set('prev_inicio', pIni)
        existente.set('prev_fim', pFim)
        existente.set('ini_real', ini)
        existente.set('fim_real', fim)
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
        novo.set('sincronizado_em', agora)
        try {
          $app.save(novo)
          criadas++
        } catch (_) {}
      }
    }

    /**
     * COMPLETA O DETALHE — modelo, descrição e observações de até 4 ordens
     * abertas por rodada. A listagem não traz esses campos; só o detalhe traz,
     * e é uma requisição por ordem. Ordem lida nas últimas 6 h não é relida.
     */
    let detalhes = 0
    try {
      const fila = []
      for (let i = 0; i < atuais.length && fila.length < 1; i++) {
        const reg = atuais[i]
        if (reg.getString('fim_real')) continue
        const sitTxt = String(reg.getString('situacao')).toLowerCase()
        if (sitTxt.indexOf('finaliz') >= 0 || sitTxt.indexOf('cancel') >= 0) continue
        const lido = reg.getString('detalhe_em') || ''
        if (lido) {
          const quando = new Date(lido).getTime()
          if (!isNaN(quando) && Date.now() - quando < 6 * 3600 * 1000) continue
        }
        fila.push(reg)
      }

      for (let i = 0; i < fila.length; i++) {
        const reg = fila[i]
        const idBling = reg.getString('bling_id')
        if (!idBling) continue
        // NÃO ESPERA AQUI. O JSVM roda hooks numa thread só: um laço de espera
        // congela TODA requisição do sistema enquanto gira. Foi assim que o app
        // "parou" em 08/12. O cron enriquece UMA ordem por rodada e o resto
        // fica para a próxima (são 4 rodadas/dia, mais o botão da tela).
        const r = $http.send({
          url: BASE + '/ordens-producao/' + encodeURIComponent(idBling),
          method: 'GET',
          headers: { Authorization: 'Bearer ' + accessToken, Accept: 'application/json' },
          timeout: 25,
        })
        if (r.statusCode !== 200) continue
        const det = (r.json && r.json.data) || null
        if (!det) continue

        const itens = det.itens || []
        if (itens.length > 0) {
          const it = itens[0] || {}
          const p = it.produto || {}
          let nome = String(p.nome || '').trim()
          const qt = Number(it.quantidade || 0)
          if (qt > 1) nome = nome + ' (x' + qt + ')'
          reg.set('modelo', nome)
          reg.set('modelo_codigo', String(p.codigo || '').trim())
          reg.set('modelo_descricao', String(p.descricao || '').trim())
        }
        const obsDet = String(det.observacoes || '')
        if (obsDet) {
          reg.set('observacoes', obsDet)
          const posC = obsDet.toLowerCase().indexOf('cliente:')
          if (posC >= 0) {
            let resto = obsDet.slice(posC + 8)
            const quebra = resto.indexOf('\n')
            if (quebra >= 0) resto = resto.slice(0, quebra)
            reg.set('cliente', resto.trim())
          }
        }
        reg.set('qtd_itens', Array.isArray(itens) ? itens.length : 0)
        reg.set('detalhe_em', new Date().toISOString())
        const iniD = String(det.dataInicio || '')
        const fimD = String(det.dataFim || '')
        if (iniD.length >= 10 && iniD.indexOf('0000') !== 0) reg.set('ini_real', iniD.slice(0, 10))
        if (fimD.length >= 10 && fimD.indexOf('0000') !== 0) reg.set('fim_real', fimD.slice(0, 10))

        try {
          $app.save(reg)
          detalhes++
        } catch (_) {}
      }
    } catch (errDet) {
      $app.logger().warn('producao: falha ao completar detalhe', 'erro', String(errDet))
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
        'detalhes',
        String(detalhes),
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
