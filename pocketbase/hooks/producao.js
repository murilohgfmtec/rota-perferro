/// <reference path="../pb_data/types.d.ts" />

/**
 * ORDENS DE PRODUÇÃO NO ROTA (07/12/2026).
 *
 * PEDIDO DO DONO: painel simples de OP no calendário, junto das OS e das
 * atividades comerciais, mostrando as abertas, as em execução com o nome do
 * colaborador responsável, e as finalizadas. Só administrador vê.
 *
 * DUAS ROTAS, DOIS MOMENTOS
 *  - POST /backend/v1/producao/sincronizar: vai ao Bling, atualiza o espelho
 *    (`bling_ops`) e devolve o que mudou. Roda quando a tela abre e quando
 *    alguém aperta "Atualizar". Não é cron: 1 chamada por OP aberto custa cota,
 *    e o dono não precisa de segundo-a-segundo.
 *  - GET /backend/v1/producao/ops: lê o espelho. É o que o calendário consome;
 *    responde em milissegundos e não depende do Bling estar de pé.
 *
 * POR QUE SÓ A OP ABERTA É RELIDA NO BLING
 * Uma OP finalizada não muda mais. Reler as 100 a cada abertura gastaria ~100
 * requisições (33 s no limite de 3/s) para receber sempre a mesma resposta.
 * Então: finalizada e cancelada ficam no cache até nova sincronização completa;
 * só as abertas e em produção são relidas. `?completo=1` força tudo e é o que
 * o botão "Atualizar tudo" usa quando o administrador desconfia do cache.
 *
 * ARMADILHAS DO JSVM APLICADAS: lógica toda dentro do callback (função de topo
 * não é visível), `$sleep` não existe, campo json nunca com get(), e sort
 * inválido vira erro — por isso a ordenação é feita em memória.
 */

// Traduz a situação crua do Bling para os três grupos que o painel usa.
// Fica repetido nas duas rotas de propósito: o JSVM isola cada arquivo, e uma
// função de topo aqui não é visível dentro do callback.
routerAdd(
  'POST',
  '/backend/v1/producao/sincronizar',
  (e) => {
    if (!e.auth?.id) return e.unauthorizedError('auth required')
    if (e.auth.getString('role') !== 'admin') {
      return e.forbiddenError('Apenas o administrador vê as ordens de produção.')
    }

    const q = e.request.url.query()
    const completo = q.get('completo') === '1'
    // Teto de segurança: cada OP é uma requisição ao Bling (3/s). 60 já dá 20 s.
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
    if (!token) {
      return e.json(400, {
        error: 'O Bling não está autorizado no Rota.',
        dica: 'Abra Configurações → Bling e autorize antes de sincronizar.',
      })
    }

    const cab = { Authorization: 'Bearer ' + token, Accept: 'application/json' }
    const BASE = 'https://api.bling.com.br/Api/v3'

    // ---------- o que já está no espelho ----------
    // `findRecordsByFilter` com filtro vazio devolve lista vazia FALSA — por
    // isso 'id != ""'.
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

    // ---------- lista do Bling ----------
    let respostaLista = null
    try {
      respostaLista = $http.send({
        url: BASE + '/ordens-producao?limite=' + String(teto),
        method: 'GET',
        headers: cab,
        timeout: 40,
      })
    } catch (err) {
      return e.json(502, { error: 'Não consegui falar com o Bling.', detalhe: String(err) })
    }

    if (respostaLista.statusCode === 401) {
      return e.json(401, { error: 'O Bling recusou o token. Reautorize em Configurações → Bling.' })
    }
    if (respostaLista.statusCode === 403) {
      return e.json(403, { error: 'Falta o escopo de Ordem de Produção no aplicativo do Bling.' })
    }
    if (respostaLista.statusCode === 429) {
      return e.json(429, {
        error: 'Limite de requisições do Bling atingido. Tente em alguns minutos.',
      })
    }
    if (respostaLista.statusCode !== 200) {
      return e.json(400, {
        error: 'O Bling não devolveu a lista de ordens.',
        status: respostaLista.statusCode,
      })
    }

    const corpoLista = respostaLista.json || {}
    const lista = corpoLista.data || []

    /**
     * A LISTAGEM JÁ TRAZ TUDO O QUE O PAINEL PRECISA.
     * Descoberto na análise de 07/12/2026: `dataInicio`, `dataFim`,
     * `dataPrevisaoInicio`, `dataPrevisaoFinal`, `responsavel`, `situacao` e
     * `itens` vêm na própria lista. O endpoint antigo do projeto só não
     * repassava. Isso significa ZERO requisição extra por OP — a sincronização
     * passa a ser uma chamada só, não sessenta.
     */
    const agora = new Date().toISOString()
    const normalizaData = function (v) {
      const s = String(v || '')
      if (!s || s === '0000-00-00') return ''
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

      // Se não é sincronização completa e a OP já está fechada no espelho,
      // não gasta requisição nem reescreve: finalizada não muda.
      const existente = porId[idBling]
      const situacaoAtual = existente ? existente.getString('situacao') : ''
      const fechada =
        situacaoAtual &&
        (situacaoAtual.toLowerCase().indexOf('finaliz') >= 0 ||
          situacaoAtual.toLowerCase().indexOf('cancel') >= 0)
      if (!completo && existente && fechada) {
        inalteradas++
        continue
      }

      const sit = o.situacao || {}
      const obs = o.observacoes || ''
      // Cliente a partir das observações: o padrão que a Perferro usa é
      // "CLIENTE: NOME" na primeira linha, às vezes "numero de serie: X".
      let cliente = ''
      const m = obs.match(/CLIENTE\s*:\s*(.+)/i)
      if (m && m[1]) {
        cliente = m[1].split('\n')[0].trim()
      }
      let serie = ''
      const ms = obs.match(/s[eé]rie\s*:\s*([A-Za-z0-9\-]+)/i)
      if (ms && ms[1]) serie = ms[1].trim()

      const campos = {
        bling_id: idBling,
        numero: Number(o.numero || 0) || 0,
        situacao: sit.descricao || sit.nome || '',
        situacao_id: sit.id !== undefined && sit.id !== null ? String(sit.id) : '',
        responsavel: String(o.responsavel || '').trim(),
        cliente: cliente,
        prev_inicio: normalizaData(o.dataPrevisaoInicio),
        prev_fim: normalizaData(o.dataPrevisaoFinal),
        ini_real: normalizaData(o.dataInicio),
        fim_real: normalizaData(o.dataFim),
        observacoes: obs,
        qtd_itens: Array.isArray(o.itens) ? o.itens.length : 0,
        sincronizado_em: agora,
      }

      try {
        if (existente) {
          existente.set('bling_id', campos.bling_id)
          existente.set('numero', campos.numero)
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
          existente.set('sincronizado_em', campos.sincronizado_em)
          $app.save(existente)
          atualizadas++
        } else {
          const col = $app.findCollectionByNameOrId('bling_ops')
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
          novo.set('sincronizado_em', campos.sincronizado_em)
          $app.save(novo)
          criadas++
        }
      } catch (err) {
        erros.push('OP ' + String(campos.numero) + ': ' + String(err).slice(0, 120))
      }
    }

    // ---------- limpeza: OP apagada no Bling não fica fantasma no calendário
    // Só faz sentido na sincronização completa, que é a que viu a lista toda.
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

routerAdd(
  'GET',
  '/backend/v1/producao/ops',
  (e) => {
    if (!e.auth?.id) return e.unauthorizedError('auth required')
    if (e.auth.getString('role') !== 'admin') {
      return e.forbiddenError('Apenas o administrador vê as ordens de produção.')
    }

    const q = e.request.url.query()
    const de = q.get('de') || ''
    const ate = q.get('ate') || ''

    let regs = []
    try {
      regs = $app.findRecordsByFilter('bling_ops', 'id != ""', '-id', 500, 0)
    } catch (_) {
      regs = []
    }

    const normalizaData = function (v) {
      const s = String(v || '')
      if (!s || s === '0000-00-00') return ''
      return s.slice(0, 10)
    }
    // Classificação em três grupos — é o que o pedido nomeia: aberta, em
    // execução e finalizada. Qualquer outra coisa (cancelada, pausada) cai em
    // "outra" e NÃO aparece no painel por padrão, para não poluir.
    const grupoDe = function (situacao, iniReal, fimReal) {
      const s = String(situacao || '').toLowerCase()
      if (fimReal) return 'finalizada'
      if (s.indexOf('cancel') >= 0) return 'cancelada'
      if (s.indexOf('finaliz') >= 0) return 'finalizada'
      // "Em produção", "Em execução", "Fabricação da caixa", "Montagem",
      // "Acabamento" — tudo que significa que a fábrica mexeu.
      if (
        iniReal ||
        s.indexOf('produ') >= 0 ||
        s.indexOf('execu') >= 0 ||
        s.indexOf('fabric') >= 0 ||
        s.indexOf('montag') >= 0 ||
        s.indexOf('acabamento') >= 0
      ) {
        return 'execucao'
      }
      if (s.indexOf('paus') >= 0) return 'pausada'
      return 'aberta'
    }

    const ops = []
    for (let i = 0; i < regs.length; i++) {
      const r = regs[i]
      const grupo = grupoDe(
        r.getString('situacao'),
        r.getString('ini_real'),
        r.getString('fim_real'),
      )
      const op = {
        id: r.id,
        bling_id: r.getString('bling_id'),
        numero: r.get('numero') || 0,
        situacao: r.getString('situacao'),
        grupo: grupo,
        responsavel: r.getString('responsavel'),
        cliente: r.getString('cliente'),
        prev_inicio: normalizaData(r.getString('prev_inicio')),
        prev_fim: normalizaData(r.getString('prev_fim')),
        ini_real: normalizaData(r.getString('ini_real')),
        fim_real: normalizaData(r.getString('fim_real')),
        qtd_itens: r.get('qtd_itens') || 0,
        observacoes: r.getString('observacoes'),
        sincronizado_em: r.getString('sincronizado_em'),
      }

      // A "data no calendário" é a que faz sentido para cada estágio:
      //  - finalizada: o dia em que terminou (é o que o dono quer ver no mês);
      //  - em execução: o dia em que começou;
      //  - aberta: o início PREVISTO (senão não existiria data para desenhar).
      // Sem isso, uma OP aberta não apareceria em nenhum quadradinho.
      let dataCal = ''
      if (grupo === 'finalizada') dataCal = op.fim_real || op.prev_fim
      else if (grupo === 'execucao') dataCal = op.ini_real || op.prev_inicio
      else dataCal = op.prev_inicio || op.prev_fim
      op.data = dataCal

      // Filtro de período da tela (a grade mostra dias vizinhos também).
      if (de && ate) {
        // Mantém se QUALQUER data da OP cair no período: uma OP que começou
        // semana passada e termina hoje precisa aparecer hoje.
        const datas = [op.ini_real, op.fim_real, op.prev_inicio, op.prev_fim]
        let dentro = false
        for (let k = 0; k < datas.length; k++) {
          const d = datas[k]
          if (d && d >= de && d <= ate) dentro = true
        }
        if (!dentro) continue
      }

      ops.push(op)
    }

    // Ordenação em memória: o sort do PocketBase não aceita campo calculado.
    ops.sort(function (a, b) {
      const da = a.data || '9999-99-99'
      const db = b.data || '9999-99-99'
      if (da !== db) return da < db ? -1 : 1
      return (a.numero || 0) - (b.numero || 0)
    })

    // Contagem por grupo — o painel mostra o resumo sem recalcular.
    let abertas = 0
    let execucao = 0
    let finalizadas = 0
    let pausadas = 0
    let canceladas = 0
    for (let i = 0; i < ops.length; i++) {
      const g = ops[i].grupo
      if (g === 'aberta') abertas++
      else if (g === 'execucao') execucao++
      else if (g === 'finalizada') finalizadas++
      else if (g === 'pausada') pausadas++
      else if (g === 'cancelada') canceladas++
    }

    let ultimaSync = ''
    if (regs.length) {
      ultimaSync = regs[0].getString('sincronizado_em') || ''
    }

    return e.json(200, {
      total: ops.length,
      resumo: {
        abertas: abertas,
        execucao: execucao,
        finalizadas: finalizadas,
        pausadas: pausadas,
        canceladas: canceladas,
      },
      ultima_sincronizacao: ultimaSync,
      ops: ops,
    })
  },
  $apis.requireAuth(),
)
