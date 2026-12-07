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
