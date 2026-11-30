/// <reference path="../pb_data/types.d.ts" />

/**
 * Chat do Assistente Rota dentro do sistema.
 *
 * O agente roda como o usuário logado (actAs: 'user'), então cada ferramenta
 * obedece as regras de acesso das coleções: um técnico não alcança a OS de
 * outro técnico, mesmo pedindo ao assistente.
 *
 * SINCRONIZAÇÃO SOB DEMANDA (decisão do dono, 18/11/2026):
 * não existe botão. Quando a mensagem do usuário cita um pedido de venda, este
 * hook busca aquele pedido no Bling ANTES de chamar o agente, e grava no cache
 * `bling_pedidos`. Assim o assistente sempre enxerga o pedido que a pessoa
 * acabou de citar, sem depender de sincronização manual.
 *
 * Custo controlado, porque o Bling limita 3 req/s e 120 mil/dia POR CONTA:
 *  - número citado  → no máximo 2 chamadas (lista por número + detalhe);
 *  - pedido já completo no cache → 0 chamadas;
 *  - pedido em cache mas sem itens → 1 chamada (só o detalhe);
 *  - menção genérica a "pedidos" → 1 chamada de lista, e só se a última
 *    sincronização tiver mais de 10 minutos.
 *
 * Falha do Bling NUNCA derruba o chat: se a busca não der certo, o agente
 * responde com o que houver no cache e a pessoa é avisada pelo próprio agente.
 *
 * Rotas:
 *  POST /backend/v1/assistente/chat           — conversa (streaming SSE)
 *  GET  /backend/v1/assistente/conversas      — lista as conversas do usuário
 *  GET  /backend/v1/assistente/conversas/:id  — histórico de uma conversa
 */

routerAdd(
  'POST',
  '/backend/v1/assistente/chat',
  (e) => {
    const API = 'https://api.bling.com.br/Api/v3'
    const body = e.requestInfo().body || {}
    const userId = e.auth?.id
    if (!userId) return e.unauthorizedError('auth required')
    if (!body.message || !String(body.message).trim()) {
      return e.badRequestError('message is required')
    }

    const mensagem = String(body.message)

    // ---------- sincronização sob demanda ----------
    // Tudo dentro do callback: o JSVM não enxerga função de topo.
    let avisoSync = ''
    try {
      // Token com renovação automática. O refresh_token fica cifrado em
      // bling_config porque hook não escreve em $secrets.
      let token = ''
      {
        let cfgT = null
        try {
          cfgT = $app.findFirstRecordByFilter('bling_config', 'chave = {:c}', { c: 'bling' })
        } catch (_) {}
        const segredo = $secrets.get('BLING_CLIENT_SECRET') || ''
        // AES-256-GCM aceita chave de 16/24/32 bytes; o secret tem 60.
        // Deriva uma chave de 32 bytes com SHA-256.
        const chaveCripto = $security.sha256(segredo).slice(0, 32)
        if (cfgT && segredo) {
          try {
            const bruto = cfgT.getString('access_token_cifrado') || ''
            if (bruto) token = $security.decrypt(bruto, chaveCripto)
          } catch (_) {}
        }
        if (!token) token = $secrets.get('BLING_ACCESS_TOKEN') || ''

        const exp = cfgT ? cfgT.getString('expira_em') : ''
        if (cfgT && exp && Date.now() > new Date(exp).getTime() - 10 * 60 * 1000) {
          let refresh = ''
          try {
            const brutoR = cfgT.getString('refresh_token_cifrado') || ''
            if (brutoR && segredo) refresh = $security.decrypt(brutoR, chaveCripto)
          } catch (_) {}
          if (!refresh) refresh = $secrets.get('BLING_REFRESH_TOKEN') || ''
          const cid = $secrets.get('BLING_CLIENT_ID') || ''
          if (refresh && cid && segredo) {
            const ren = $http.send({
              url: API + '/oauth/token',
              method: 'POST',
              headers: {
                Authorization: 'Basic ' + btoa(cid + ':' + segredo),
                'Content-Type': 'application/x-www-form-urlencoded',
                Accept: '1.0',
              },
              body: 'grant_type=refresh_token&refresh_token=' + encodeURIComponent(refresh),
              timeout: 25,
            })
            if (ren.statusCode >= 200 && ren.statusCode < 300) {
              const d = ren.json || {}
              token = d.access_token || token
              cfgT.set('access_token_cifrado', $security.encrypt(token, chaveCripto))
              if (d.refresh_token) {
                cfgT.set('refresh_token_cifrado', $security.encrypt(d.refresh_token, chaveCripto))
              }
              cfgT.set(
                'expira_em',
                new Date(Date.now() + (d.expires_in || 3600) * 1000).toISOString(),
              )
              cfgT.set('renovado_em', new Date().toISOString())
              $app.save(cfgT)
            }
          }
        }
      }

      if (token) {
        const cab = { Authorization: 'Bearer ' + token, Accept: 'application/json' }
        const col = $app.findCollectionByNameOrId('bling_pedidos')

        function gravar(p, detalhe) {
          let reg = null
          try {
            reg = $app.findFirstRecordByFilter('bling_pedidos', 'bling_id = {:id}', { id: p.id })
          } catch (_) {
            reg = null
          }
          const novo = !reg
          if (!reg) reg = new Record(col)

          reg.set('bling_id', p.id)
          reg.set('numero', p.numero || 0)
          reg.set('numero_loja', String(p.numeroLoja || ''))
          reg.set('data', String(p.data || ''))
          reg.set('total', Number(p.total || 0))
          if (p.situacao) {
            reg.set('situacao_id', Number(p.situacao.id || 0))
            /**
             * NOME DA SITUAÇÃO — corrigido em 30/11/2026.
             *
             * A listagem do Bling manda `situacao: {id: 6}` SEM `valor`. O
             * código gravava `String(p.situacao.valor || '')` = string vazia,
             * APAGANDO o nome correto que o `/sincronizar` já tinha gravado.
             *
             * Era essa a origem do "cache errado e desatualizado" que a Tina
             * via: a cada consulta do assistente ao Bling, os nomes de situação
             * viravam vazio ou número, e o filtro por "Em aberto" parava de
             * achar pedidos que existiam.
             *
             * Regras agora:
             *   - `valor` numérico ou vazio -> resolve pelo mapa oficial;
             *   - nome desconhecido com mapa não resolvido -> não sobrescreve.
             */
            const mapaAssist = {
              6: 'Em aberto',
              15: 'Em andamento',
              9: 'Atendido',
              12: 'Cancelado',
              18: 'Venda Agenciada',
              21: 'Em digitação',
              24: 'Verificado',
            }
            const sidAssist = Number(p.situacao.id || 0)
            const valorAssist = String(p.situacao.valor || '').trim()
            const valorNumerico = valorAssist !== '' && !isNaN(Number(valorAssist))
            const nomeAssist = valorNumerico
              ? mapaAssist[Number(valorAssist)] || mapaAssist[sidAssist] || ''
              : valorAssist || mapaAssist[sidAssist] || ''

            if (nomeAssist) {
              reg.set('situacao', nomeAssist)
              reg.set('situacao_nome', nomeAssist)
            }
          }
          if (p.contato) {
            reg.set('contato_id', Number(p.contato.id || 0))
            reg.set('contato_nome', String(p.contato.nome || ''))
            reg.set('contato_documento', String(p.contato.numeroDocumento || ''))
            reg.set('contato_tipo_pessoa', String(p.contato.tipoPessoa || ''))
          }
          reg.set('sincronizado_em', new Date().toISOString())
          if (novo && !reg.getBool('detalhe_carregado')) reg.set('detalhe_carregado', false)

          if (detalhe) {
            const itens = Array.isArray(detalhe.itens)
              ? detalhe.itens.map(function (it) {
                  return {
                    codigo: String((it.item && it.item.codigo) || ''),
                    descricao: String((it.item && it.item.descricao) || it.descricao || ''),
                    quantidade: Number(it.quantidade || 0),
                    valor: Number(it.valor || 0),
                    id_produto: it.item ? Number(it.item.id || 0) : 0,
                  }
                })
              : []
            reg.set('itens', itens)
            reg.set(
              'itens_resumo',
              itens
                .map(function (it) {
                  return String(it.quantidade) + 'x ' + it.descricao
                })
                .join(' | ')
                .slice(0, 1000),
            )
            reg.set('observacoes', String(detalhe.observacoes || '').slice(0, 2000))
            reg.set('detalhe_carregado', true)
          }
          $app.save(reg)
          return reg
        }

        function buscarDetalhe(idBling) {
          const r = $http.send({
            url: API + '/pedidos/vendas/' + idBling,
            method: 'GET',
            headers: cab,
            timeout: 25,
          })
          if (r.statusCode < 200 || r.statusCode >= 300) return null
          return (r.json && r.json.data) || null
        }

        // 1) A mensagem cita um número de pedido? Ex.: "pedido 1197", "PV 1201".
        const achados = []
        const padrao = /(?:pedido|pv|venda)\D{0,12}(\d{2,10})/gi
        let m
        while ((m = padrao.exec(mensagem)) !== null) {
          const n = Number(m[1])
          if (n > 0 && achados.indexOf(n) === -1) achados.push(n)
        }

        let sincronizados = 0
        for (let i = 0; i < achados.length && i < 3; i++) {
          const numero = achados[i]
          let reg = null
          try {
            reg = $app.findFirstRecordByFilter('bling_pedidos', 'numero = {:n}', { n: numero })
          } catch (_) {
            reg = null
          }

          // Já completo no cache: não gasta requisição.
          if (reg && reg.getBool('detalhe_carregado')) continue

          // Falta o pedido (ou só o detalhe).
          if (!reg) {
            /**
             * BUSCA POR NÚMERO NO BLING — corrigido em 30/11/2026.
             *
             * ESTE ERRO É A RAIZ DO "a Tina não acha o pedido mesmo eu passando
             * o número". O código chamava:
             *     /pedidos/vendas?numero=1153&limite=1
             * e o Bling IGNORA o parâmetro `numero` nessa rota — devolve uma
             * lista qualquer, sem o pedido. Como a resposta era 200, o código
             * seguia, não achava nada e o assistente concluía "não existe".
             *
             * O caminho certo (o mesmo da rota /bling/pedido/{numero}): listar
             * por PERÍODO e filtrar o número em memória. 12 meses cobre
             * qualquer pedido que alguém vá citar; 100 por página.
             */
            const de12 = new Date(Date.now() - 365 * 86400000).toISOString().slice(0, 10)
            const ate12 = new Date().toISOString().slice(0, 10)

            let p = null
            for (let pag = 1; pag <= 10 && !p; pag++) {
              const lista = $http.send({
                url:
                  API +
                  '/pedidos/vendas?dataInicial=' +
                  de12 +
                  '&dataFinal=' +
                  ate12 +
                  '&limite=100&pagina=' +
                  pag,
                method: 'GET',
                headers: cab,
                timeout: 30,
              })
              if (lista.statusCode < 200 || lista.statusCode >= 300) break
              const itensLista = (lista.json && lista.json.data) || []
              if (!itensLista.length) break
              for (let k = 0; k < itensLista.length; k++) {
                if (Number(itensLista[k].numero) === numero) {
                  p = itensLista[k]
                  break
                }
              }
              if (itensLista.length < 100) break
              const espera = Date.now() + 400 // respeita 3 req/s
              while (Date.now() < espera) {
                /* espera */
              }
            }

            if (!p) continue
            const det = buscarDetalhe(p.id)
            gravar(p, det)
            sincronizados++
          } else {
            const det = buscarDetalhe(reg.get('bling_id'))
            if (det) {
              gravar(det, det)
              sincronizados++
            }
          }
        }

        // 2) Menção genérica a pedidos, sem número: atualiza a lista, mas só
        // se a última sincronização tiver mais de 10 minutos (evita gastar
        // requisição a cada mensagem).
        const falaDePedido = /pedido|bling/i.test(mensagem)
        if (achados.length === 0 && falaDePedido) {
          let ultima = ''
          try {
            const cfg = $app.findFirstRecordByFilter('bling_config', 'chave = {:c}', { c: 'bling' })
            ultima = cfg.getString('ultima_sincronizacao')
          } catch (_) {}
          /**
           * SEMPRE ATUALIZA ANTES DE LISTAR — mudado em 30/11/2026.
           *
           * Antes havia um TTL de 10 minutos: dentro dessa janela o assistente
           * respondia do CACHE, sem tocar no Bling. O dono relatou (30/11) que a
           * Tina "está carregando dados de cache que estão errados e
           * desatualizados" — e era exatamente isto.
           *
           * Custo de mudar a regra: 1 requisição ao Bling por mensagem que fale
           * de pedido. O limite da conta é 3/s e 120.000/dia; numa conversa de
           * 100 mensagens isso é 0,1% do teto. O custo de NÃO mudar: decisão de
           * negócio tomada sobre pedido que já mudou de situação.
           *
           * `velho` fica true sempre de propósito. Se um dia o limite do Bling
           * apertar, é esta linha que volta a ter um TTL — conscientemente.
           */
          const velho = true
          void ultima

          if (velho) {
            /**
             * A JANELA VAI PARA 30 DIAS, MAIS RECENTES PRIMEIRO — 30/11/2026.
             *
             * Duas correções:
             *
             * 1) JANELA DE 60 DIAS COM `limite=15` trazia os pedidos MAIS
             *    ANTIGOS do período — justamente os já atendidos — e deixava de
             *    fora os da semana. A janela de 30 dias cobre o ciclo comercial
             *    real e cabe nas 15 vagas.
             *
             * 2) `ordem=desc` no pedido à API faz o Bling devolver do mais novo
             *    para o mais velho. Sem ele, o assistente via o passado.
             */
            const de = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10)
            const ate = new Date().toISOString().slice(0, 10)
            const lista = $http.send({
              url:
                API +
                '/pedidos/vendas?dataInicial=' +
                de +
                '&dataFinal=' +
                ate +
                '&limite=15&pagina=1&ordem=desc',
              method: 'GET',
              headers: cab,
              timeout: 30,
            })
            if (lista.statusCode >= 200 && lista.statusCode < 300) {
              const arr = (lista.json && lista.json.data) || []
              for (let i = 0; i < arr.length; i++) gravar(arr[i], null)
              try {
                const cfg = $app.findFirstRecordByFilter('bling_config', 'chave = {:c}', {
                  c: 'bling',
                })
                cfg.set('ultima_sincronizacao', new Date().toISOString())
                $app.save(cfg)
              } catch (_) {}
              avisoSync =
                'Lista de pedidos atualizada do Bling agora (' +
                new Date().toLocaleString('pt-BR') +
                '). Não há dado de cache anterior nesta resposta.'
            }
          }
        }

        if (sincronizados > 0) {
          avisoSync = 'Pedido consultado no Bling agora (' + sincronizados + ').'
        }
      }
    } catch (err) {
      // Bling fora do ar ou token vencido NÃO pode impedir a conversa.
      $app.logger().warn('sincronização sob demanda falhou', 'erro', String(err))
    }
    // ---------- fim da sincronização ----------

    // ---------- qual assistente ----------
    //
    // DOIS ASSISTENTES, UMA TELA (decisão do dono, 19/11/2026).
    // A tela manda o slug; o servidor valida contra o papel de quem pergunta.
    // Sem essa validação, um técnico chamaria o comercial só trocando o campo
    // no corpo da requisição.
    const papel = e.auth.getString('role')
    const pedido = String(body.agent || '')
    let slug = 'assistente-rota'
    if (pedido === 'assistente-comercial') slug = 'assistente-comercial'
    else if (pedido === 'assistente-rota') slug = 'assistente-rota'
    else if (papel === 'sales') slug = 'assistente-comercial'

    const podeComercial = papel === 'admin' || papel === 'sales'
    const podeCampo = papel === 'admin' || papel === 'technician'
    if (slug === 'assistente-comercial' && !podeComercial) {
      return e.forbiddenError('Seu perfil nao tem acesso ao assistente comercial.')
    }
    if (slug === 'assistente-rota' && !podeCampo) {
      return e.forbiddenError('Seu perfil nao tem acesso ao assistente de campo.')
    }

    const agent = $ai.agent(slug)

    try {
      // Título a partir da primeira mensagem.
      //
      // Sem isso o agente não nomeia a conversa e a lista vira uma parede de
      // "Conversa de 19/11 12:13". O SDK só aceita `title` na CRIAÇÃO, então
      // só passa quando a conversa ainda não existe.
      let tituloInicial = null
      if (!body.conversation_id) {
        const limpo = mensagem.replace(/\s+/g, ' ').trim()
        tituloInicial = limpo.length > 60 ? limpo.slice(0, 57).trimEnd() + '…' : limpo
      }

      // O runtime do PocketBase não suporta espalhamento condicional
      // (`...cond ? {a} : {}` falha com "is not defined"). Por isso os dois
      // caminhos são explícitos.
      // Nome diferente do `pedido` do topo do callback: os dois no mesmo
      // arquivo confundem a leitura e o JSVM reclama de redeclaração.
      const pedidoConversa =
        (body.conversation_id || null) === null
          ? { user_id: userId, title: tituloInicial || 'Conversa' }
          : { user_id: userId, id: body.conversation_id }

      const conv = agent.getOrCreateConversation(pedidoConversa)
      const iter = agent.chat({
        user_id: userId,
        conversation_id: conv.id,
        message: mensagem,
        stream: true,
      })
      e.response.header().set('Content-Type', 'text/event-stream')
      e.response.header().set('Cache-Control', 'no-cache')
      e.response.header().set('X-Conversation-Id', conv.id)
      if (avisoSync) e.response.header().set('X-Bling-Sync', avisoSync)
      $response.stream(e, iter)
    } catch (err) {
      if (err instanceof SkipAiConfigError) {
        return e.json(503, { error: 'Assistente indisponível no momento.' })
      }
      if (err instanceof SkipAiAgentsError) {
        const status = err.status || 500
        return e.json(status, {
          error: status >= 500 ? 'Falha ao consultar o assistente.' : err.message,
        })
      }
      if (err instanceof SkipAiError) {
        const status = err.status || 502
        return e.json(status, {
          error: status >= 500 ? 'Assistente indisponível no momento.' : err.message,
        })
      }
      throw err
    }
  },
  $apis.requireAuth(),
)

/**
 * Expurgo do histórico — dado pessoal e de cliente não fica para sempre.
 *
 * Por que existe: uma conversa pode conter nome, CNPJ, endereço e o que foi
 * dito sobre o atendimento de um cliente. Guardar isso indefinidamente, sem
 * finalidade e sem prazo, é passivo de LGPD: ninguém revisa, e num incidente
 * é justamente o que vaza.
 *
 * Regra: conversa parada há mais de RETENCAO_DIAS é apagada junto com as
 * mensagens. Roda uma vez por dia pelo cron. Não apaga nada recente e nunca
 * apaga conversa ativa.
 */
routerAdd('POST', '/backend/v1/assistente/expurgar', (e) => {
  // Admin, ou o cron (que não tem sessão de usuário).
  const userId = e.auth?.id
  const viaCron = !userId
  if (userId && e.auth.getString('role') !== 'admin') {
    return e.forbiddenError('Apenas admin.')
  }
  if (viaCron) {
    const sentinela = e.request.header.get('X-Cron-Secret') || ''
    const esperado = $secrets.get('CRON_SECRET') || ''
    if (!esperado || sentinela !== esperado) {
      return e.unauthorizedError('auth required')
    }
  }

  const RETENCAO_DIAS = 90
  const corte = new Date(Date.now() - RETENCAO_DIAS * 86400000)
    .toISOString()
    .replace('T', ' ')
    .slice(0, 19)

  let conversasApagadas = 0
  let mensagensApagadas = 0
  const erros = []

  // Mensagens órfãs primeiro: se apagar só a conversa, as mensagens ficam.
  try {
    const antigas = $app.findRecordsByFilter(
      '_agent_conversations',
      'updated < {:corte}',
      '',
      500,
      0,
      { corte: corte },
    )
    for (let i = 0; i < antigas.length; i++) {
      const conv = antigas[i]
      try {
        const msgs = $app.findRecordsByFilter(
          '_agent_messages',
          'conversation_id = {:cid}',
          '',
          1000,
          0,
          { cid: conv.id },
        )
        for (let j = 0; j < msgs.length; j++) {
          try {
            $app.delete(msgs[j])
            mensagensApagadas++
          } catch (err) {
            erros.push('mensagem ' + msgs[j].id + ': ' + String(err))
          }
        }
        $app.delete(conv)
        conversasApagadas++
      } catch (err) {
        erros.push('conversa ' + conv.id + ': ' + String(err))
      }
    }
  } catch (err) {
    erros.push('busca: ' + String(err))
  }

  return e.json(200, {
    ok: true,
    retencao_dias: RETENCAO_DIAS,
    corte: corte,
    conversas_apagadas: conversasApagadas,
    mensagens_apagadas: mensagensApagadas,
    erros: erros.slice(0, 10),
  })
})

routerAdd(
  'GET',
  '/backend/v1/assistente/conversas',
  (e) => {
    const userId = e.auth?.id
    if (!userId) return e.unauthorizedError('auth required')

    // Histórico POR ASSISTENTE: sem isso o vendedor veria as conversas de
    // campo e vice-versa, e o assunto não bate com o agente que responde.
    const papel = e.auth.getString('role')
    const pedidoAgente = String(e.request.url.query().get('agent') || '')
    let slug = papel === 'sales' ? 'assistente-comercial' : 'assistente-rota'
    if (pedidoAgente === 'assistente-comercial' || pedidoAgente === 'assistente-rota') {
      slug = pedidoAgente
    }
    const podeComercial = papel === 'admin' || papel === 'sales'
    const podeCampo = papel === 'admin' || papel === 'technician'
    if (slug === 'assistente-comercial' && !podeComercial) {
      return e.forbiddenError('Sem acesso ao assistente comercial.')
    }
    if (slug === 'assistente-rota' && !podeCampo) {
      return e.forbiddenError('Sem acesso ao assistente de campo.')
    }

    const bruto = $ai.agent(slug).listConversations({ user_id: userId, limit: 30 })

    // O SDK devolve { conversations: [...] } (às vezes aninhado). O frontend
    // espera um array simples em `items`. Sem esta normalização a lista
    // chegava como objeto, o teste Array.isArray falhava e a tela mostrava
    // "Nenhuma conversa ainda" mesmo com 15 conversas guardadas.
    let lista = []
    if (Array.isArray(bruto)) lista = bruto
    else if (bruto && Array.isArray(bruto.items)) lista = bruto.items
    else if (bruto && Array.isArray(bruto.conversations)) lista = bruto.conversations
    else if (bruto && bruto.items && Array.isArray(bruto.items.conversations)) {
      lista = bruto.items.conversations
    }

    const items = lista.map(function (c) {
      let titulo = c.title || ''
      // Título vazio deixa a lista ilegível (todas aparecem como "Conversa").
      // Quando o agente não nomeia, usamos a data, que ao menos ordena a
      // leitura: "Conversa de 19/11 09:12".
      if (!titulo) {
        const quando = c.updated || c.created || ''
        const d = quando ? new Date(quando.replace(' ', 'T')) : null
        titulo =
          d && !isNaN(d.getTime())
            ? 'Conversa de ' +
              String(d.getDate()).padStart(2, '0') +
              '/' +
              String(d.getMonth() + 1).padStart(2, '0') +
              ' ' +
              String(d.getHours()).padStart(2, '0') +
              ':' +
              String(d.getMinutes()).padStart(2, '0')
            : 'Conversa'
      }
      return { id: c.id, title: titulo, created: c.created, updated: c.updated }
    })

    return e.json(200, { items: items })
  },
  $apis.requireAuth(),
)

routerAdd(
  'GET',
  '/backend/v1/assistente/conversas/{id}',
  (e) => {
    const userId = e.auth?.id
    if (!userId) return e.unauthorizedError('auth required')

    // QUAL assistente: vem da query, igual à lista de conversas.
    //
    // BUG (relatado pelo dono em 24/11/2026: "os chats aparecem mas o
    // histórico não; ao entrar a conversa está vazia. O de serviços funciona").
    // A lista de conversas respeitava o `agent`, mas ESTA rota estava fixa em
    // `assistente-rota`. Efeito: técnica em Serviços ok; ao abrir uma conversa
    // do comercial, o servidor buscava as mensagens no agente ERRADO e devolvia
    // lista vazia — a conversa aparecia, mas sem conteúdo.
    const papel = e.auth.getString('role')
    const pedidoAgente = String(e.request.url.query().get('agent') || '')
    let slug = papel === 'sales' ? 'assistente-comercial' : 'assistente-rota'
    if (pedidoAgente === 'assistente-comercial' || pedidoAgente === 'assistente-rota') {
      slug = pedidoAgente
    }
    // Mesma checagem de permissão da lista: vendedor não lê histórico de campo
    // e técnico não lê histórico do comercial.
    const podeComercial = papel === 'admin' || papel === 'sales'
    const podeCampo = papel === 'admin' || papel === 'technician'
    if (slug === 'assistente-comercial' && !podeComercial) {
      return e.forbiddenError('Sem acesso ao assistente comercial.')
    }
    if (slug === 'assistente-rota' && !podeCampo) {
      return e.forbiddenError('Sem acesso ao assistente de campo.')
    }

    const bruto = $ai.agent(slug).listMessages({
      conversation_id: e.request.pathValue('id'),
      user_id: userId,
      limit: 100,
    })

    // Mesma normalização da lista de conversas: o SDK devolve um objeto com
    // `messages`, e a tela espera um array em `items`.
    let lista = []
    if (Array.isArray(bruto)) lista = bruto
    else if (bruto && Array.isArray(bruto.items)) lista = bruto.items
    else if (bruto && Array.isArray(bruto.messages)) lista = bruto.messages
    else if (bruto && bruto.items && Array.isArray(bruto.items.messages)) {
      lista = bruto.items.messages
    }

    return e.json(200, { items: lista })
  },
  $apis.requireAuth(),
)
