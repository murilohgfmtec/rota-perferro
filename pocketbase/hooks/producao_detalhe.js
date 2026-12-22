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
 * CLIENTE (15/12/2026)
 * O cliente não existe na ordem de produção — nem na listagem, nem no detalhe.
 * 103 de 103 no espelho estavam sem nome, e é por isso que o dono não via o
 * cliente no cartão. O vínculo real é o PEDIDO DE VENDA que gerou a OP, que
 * aparece dentro das observações ("PEDIDO DE VENDA: 1153"). Daqui sigo por ele
 * até o contato — cache do Rota primeiro, Bling depois.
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

    const configs = $app.findRecordsByFilter(
      'bling_config', 'chave = {:c}', '', 1, 0, { c: 'bling' },
    )
    if (!configs[0]?.getBool('importar_ops')) {
      return e.json(409, { error: 'A importação de detalhes de OPs do Bling está desativada.' })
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
      const reg = configs[0]
      const bruto = reg.getString('access_token_cifrado') || ''
      if (bruto && segredo) token = $security.decrypt(bruto, chave)
    } catch (_) {}
    if (!token) token = $secrets.get('BLING_ACCESS_TOKEN') || ''
    if (!token) return e.json(400, { error: 'O Bling não está autorizado no Rota.' })

    const cab = { Authorization: 'Bearer ' + token, Accept: 'application/json' }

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

    /** "PEDIDO DE VENDA: 1153" dentro das observações do detalhe. */
    const pedidoNaObservacao = function (obs) {
      const s = String(obs || '').toLowerCase()
      const pos = s.indexOf('pedido de venda')
      if (pos < 0) return ''
      const trecho = String(obs).slice(pos).slice(0, 40)
      const m = trecho.match(/[0-9]{2,}/)
      return m ? m[0] : ''
    }

    /**
     * CLIENTE DO VÍNCULO DA VENDA NO ROTA.
     *
     * Quando a OP nasceu de uma negociação do Rota, o cliente já está no banco
     * — não há o que descobrir fora. É o caminho das OP-000x.
     */
    const clienteDaNegociacao = function (negociacaoId) {
      if (!negociacaoId) return ''
      try {
        const n = $app.findRecordById('crm_negociacoes', negociacaoId)
        const clienteId = n.getString('client_id')
        if (clienteId) {
          const c = $app.findRecordById('clients', clienteId)
          const nome = c.getString('name')
          if (nome) return nome
        }
        return n.getString('cliente_nome') || ''
      } catch (_) {}
      return ''
    }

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

      /**
       * CACHE DE LEITURA (6 h por padrão).
       *
       * Antes existia uma exceção para "ordem sem cliente", para que as ordens
       * antigas (lidas antes de o cliente passar a ser buscado) fossem
       * revisitadas. Ela quebrou a fila: uma ordem APAGADA no Bling (404) nunca
       * ganha cliente, então voltava em TODA rodada, falhava sempre e ocupava a
       * única vaga do lote — as outras 15 ordens nunca eram visitadas.
       *
       * O problema que a exceção resolvia já não existe: as ordens antigas têm
       * `detalhe_em` de 08/12 e 09/12, muito além das 6 h, então entram na fila
       * sozinhas. Quem precisa forçar agora usa `?horas=0`.
       */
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
        com_cliente: 0,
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
    let comCliente = 0
    let ultimoErro = ''
    let pausar = false

    for (let i = 0; i < alvo.length; i++) {
      if (pausar) break
      const reg = alvo[i]
      const idBling = reg.getString('bling_id')
      const clienteAnterior = reg.getString('cliente') || ''
      if (!idBling) continue

      // Já tem nome: não gasta chamada com isso.
      let nomeCliente = clienteAnterior

      let r = null
      try {
        r = $http.send({
          url: BASE + '/ordens-producao/' + encodeURIComponent(idBling),
          method: 'GET',
          headers: cab,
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
        // 404 = a ordem não existe mais no Bling (apagada lá). Marcar o
        // carimbo é o que a tira da fila: sem isso ela era lida em TODA
        // rodada, sempre falhava e BLOQUEAVA as outras 15 — o Bling limita
        // por tempo e a fila parava nela.
        // Ela continua na lista do painel: a sincronização completa remove o
        // que não veio do Bling, e é ela que decide isso.
        if (r && r.statusCode === 404) {
          reg.set('detalhe_em', new Date().toISOString())
          try {
            $app.save(reg)
          } catch (_) {}
          ultimoErro = 'OP ' + String(reg.get('numero')) + ' não existe mais no Bling.'
          continue
        }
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

      // ---- observações ----
      const obs = String(det.observacoes || '')
      if (obs) {
        reg.set('observacoes', obs)
        comObs++
      }

      /**
       * ---- CLIENTE ----
       * Três tentativas, na ordem do que já está em mãos:
       *   1. a linha "CLIENTE: ..." da observação (quando o vendedor digita);
       *   2. o pedido de venda citado na observação → cache do Rota → Bling;
       *   3. nada. Mantém o nome que já existia, se existia.
       */
      if (!nomeCliente && obs) {
        const posC = obs.toLowerCase().indexOf('cliente:')
        if (posC >= 0) {
          let resto = obs.slice(posC + 8)
          const quebra = resto.indexOf('\n')
          if (quebra >= 0) resto = resto.slice(0, quebra)
          const direto = resto.trim()
          if (direto) nomeCliente = direto
        }
      }
      if (!nomeCliente) nomeCliente = clienteDoPedido(pedidoNaObservacao(obs))
      if (nomeCliente) {
        reg.set('cliente', nomeCliente)
        if (!clienteAnterior) comCliente++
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

    /**
     * OP DO ROTA SEM CLIENTE — aqui é fácil, não precisa do Bling: a ordem
     * aponta para a negociação, e a negociação para o cliente. Sem isso o
     * cartão da OP-000x fica sem cliente mesmo com o dado todo no banco.
     */
    try {
      const doRota = $app.findRecordsByFilter('producao_ordens', 'cliente = ""', '', 100, 0)
      for (let i = 0; i < doRota.length; i++) {
        const o = doRota[i]
        const negId = o.getString('negociacao_id')
        const clienteId = o.getString('client_id')
        let nome = ''
        if (clienteId) {
          try {
            nome = $app.findRecordById('clients', clienteId).getString('name')
          } catch (_) {}
        }
        if (!nome) nome = clienteDaNegociacao(negId)
        if (nome) {
          o.set('cliente', nome)
          try {
            $app.save(o)
          } catch (_) {}
        }
      }
    } catch (_) {}

    return e.json(200, {
      ok: true,
      buscadas: buscadas,
      com_modelo: comModelo,
      com_observacao: comObs,
      com_cliente: comCliente,
      ainda_sem_detalhe: Math.max(0, falta - buscadas),
      concluido: falta - buscadas <= 0,
      ultimo_erro: ultimoErro,
    })
  },
  $apis.requireAuth(),
)
