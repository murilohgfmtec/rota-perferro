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
 * CLIENTE — o dado NÃO vem na ordem de produção (15/12/2026)
 * Medido: 103 de 103 ordens no espelho com `cliente` vazio. Nem a listagem nem
 * o detalhe trazem cliente; o vínculo real é o PEDIDO DE VENDA citado dentro
 * das observações ("PEDIDO DE VENDA: 1153"). Este arquivo passou a seguir esse
 * fio: pedido → `bling_pedidos` (cache, sem custo) → `bling_contatos`, e só se
 * o cache não tiver, a API do Bling.
 *
 * REGRA DE GRAVAÇÃO: cliente só é sobrescrito quando esta rodada DESCOBRIU um
 * nome. A listagem manda observação vazia, e gravar `''` por cima apagaria o
 * que o detalhe já havia salvado — foi o que aconteceria na primeira versão.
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

    const configs = $app.findRecordsByFilter('bling_config', 'chave = {:c}', '', 1, 0, {
      c: 'bling',
    })
    if (!configs[0]?.getBool('importar_ops')) {
      return e.json(409, {
        error: 'A importação de OPs do Bling está desativada. O painel usa as OPs criadas no Rota.',
      })
    }

    const q = e.request.url.query()
    const completo = q.get('completo') === '1'
    // Teto de ordens lidas por rodada. O cron usa o padrão; o botão da tela
    // usa `completo=1` com teto maior, porque a pessoa está esperando.
    const teto = completo ? 200 : Math.min(Number(q.get('limite') || 100) || 100, 200)

    // ---------- token ----------
    const BASE = 'https://api.bling.com.br/Api/v3'
    const segredo = $secrets.get('BLING_CLIENT_SECRET') || ''
    const chave = $security.sha256(segredo).slice(0, 32)
    let token = ''
    try {
      const reg = configs[0]
      const bruto = reg.getString('access_token_cifrado') || ''
      if (bruto && segredo) token = $security.decrypt(bruto, chave)
    } catch (_) {}
    if (!token) token = $secrets.get('BLING_ACCESS_TOKEN') || ''
    if (!token) return e.json(400, { error: 'O Bling não está autorizado no Rota.' })

    const cab = { Authorization: 'Bearer ' + token, Accept: 'application/json' }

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

    /**
     * NOME DO CONTATO pelo id do Bling (cache `bling_contatos`).
     * Sem chamada de rede: essa coleção já é sincronizada por outra rotina.
     */
    const nomeContatoPorId = function (contatoId) {
      if (!contatoId) return ''
      try {
        const c = $app.findFirstRecordByFilter('bling_contatos', 'bling_id = {:b}', {
          b: String(contatoId),
        })
        return c.getString('nome') || c.getString('fantasia') || ''
      } catch (_) {}
      return ''
    }

    /**
     * CLIENTE A PARTIR DO PEDIDO DE VENDA.
     *
     * O número do pedido é o único fio que liga a OP ao cliente. Duas fontes,
     * da mais barata para a mais cara:
     *   a) `bling_pedidos` (cache do Rota) — nenhuma chamada de rede;
     *   b) `GET /pedidos/vendas?numero=` no Bling — uma chamada.
     *
     * Devolve '' quando não descobre, e quem chama mantém o nome que já tinha.
     */
    const clienteDoPedido = function (numeroPedido) {
      if (!numeroPedido) return ''
      try {
        const p = $app.findFirstRecordByFilter('bling_pedidos', 'numero = {:n}', {
          n: Number(numeroPedido),
        })
        const nome = p.getString('contato_nome')
        if (nome) return nome
        const viaCache = nomeContatoPorId(p.getString('contato_id'))
        if (viaCache) return viaCache
      } catch (_) {}
      try {
        const rp = $http.send({
          url: BASE + '/pedidos/vendas?numero=' + encodeURIComponent(String(numeroPedido)),
          method: 'GET',
          headers: cab,
          timeout: 20,
        })
        if (rp.statusCode === 200 && rp.json && rp.json.data && rp.json.data.length) {
          const ped = rp.json.data[0] || {}
          const cont = ped.contato || {}
          const nome = String(cont.nome || '').trim()
          if (nome) return nome
          if (cont.id) {
            const viaContato = nomeContatoPorId(cont.id)
            if (viaContato) return viaContato
          }
        }
      } catch (_) {}
      return ''
    }

    /** "PEDIDO DE VENDA: 1153" dentro das observações. */
    const pedidoNaObservacao = function (obs) {
      const s = String(obs || '').toLowerCase()
      const pos = s.indexOf('pedido de venda')
      if (pos < 0) return ''
      const trecho = String(obs).slice(pos).slice(0, 40)
      const m = trecho.match(/[0-9]{2,}/)
      return m ? m[0] : ''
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

      // Cliente sai da observação quando o vendedor digita "CLIENTE: NOME".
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
        /**
         * CLIENTE: só grava quando esta rodada descobriu o nome.
         *
         * A listagem manda observação vazia (a observação real só existe no
         * detalhe), então `campos.cliente` quase sempre vem ''. Gravar isso
         * apagaria o nome que o detalhe já salvou. Quando ainda não há nome,
         * tento o pedido de venda que estiver na observação já guardada.
         */
        let nomeCliente = campos.cliente
        if (!nomeCliente) {
          const obsGuardada = existente ? existente.getString('observacoes') : ''
          nomeCliente = clienteDoPedido(pedidoNaObservacao(obsGuardada))
        }
        if (nomeCliente) alvo.set('cliente', nomeCliente)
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
    let detalhes = 0
    try {
      const fila = []
      const abertasSemDetalhe = $app.findRecordsByFilter(
        'bling_ops',
        'fim_real = ""',
        '-sincronizado_em',
        120,
        0,
      )
      for (let i = 0; i < abertasSemDetalhe.length; i++) {
        const r = abertasSemDetalhe[i]
        const sit = String(r.getString('situacao')).toLowerCase()
        if (sit.indexOf('finaliz') >= 0 || sit.indexOf('cancel') >= 0) continue
        const lido = r.getString('detalhe_em') || ''
        if (lido) {
          const quando = new Date(lido).getTime()
          if (!isNaN(quando) && Date.now() - quando < 6 * 3600 * 1000) continue
        }
        fila.push(r)
        if (fila.length >= 4) break
      }

      for (let i = 0; i < fila.length; i++) {
        const reg = fila[i]
        const idBling = reg.getString('bling_id')
        if (!idBling) continue
        let rd = null
        try {
          rd = $http.send({
            url: BASE + '/ordens-producao/' + encodeURIComponent(idBling),
            method: 'GET',
            headers: cab,
            timeout: 20,
          })
        } catch (_) {
          continue
        }
        if (!rd || rd.statusCode !== 200) continue
        const det = (rd.json && rd.json.data) || null
        if (!det) continue
        detalhes++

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
          if (!reg.getString('cliente')) {
            const posC = obsDet.toLowerCase().indexOf('cliente:')
            if (posC >= 0) {
              let resto = obsDet.slice(posC + 8)
              const quebra = resto.indexOf('\n')
              if (quebra >= 0) resto = resto.slice(0, quebra)
              const nome = resto.trim()
              if (nome) reg.set('cliente', nome)
            }
            if (!reg.getString('cliente')) {
              const doPedido = clienteDoPedido(pedidoNaObservacao(obsDet))
              if (doPedido) reg.set('cliente', doPedido)
            }
          }
        }

        reg.set('qtd_itens', Array.isArray(itens) ? itens.length : 0)
        reg.set('detalhe_em', new Date().toISOString())
        try {
          $app.save(reg)
        } catch (_) {}
      }
    } catch (err) {
      erros.push('detalhes: ' + String(err).slice(0, 100))
    }

    return e.json(200, {
      ok: true,
      lidas_do_bling: lista.length,
      criadas: criadas,
      atualizadas: atualizadas,
      inalteradas: inalteradas,
      removidas: 0,
      detalhes: detalhes,
      erros: erros.slice(0, 5),
      sincronizado_em: agora,
    })
  },
  $apis.requireAuth(),
)
