/// <reference path="../pb_data/types.d.ts" />

/**
 * DETALHE DA OP — modelo, descrição e observações (08/12/2026).
 *
 * PEDIDO DO DONO: "Gostaria que tivesse mais informações sobre a OP, como o
 * modelo, descrição e observações".
 *
 * O PROBLEMA, MEDIDO
 * A LISTAGEM do Bling (`GET /ordens-producao`) não devolve `itens` nem
 * `observacoes` — conferido no espelho: 100 de 100 com `qtd_itens = 0` e
 * observação vazia. Esses dados só existem no DETALHE
 * (`GET /ordens-producao/{id}`), uma requisição por ordem.
 *
 * O 429 QUE EU TOMEI (08/12/2026)
 * Na primeira versão eu disparei as chamadas em sequência imediata e o Bling
 * respondeu 429 em metade delas: a conta tem teto de 3 requisições por SEGUNDO.
 * Corrigido aqui com intervalo mínimo de 400 ms entre chamadas (≈2,5/s) e, se
 * ainda vier 429, uma pausa de 1,2 s e uma nova tentativa. Ao segundo 429
 * seguido, PARA — insistir queima a cota e não traz dado.
 *
 * CACHE: ordem lida nas últimas 6 h não é relida (`detalhe_em`). Só ordens
 * abertas e em execução entram na fila; finalizada não muda mais.
 */
routerAdd(
  'POST',
  '/backend/v1/producao/detalhes',
  (e) => {
    if (!e.auth?.id) return e.unauthorizedError('auth required')
    if (e.auth.getString('role') !== 'admin') {
      return e.forbiddenError('Apenas o administrador busca detalhes da produção.')
    }

    const q = e.request.url.query()
    const teto = Math.min(Number(q.get('limite') || 8) || 8, 20)
    const validade = (Number(q.get('horas') || 6) || 6) * 3600 * 1000

    const BASE = 'https://api.bling.com.br/Api/v3'
    const segredo = $secrets.get('BLING_CLIENT_SECRET') || ''
    const chave = $security.sha256(segredo).slice(0, 32)

    let token = ''
    try {
      const reg = $app.findFirstRecordByFilter('bling_config', 'chave = {:c}', { c: 'bling' })
      const bruto = reg.getString('access_token_cifrado') || ''
      if (bruto && segredo) token = $security.decrypt(bruto, chave)
    } catch (_) {}
    if (!token) token = $secrets.get('BLING_ACCESS_TOKEN') || ''
    if (!token) return e.json(400, { error: 'O Bling não está autorizado no Rota.' })

    // ---------- fila: o que ainda não tem detalhe ----------
    let registros = []
    try {
      registros = $app.findRecordsByFilter('bling_ops', 'id != ""', '-id', 500, 0)
    } catch (_) {
      registros = []
    }

    const agoraMs = Date.now()
    const fila = []
    for (let i = 0; i < registros.length; i++) {
      const r = registros[i]
      if (r.getString('fim_real')) continue
      const sit = String(r.getString('situacao')).toLowerCase()
      if (sit.indexOf('finaliz') >= 0 || sit.indexOf('cancel') >= 0) continue

      const lido = r.getString('detalhe_em') || ''
      if (lido) {
        const quando = new Date(lido).getTime()
        if (!isNaN(quando) && agoraMs - quando < validade) continue
      }
      fila.push(r)
    }

    // Aberta e em execução primeiro: é o que o dono olha para decidir o dia.
    fila.sort(function (a, b) {
      const sa = String(a.getString('situacao')).toLowerCase()
      const sb = String(b.getString('situacao')).toLowerCase()
      const ea = sa.indexOf('produ') >= 0 || sa.indexOf('execu') >= 0 ? 0 : 1
      const eb = sb.indexOf('produ') >= 0 || sb.indexOf('execu') >= 0 ? 0 : 1
      return ea - eb
    })

    const alvo = fila.slice(0, teto)

    let buscadas = 0
    let comModelo = 0
    let comObs = 0
    let pausas = 0
    let ultimoErro = ''
    const ultimaChamada = { t: 0 }

    for (let i = 0; i < alvo.length; i++) {
      const reg = alvo[i]
      const idBling = reg.getString('bling_id')
      if (!idBling) continue

      // Teto de 3 req/s da conta. 400 ms entre chamadas = 2,5/s, com folga.
      const desde = Date.now() - ultimaChamada.t
      if (desde < 400) {
        const espera = 400 - desde
        const fim = Date.now() + espera
        while (Date.now() < fim) {
          // JSVM não tem $sleep: o laço é o relógio.
        }
      }

      let r = null
      try {
        r = $http.send({
          url: BASE + '/ordens-producao/' + encodeURIComponent(idBling),
          method: 'GET',
          headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' },
          timeout: 25,
        })
      } catch (err) {
        ultimoErro = 'OP ' + String(reg.get('numero')) + ': ' + String(err).slice(0, 60)
        continue
      }
      ultimaChamada.t = Date.now()

      if (r.statusCode === 401) {
        return e.json(401, { error: 'O Bling recusou o token. Reautorize em Configurações.' })
      }

      // 429 = estourei a cota momentânea. Uma pausa e uma nova tentativa; ao
      // segundo seguido, paro — insistir queima cota e não traz dado.
      if (r.statusCode === 429) {
        if (pausas >= 1) {
          ultimoErro = 'Limite do Bling atingido (429). Tente de novo em alguns minutos.'
          break
        }
        pausas++
        const fimEspera = Date.now() + 1300
        while (Date.now() < fimEspera) {}
        try {
          r = $http.send({
            url: BASE + '/ordens-producao/' + encodeURIComponent(idBling),
            method: 'GET',
            headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' },
            timeout: 25,
          })
        } catch (_) {
          continue
        }
        ultimaChamada.t = Date.now()
        if (r.statusCode === 429) {
          ultimoErro = 'Limite do Bling atingido (429). Tente de novo em alguns minutos.'
          break
        }
      }

      if (!r || r.statusCode !== 200) {
        ultimoErro = 'OP ' + String(reg.get('numero')) + ': status ' + (r ? r.statusCode : 0)
        continue
      }

      const det = (r.json && r.json.data) || null
      if (!det) continue
      buscadas++

      // ---- modelo / código / descrição ----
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

      // ---- observações + cliente que vem dentro delas ----
      const obs = String(det.observacoes || '')
      if (obs) {
        reg.set('observacoes', obs)
        comObs++
        const posC = obs.toLowerCase().indexOf('cliente:')
        if (posC >= 0) {
          let resto = obs.slice(posC + 8)
          const quebra = resto.indexOf('\n')
          if (quebra >= 0) resto = resto.slice(0, quebra)
          const nomeCliente = resto.trim()
          if (nomeCliente) reg.set('cliente', nomeCliente)
        }
      }

      reg.set('qtd_itens', Array.isArray(itens) ? itens.length : 0)
      reg.set('detalhe_em', new Date().toISOString())
      const ini = String(det.dataInicio || '')
      const fim2 = String(det.dataFim || '')
      if (ini.length >= 10 && ini.indexOf('0000') !== 0) reg.set('ini_real', ini.slice(0, 10))
      if (fim2.length >= 10 && fim2.indexOf('0000') !== 0) reg.set('fim_real', fim2.slice(0, 10))

      try {
        $app.save(reg)
      } catch (err) {
        ultimoErro = 'gravar OP ' + String(reg.get('numero')) + ': ' + String(err).slice(0, 60)
      }
    }

    let restantes = 0
    try {
      const conf = $app.findRecordsByFilter('bling_ops', 'detalhe_em = ""', '-id', 500, 0)
      restantes = conf.length
    } catch (_) {}

    return e.json(200, {
      ok: true,
      na_fila: fila.length,
      tentadas: alvo.length,
      buscadas: buscadas,
      com_modelo: comModelo,
      com_observacao: comObs,
      ainda_sem_detalhe: restantes,
      pausas_429: pausas,
      ultimo_erro: ultimoErro,
      detalhe_em: new Date().toISOString(),
    })
  },
  $apis.requireAuth(),
)
