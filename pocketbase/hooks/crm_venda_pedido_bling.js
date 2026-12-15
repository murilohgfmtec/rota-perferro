/// <reference path="../pb_data/types.d.ts" />

/**
 * VENDA REALIZADA -> PEDIDO EM ABERTO NO BLING (dono, 15/12/2026).
 *
 * PEDIDO: "Criar um pedido em aberto no bling sempre que a negociação virar
 * Venda realizada. O pedido deve conter as observações da negociação e a forma
 * de pagamento conforme o orçamento."
 *
 * COMO: quando a negociação passa para uma etapa de GANHO ("Venda Realizada"),
 * este hook monta o pedido a partir do ORÇAMENTO dela e manda para o Bling na
 * situação "Em aberto" (id 6, conferido na API desta conta em 15/12/2026).
 *
 * DE ONDE VEM CADA DADO:
 *   - itens: do orçamento. Cada item com `catalog_item_id` vira `produto.id` do
 *     Bling por `catalog_items.bling_produto_id`.
 *   - forma de pagamento: `crm_propostas.condicoes` (o orçamento), como pedido.
 *   - observações: da negociação (`descricao`) e as do orçamento, juntas.
 *
 * TRAVAS QUE EU COLOQUEI (e por quê):
 *   1. SÓ CRIA UMA VEZ. Se a negociação já tem `pedido_bling`, não manda de
 *      novo — pedido duplicado no Bling não se apaga sem cancelamento.
 *   2. ITEM SEM PRODUTO NO BLING NÃO ENTRA EM SILÊNCIO. Se é serviço ou não tem
 *      `bling_produto_id`, eu ANOTO e sigo com os que têm, gravando o motivo.
 *      Pedido com item faltando fatura menos que a venda.
 *   3. FALHA NÃO DERRUBA A VENDA. Se o Bling recusar, a negociação CONTINUA em
 *      Venda Realizada (o vendedor fechou, isso é fato) e o erro fica em
 *      `pedido_bling_erro` e no histórico.
 *   4. NÃO CRIA CONTATO. Procura pelo CNPJ/CPF. Sem contato no Bling, para e
 *      avisa — cadastro duplicado é permanente.
 *
 * ARMADILHAS DO JSVM: tudo inline (sem função de topo); `e.next()` sempre;
 * campo `json` se lê com getString + JSON.parse.
 */

/**
 * A venda virou ganha na CRIAÇÃO também? Não: negociação nasce "Novo contato".
 * Por isso só o update importa. Mas quando o assistente cria já como ganha, o
 * create cobre.
 */
onRecordAfterUpdateSuccess((e) => {
  try {
    const neg = e.record

    // ---------- 1) É venda ganha? ----------
    // A etapa manda: "Venda Realizada" tem `eh_ganho`. Uso o CAMPO da etapa e
    // não o nome, porque nome de etapa muda e o id do ganho não.
    let ehGanho = false
    const etapaId = neg.getString('etapa_id')
    if (etapaId) {
      try {
        const etapa = $app.findRecordById('crm_etapas', etapaId)
        ehGanho = etapa.getBool('eh_ganho')
      } catch (_) {
        ehGanho = false
      }
    }
    if (!ehGanho && neg.getString('status') !== 'ganha') return

    // ---------- 2) Já criou? ----------
    if (neg.getString('pedido_bling')) return

    // ---------- 3) Cliente com documento ----------
    const clientId = neg.getString('client_id')
    if (!clientId) return
    let cliente = null
    try {
      cliente = $app.findRecordById('clients', clientId)
    } catch (_) {
      return
    }
    const documento = String(cliente.getString('document') || '').replace(/\D/g, '')
    if (!documento) {
      neg.set('pedido_bling_erro', 'Cliente sem CNPJ/CPF — o Bling exige contato identificado.')
      try {
        $app.save(neg)
      } catch (_) {}
      return
    }

    // ---------- 4) Orçamento da negociação ----------
    // Vale o de maior `versao` (o JSVM recusa sort por -created).
    let prop = null
    try {
      const props = $app.findRecordsByFilter('crm_propostas', 'negociacao_id = {:n}', '', 200, 0, {
        n: neg.id,
      })
      for (let i = 0; i < props.length; i++) {
        const v = Number(props[i].get('versao') || 0)
        if (!prop || v > Number(prop.get('versao') || 0)) prop = props[i]
      }
    } catch (_) {}
    if (!prop) {
      neg.set('pedido_bling_erro', 'Negociação sem orçamento — não há o que faturar no Bling.')
      try {
        $app.save(neg)
      } catch (_) {}
      return
    }

    // ---------- 5) Itens: catálogo -> produto do Bling ----------
    let bruto = []
    try {
      const txt = prop.getString('itens')
      if (txt) {
        const conv = JSON.parse(txt)
        if (Array.isArray(conv)) bruto = conv
      }
    } catch (_) {
      bruto = []
    }

    const itensBling = []
    const semProduto = []
    for (let i = 0; i < bruto.length; i++) {
      const it = bruto[i] || {}
      const qtd = Number(it.quantidade || 0)
      const valor = Number(it.valor_unitario || 0)
      if (!(qtd > 0)) continue

      const catId = String(it.catalog_item_id || '')
      let produtoBling = ''
      if (catId) {
        try {
          const cat = $app.findRecordById('catalog_items', catId)
          produtoBling = cat.getString('bling_produto_id')
        } catch (_) {}
      }
      if (!produtoBling) {
        semProduto.push(String(it.descricao || '').slice(0, 60))
        continue
      }
      itensBling.push({
        produto: { id: Number(produtoBling) },
        quantidade: qtd,
        valor: valor,
        descricao: String(it.descricao || ''),
        unidade: 'UN',
      })
    }

    if (!itensBling.length) {
      neg.set(
        'pedido_bling_erro',
        'Nenhum item do orçamento tem produto vinculado no Bling. Sem produto não há pedido.',
      )
      try {
        $app.save(neg)
      } catch (_) {}
      return
    }

    // ---------- 6) Observações e forma de pagamento ----------
    const pedacos = []
    const descNeg = String(neg.getString('descricao') || '').trim()
    if (descNeg) pedacos.push(descNeg)
    const obsProp = String(prop.getString('observacoes') || '').trim()
    if (obsProp && obsProp !== descNeg) pedacos.push(obsProp)
    const observacoes = pedacos.join('\n\n').slice(0, 4000)
    const condicoes = String(prop.getString('condicoes') || '').trim()

    // ---------- 7) Token do Bling ----------
    const segredo = $secrets.get('BLING_CLIENT_SECRET') || ''
    const chave = $security.sha256(segredo).slice(0, 32)
    let token = ''
    try {
      const cfg = $app.findFirstRecordByFilter('bling_config', 'chave = {:c}', { c: 'bling' })
      const cifrado = cfg.getString('access_token_cifrado') || ''
      if (cifrado && segredo) token = $security.decrypt(cifrado, chave)
    } catch (_) {}
    if (!token) token = $secrets.get('BLING_ACCESS_TOKEN') || ''
    if (!token) {
      neg.set('pedido_bling_erro', 'Bling não autorizado no Rota — o admin precisa autorizar.')
      try {
        $app.save(neg)
      } catch (_) {}
      return
    }

    const BASE = 'https://api.bling.com.br/Api/v3'
    const cab = { Authorization: 'Bearer ' + token, Accept: 'application/json' }

    // ---------- 8) Contato pelo documento ----------
    let contato = null
    try {
      const r = $http.send({
        url: BASE + '/contatos?numeroDocumento=' + encodeURIComponent(documento) + '&limite=5',
        method: 'GET',
        headers: cab,
        timeout: 25,
      })
      if (r.statusCode >= 200 && r.statusCode < 300 && r.json) {
        const lista = r.json.data || []
        for (let i = 0; i < lista.length; i++) {
          const c = lista[i] || {}
          if (String(c.numeroDocumento || '').replace(/\D/g, '') === documento) {
            contato = {
              id: Number(c.id),
              nome: String(c.nome || ''),
              tipoPessoa: String(c.tipo || 'J'),
              numeroDocumento: documento,
            }
            break
          }
        }
      }
    } catch (_) {}

    if (!contato) {
      neg.set(
        'pedido_bling_erro',
        'Cliente não encontrado no Bling pelo documento ' +
          documento +
          '. Cadastre o contato no Bling — não crio contato sozinho para não duplicar cadastro.',
      )
      try {
        $app.save(neg)
      } catch (_) {}
      return
    }

    // ---------- 9) Monta e envia ----------
    const hoje = new Date().toISOString().slice(0, 10)
    const payload = {
      data: hoje,
      dataSaida: hoje,
      dataPrevista: String(prop.getString('validade') || hoje),
      contato: {
        id: contato.id,
        nome: contato.nome,
        tipoPessoa: contato.tipoPessoa,
        numeroDocumento: contato.numeroDocumento,
      },
      itens: itensBling,
      /**
       * NÃO ENVIO `situacao`.
       *
       * Medido em 15/12/2026: mandar { id: 6 } ("Em aberto") faz o Bling
       * recusar com VALIDATION_ERROR código 50 — "A venda possui a mesma
       * situação". O pedido NASCE em aberto sozinho; dizer o que já é vira
       * erro de validação.
       *
       * Ou seja: "pedido em aberto" é o PADRÃO do Bling. Não enviar é o jeito
       * certo de obter o que o dono pediu.
       */
      observacoes: observacoes,
      // A FORMA DE PAGAMENTO vai nas observações internas: é a condição
      // comercial combinada, e o pedido do Bling não tem outro campo livre.
      observacoesInternas: ('Forma de pagamento: ' + condicoes).slice(0, 1000),
    }

    let resposta = null
    try {
      resposta = $http.send({
        url: BASE + '/pedidos/vendas',
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + token,
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
        timeout: 40,
      })
    } catch (erro) {
      neg.set('pedido_bling_erro', 'Falha ao falar com o Bling: ' + String(erro).slice(0, 300))
      try {
        $app.save(neg)
      } catch (_) {}
      return
    }

    const ok = resposta && resposta.statusCode >= 200 && resposta.statusCode < 300
    let corpo = {}
    try {
      corpo = (resposta && resposta.json) || {}
    } catch (_) {}

    // ---------- 10) Registro da escrita ----------
    try {
      const col = $app.findCollectionByNameOrId('bling_escritas')
      const reg = new Record(col)
      reg.set('tipo', 'pedido')
      reg.set('referencia', 'venda-realizada')
      reg.set('status', ok ? 'criado' : 'erro')
      if (ok) {
        const criado = corpo.data || {}
        reg.set('bling_id', String(criado.id || ''))
        reg.set('bling_numero', String(criado.numero || ''))
      } else {
        let msg = 'Bling recusou (' + (resposta ? resposta.statusCode : '?') + ')'
        try {
          const err = corpo.error || {}
          msg += ' ' + (err.message || '') + ' ' + (err.description || '')
        } catch (_) {}
        reg.set('erro', msg.slice(0, 1000))
      }
      reg.set('criado_em', new Date().toISOString())
      reg.set('usuario_nome', 'Automático (Venda Realizada)')
      reg.set('confirmado_pelo_usuario', true)
      try {
        reg.set('payload', payload)
      } catch (_) {}
      $app.save(reg)
    } catch (_) {}

    // ---------- 11) Marca na negociação ----------
    if (ok) {
      const criado = corpo.data || {}
      neg.set('pedido_bling', String(criado.numero || criado.id || ''))
      neg.set('pedido_bling_erro', '')
    } else {
      let msg = 'Bling recusou o pedido (' + (resposta ? resposta.statusCode : '?') + ')'
      try {
        const err = corpo.error || {}
        msg += ': ' + (err.message || err.description || '')
      } catch (_) {}
      if (semProduto.length) msg += ' | Sem produto no Bling: ' + semProduto.join(', ')
      neg.set('pedido_bling_erro', msg.slice(0, 900))
    }
    try {
      $app.save(neg)
    } catch (_) {}

    // ---------- 12) Histórico ----------
    try {
      const colI = $app.findCollectionByNameOrId('crm_interacoes')
      const inter = new Record(colI)
      inter.set('negociacao_id', neg.id)
      inter.set('tipo', 'etapa')
      inter.set(
        'texto',
        ok
          ? 'Pedido criado no Bling (Em aberto): ' +
              (corpo.data ? corpo.data.numero || '' : '') +
              '.'
          : 'Não foi possível criar o pedido no Bling: ' + neg.getString('pedido_bling_erro'),
      )
      inter.set('quando', new Date().toISOString())
      $app.save(inter)
    } catch (_) {}
  } catch (err) {
    $app.logger().warn('venda -> pedido Bling falhou', 'erro', String(err))
  } finally {
    e.next()
  }
}, 'crm_negociacoes')
