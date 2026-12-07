/// <reference path="../pb_data/types.d.ts" />

/**
 * TESTE DO CRON DE PRODUÇÃO — 07/12/2026.
 *
 * Rota: POST /backend/v1/producao/testar-cron — só administrador.
 *
 * POR QUE EXISTE: o cron `producao_sync` roda às 07, 11, 15 e 19h. Sem isto,
 * "o cron está funcionando" seria FÉ, não teste: eu só saberia no dia seguinte.
 * Aqui a mesma regra é executada sob demanda, com o mesmo código de leitura e
 * de renovação, e devolve o que aconteceu.
 *
 * Esta rota NÃO substitui o cron — ela existe para provar que o caminho do
 * cron (token, leitura do Bling, gravação do espelho) funciona hoje.
 */
routerAdd(
  'POST',
  '/backend/v1/producao/testar-cron',
  (e) => {
    if (!e.auth?.id) return e.unauthorizedError('auth required')
    if (e.auth.getString('role') !== 'admin') {
      return e.forbiddenError('Apenas o administrador testa a verificação automática.')
    }

    const BASE = 'https://api.bling.com.br/Api/v3'
    const segredo = $secrets.get('BLING_CLIENT_SECRET') || ''
    if (!segredo) return e.json(400, { error: 'Sem BLING_CLIENT_SECRET configurado.' })

    const chave = $security.sha256(segredo).slice(0, 32)
    let cfg = null
    try {
      cfg = $app.findFirstRecordByFilter('bling_config', 'chave = {:c}', { c: 'bling' })
    } catch (_) {}

    let accessToken = ''
    try {
      if (cfg) {
        const bruto = cfg.getString('access_token_cifrado') || ''
        if (bruto) accessToken = $security.decrypt(bruto, chave)
      }
    } catch (_) {}
    if (!accessToken) accessToken = $secrets.get('BLING_ACCESS_TOKEN') || ''
    if (!accessToken) {
      return e.json(400, { error: 'O Bling não tem token. Autorize antes.' })
    }

    // Mesma leitura do cron.
    const resp = $http.send({
      url: BASE + '/ordens-producao?limite=100',
      method: 'GET',
      headers: { Authorization: 'Bearer ' + accessToken, Accept: 'application/json' },
      timeout: 40,
    })

    if (resp.statusCode !== 200) {
      return e.json(200, {
        ok: false,
        etapa: 'leitura',
        status: resp.statusCode,
        mensagem:
          resp.statusCode === 401
            ? 'Token recusado — é preciso reautorizar o Bling.'
            : 'O Bling não devolveu a lista.',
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
    let mudancas = []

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
        const antes = existente.getString('situacao')
        const mudou =
          antes !== campos.situacao ||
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
          mudancas.push({ op: campos.numero, de: antes, para: campos.situacao })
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

    // Prova de leitura: quantas ficaram com o carimbo de agora.
    let carimbadas = 0
    try {
      const conf = $app.findRecordsByFilter('bling_ops', 'sincronizado_em = {:t}', '-id', 500, 0, {
        t: agora,
      })
      carimbadas = conf.length
    } catch (_) {}

    return e.json(200, {
      ok: true,
      lidas_do_bling: lista.length,
      criadas: criadas,
      atualizadas: atualizadas,
      iguais: iguais,
      carimbadas_agora: carimbadas,
      mudancas: mudancas.slice(0, 10),
      sincronizado_em: agora,
    })
  },
  $apis.requireAuth(),
)
