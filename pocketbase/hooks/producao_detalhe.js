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
 * ⚠ O QUE EU APRENDI DA PIOR FORMA (08/12/2026)
 * A primeira versão ESPERAVA entre as chamadas com um laço `while (Date.now())`
 * — porque o JSVM não tem `$sleep`. Isso é espera BLOQUEANTE: o motor roda os
 * hooks numa thread só, então enquanto este laço gira, TODA outra requisição do
 * sistema (login, OS, clientes) fica parada na fila. Doze ordens davam ~5 s de
 * sistema congelado, e numa chamada do cron isso se repetia sozinho.
 * Sintoma para o usuário: "o sistema parou de funcionar".
 *
 * REGRA QUE FICA: hook NUNCA espera. Se o Bling não pode ser chamado agora, a
 * ordem fica para a próxima rodada. É a mesma razão pela qual o teto de lote
 * existe.
 *
 * COMO FUNCIONA AGORA
 * - Busca o detalhe de UMA ordem por chamada (a que está há mais tempo sem
 *   detalhe). A tela pede a próxima assim que a anterior responde, então o
 *   preenchimento flui sem ninguém esperar e sem estourar o limite de 3 req/s.
 * - `lote=1` (padrão) é o modo seguro. O cron usa o mesmo caminho.
 * - Cache de 6 h por ordem (`detalhe_em`): não relê o que já está em dia.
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
    // UMA ordem por chamada. O parâmetro é aceito por compatibilidade, mas o
    // teto é 3 — acima disso o tempo de resposta cresce e a tela fica pior.
    const teto = Math.min(Number(q.get('lote') || q.get('limite') || 1) || 1, 3)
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

    // ---------- quem ainda não tem detalhe ----------
    let registros = []
    try {
      registros = $app.findRecordsByFilter('bling_ops', 'id != ""', '-id', 500, 0)
    } catch (_) {
      registros = []
    }

    const agoraMs = Date.now()
    const fila = []
    let falta = 0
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
      falta++
      fila.push(r)
    }

    if (fila.length === 0) {
      return e.json(200, {
        ok: true,
        buscadas: 0,
        com_modelo: 0,
        com_observacao: 0,
        ainda_sem_detalhe: 0,
        concluido: true,
      })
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
    let ultimoErro = ''
    let pausar = false

    for (let i = 0; i < alvo.length; i++) {
      if (pausar) break
      const reg = alvo[i]
      const idBling = reg.getString('bling_id')
      if (!idBling) continue

      let r = null
      try {
        r = $http.send({
          url: BASE + '/ordens-producao/' + encodeURIComponent(idBling),
          method: 'GET',
          headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' },
          timeout: 20,
        })
      } catch (err) {
        ultimoErro = 'OP ' + String(reg.get('numero')) + ': ' + String(err).slice(0, 60)
        continue
      }

      if (r.statusCode === 401) {
        return e.json(401, { error: 'O Bling recusou o token. Reautorize em Configurações.' })
      }
      // 429 = cota momentânea. NÃO insiste (insistir é o que trava): devolve e
      // a próxima chamada tenta de novo daqui a pouco.
      if (r.statusCode === 429) {
        ultimoErro = 'O Bling pediu para esperar (429). Tente de novo em instantes.'
        pausar = true
        break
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

    return e.json(200, {
      ok: true,
      buscadas: buscadas,
      com_modelo: comModelo,
      com_observacao: comObs,
      ainda_sem_detalhe: Math.max(0, falta - buscadas),
      concluido: falta - buscadas <= 0,
      ultimo_erro: ultimoErro,
    })
  },
  $apis.requireAuth(),
)
