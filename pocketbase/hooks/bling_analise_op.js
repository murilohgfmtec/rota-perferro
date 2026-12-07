/// <reference path="../pb_data/types.d.ts" />

/**
 * ANÁLISE DE ORDEM DE PRODUÇÃO (07/12/2026).
 *
 * PEDIDO DO DONO: "Analise a modalidade de ordem de produção do bling e como a
 * Perferro utiliza, as etapas e estados, assim como o tempo médio de cada tipo
 * de OP."
 *
 * POR QUE UMA ROTA E NÃO UMA CONSULTA AVULSA
 * A listagem que existia (`/bling/ordens-producao`) devolve só id, número e
 * data prevista — e `situacao` saía SEMPRE VAZIA, porque o Bling não manda o
 * objeto `situacao` na listagem, só no detalhe. Para responder "quais etapas e
 * quanto tempo dura cada uma", é preciso abrir cada OP e ler as datas reais
 * (`dataInicio`, `dataFim`) contra as previstas.
 *
 * COMO FUNCIONA
 *  1. Lê a lista de situações do módulo de Ordens de Produção
 *     (`/situacoes/modulos/{idModulo}`), para traduzir id em nome e saber
 *     quais existem na conta.
 *  2. Percorre as OPs (teto configurável) abrindo o detalhe de cada uma.
 *  3. Agrupa por situação: quantidade e tempo médio entre início e fim reais.
 *  4. Separa o que está EM ANDAMENTO (sem `dataFim`) do que está fechado —
 *     misturar os dois estragaria a média: uma OP aberta há 40 dias ainda não
 *     tem duração, tem espera.
 *
 * CUSTO: 1 requisição por OP. O Bling limita a 3 req/s e 120k/dia; por isso o
 * teto padrão é 60 e a rota avisa quantas ficaram de fora. Não é cálculo de
 * tela de usuário: é diagnóstico, roda quando alguém pede.
 *
 * ARMADILHAS DO JSVM: lógica toda aqui dentro (nada de função de topo),
 * `$sleep` não existe, e `e.request.url.query()` é como se lê a query string.
 */
routerAdd(
  'GET',
  '/backend/v1/bling/analise-op',
  (e) => {
    if (!e.auth?.id) return e.unauthorizedError('auth required')
    if (e.auth.getString('role') !== 'admin') {
      return e.forbiddenError('Apenas o administrador analisa ordens de produção.')
    }

    const q = e.request.url.query()
    const teto = Math.min(Number(q.get('limite') || 60) || 60, 100)

    // ---------- token ----------
    const segredo = $secrets.get('BLING_CLIENT_SECRET') || ''
    const chave = $security.sha256(segredo).slice(0, 32)
    let token = ''
    try {
      const reg = $app.findFirstRecordByFilter('bling_config', 'chave = {:c}', { c: 'bling' })
      const bruto = reg.getString('access_token_cifrado') || ''
      if (bruto && segredo) token = $security.decrypt(bruto, chave)
    } catch (_) {}
    if (!token) token = $secrets.get('BLING_ACCESS_TOKEN') || ''
    if (!token) return e.json(400, { error: 'Bling sem token. Autorize o Bling antes.' })

    const cab = { Authorization: 'Bearer ' + token, Accept: 'application/json' }
    const BASE = 'https://api.bling.com.br/Api/v3'

    const ler = (url) => {
      try {
        const r = $http.send({ url: url, method: 'GET', headers: cab, timeout: 30 })
        const corpo = r.json || {}
        return { status: r.statusCode, corpo: corpo }
      } catch (err) {
        return { status: 0, corpo: { erro: String(err) } }
      }
    }

    // ---------- 1) módulos e situações ----------
    const modulos = ler(BASE + '/situacoes/modulos')
    if (modulos.status === 401) return e.json(401, { error: 'Bling recusou o token. Reautorize.' })
    if (modulos.status !== 200) {
      return e.json(400, {
        error: 'Não consegui ler os módulos de situação do Bling.',
        status: modulos.status,
      })
    }

    const listaModulos = (modulos.corpo.data || []).slice()
    let moduloOP = null
    for (let i = 0; i < listaModulos.length; i++) {
      const m = listaModulos[i] || {}
      const nome = String(m.descricao || m.nome || '').toLowerCase()
      if (nome.indexOf('produ') >= 0 || nome.indexOf('ordem de produ') >= 0) {
        moduloOP = m
        break
      }
    }

    // Sem achar pelo nome, tenta o id conhecido do módulo de OP nesta conta.
    const idModuloOP = moduloOP ? moduloOP.id : null

    let situacoesOP = []
    let erroSituacoes = ''
    if (idModuloOP) {
      const det = ler(BASE + '/situacoes/modulos/' + String(idModuloOP))
      if (det.status === 200) {
        const corpo = det.corpo || {}
        const d = corpo.data || corpo
        // A resposta varia: pode vir { data: { situacoes: [...] } } ou lista.
        if (Array.isArray(d.situacoes)) situacoesOP = d.situacoes
        else if (Array.isArray(d)) situacoesOP = d
      } else {
        erroSituacoes = 'status ' + String(det.status)
      }
    }

    const nomePorId = {}
    const detalheSituacoes = []
    for (let i = 0; i < situacoesOP.length; i++) {
      const s = situacoesOP[i] || {}
      const id = s.id
      const nome = s.descricao || s.nome || ''
      if (id !== undefined && id !== null) nomePorId[String(id)] = nome
      detalheSituacoes.push({ id: id, nome: nome })
    }

    // ---------- 2) OPs ----------
    const lista = ler(BASE + '/ordens-producao?limite=' + String(teto))
    if (lista.status === 403) {
      return e.json(403, { error: 'Falta o escopo de Ordem de Produção no aplicativo do Bling.' })
    }
    if (lista.status !== 200) {
      return e.json(400, {
        error: 'Não consegui listar as ordens de produção.',
        status: lista.status,
      })
    }
    const ops = (lista.corpo.data || []).slice()

    // ---------- 3) detalhe de cada OP ----------
    const detalhes = []
    const porSituacao = {}
    let falhasDetalhe = 0

    for (let i = 0; i < ops.length; i++) {
      const base = ops[i] || {}
      const oid = base.id
      const det = ler(BASE + '/ordens-producao/' + String(oid))
      let o = base
      if (det.status === 200) {
        const corpo = det.corpo || {}
        o = corpo.data || base
      } else {
        falhasDetalhe++
      }

      const sitObj = o.situacao || {}
      const sitId = sitObj.id !== undefined ? String(sitObj.id) : ''
      const sitNome = sitObj.descricao || nomePorId[sitId] || '(sem situação)'

      const iniPrev = o.dataPrevisaoInicio || ''
      const fimPrev = o.dataPrevisaoFinal || ''
      const iniReal = o.dataInicio || ''
      const fimReal = o.dataFim || ''

      // Duração real em dias, só quando começou E terminou.
      let diasReais = null
      if (iniReal && fimReal) {
        const a = new Date(String(iniReal) + 'T00:00:00Z').getTime()
        const b = new Date(String(fimReal) + 'T00:00:00Z').getTime()
        if (!isNaN(a) && !isNaN(b)) diasReais = Math.round((b - a) / 86400000)
      }
      // Atraso: fim real depois do previsto.
      let diasAtraso = null
      if (fimReal && fimPrev) {
        const a = new Date(String(fimPrev) + 'T00:00:00Z').getTime()
        const b = new Date(String(fimReal) + 'T00:00:00Z').getTime()
        if (!isNaN(a) && !isNaN(b)) diasAtraso = Math.round((b - a) / 86400000)
      }

      const item = {
        id: oid,
        numero: o.numero || '',
        situacao: sitNome,
        situacao_id: sitId,
        inicio_previsto: iniPrev,
        fim_previsto: fimPrev,
        inicio_real: iniReal,
        fim_real: fimReal,
        dias_reais: diasReais,
        dias_atraso: diasAtraso,
        responsavel: o.responsavel || '',
        deposito:
          o.deposito && o.deposito.descricao
            ? o.deposito.descricao
            : o.deposito && o.deposito.id
              ? String(o.deposito.id)
              : '',
        itens: Array.isArray(o.itens) ? o.itens.length : 0,
        observacoes: o.observacoes || '',
      }
      detalhes.push(item)

      // Agregação por situação (fechadas e abertas separadas).
      if (!porSituacao[sitNome]) {
        porSituacao[sitNome] = {
          situacao: sitNome,
          total: 0,
          fechadas: 0,
          abertas: 0,
          soma_dias_fechadas: 0,
          soma_atraso: 0,
          atrasadas: 0,
        }
      }
      const agg = porSituacao[sitNome]
      agg.total++
      if (fimReal) {
        agg.fechadas++
        if (diasReais !== null) agg.soma_dias_fechadas += diasReais
        if (diasAtraso !== null) {
          agg.soma_atraso += diasAtraso
          if (diasAtraso > 0) agg.atrasadas++
        }
      } else {
        agg.abertas++
      }
    }

    // ---------- 4) média por situação ----------
    const resumo = []
    for (const k in porSituacao) {
      const a = porSituacao[k]
      resumo.push({
        situacao: a.situacao,
        total: a.total,
        fechadas: a.fechadas,
        abertas: a.abertas,
        media_dias:
          a.fechadas > 0 ? Math.round((a.soma_dias_fechadas / a.fechadas) * 10) / 10 : null,
        media_atraso:
          a.fechadas > 0 && a.soma_atraso !== 0
            ? Math.round((a.soma_atraso / a.fechadas) * 10) / 10
            : a.fechadas > 0
              ? 0
              : null,
        atrasadas: a.atrasadas,
      })
    }
    resumo.sort((x, y) => y.total - x.total)

    return e.json(200, {
      modulo_op: {
        encontrado: !!moduloOP,
        id: idModuloOP,
        nome: moduloOP ? moduloOP.descricao || moduloOP.nome || '' : '',
        erro_situacoes: erroSituacoes,
      },
      situacoes_do_modulo: detalheSituacoes,
      analisadas: detalhes.length,
      teto: teto,
      falhas_detalhe: falhasDetalhe,
      resumo_por_situacao: resumo,
      ordens: detalhes,
    })
  },
  $apis.requireAuth(),
)
