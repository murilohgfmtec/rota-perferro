/// <reference path="../pb_data/types.d.ts" />

/**
 * VENDA REALIZADA -> PEDIDO EM ABERTO NO BLING (dono, 15/12/2026).
 *
 * PEDIDO: "Criar um pedido em aberto no bling sempre que a negociação virar
 * Venda realizada. O pedido deve conter as observações da negociação e a forma
 * de pagamento conforme o orçamento."
 *
 * ---------------------------------------------------------------------------
 * O QUE FALHOU (16/12/2026) — relato do dono: "o vendedor Régis colocou duas
 * negociações em Venda realizada ... mas não criou o pedido de venda em aberto
 * no bling."
 *
 * MEDIDO: as duas ficaram com
 *   pedido_bling_erro = "Nenhum item do orçamento tem produto vinculado no Bling."
 *
 * CAUSA RAIZ, em cadeia:
 *
 *  1) O item do orçamento não tinha `catalog_item_id`. Quando o vendedor digita
 *     a descrição à mão ("Visita técnica (inspeção/laudo)"), o item nasce SEM
 *     vínculo com o catálogo — e o Bling exige o id do PRODUTO, não texto.
 *
 *  2) O catálogo não tem `bling_produto_id` nos serviços: dos 132 itens, 45
 *     estavam sem vínculo e 29 deles são SERVIÇO. No Bling esses produtos
 *     EXISTEM ("VISITA TÉCNICA" 16107903891, "MÃO DE OBRA" 15994159073).
 *
 * CORREÇÕES:
 *  A) VÍNCULO AUTOMÁTICO em três degraus, do mais seguro ao menos:
 *     1. nome exato do catálogo (sem acento/caixa/pontuação);
 *     2. nome do catálogo contido na descrição do item — vale o MAIS LONGO que
 *        couber, senão "MÃO DE OBRA DA TROCA DE BOMBA" casaria com "MÃO DE OBRA";
 *     3. código de modelo em comum (SB2700, CP1500) — só quando aparece em UM
 *        ÚNICO item do catálogo. Código repetido não identifica nada.
 *     Nunca por semelhança de texto solta: produto errado fatura errado.
 *
 *  B) NUNCA PEDIDO PARCIAL. Antes mandava os itens que tinham produto e deixava
 *     o resto fora, anotando. O pedido do Bling é a fonte da verdade do
 *     faturamento: sair com menos itens que a venda é pior que não sair. Agora,
 *     se UM item ficar sem produto, o pedido NÃO é criado.
 *
 *  C) MENSAGEM QUE DIZ O QUE FAZER. O vendedor lia "Nenhum item tem produto
 *     vinculado no Bling" e não sabia o que fazer. Agora a mensagem nomeia o
 *     item, diz se ele existe no catálogo e instrui o que vincular.
 *
 * POR QUE NÃO CRIO PRODUTO NO BLING SOZINHO: é escrita no cadastro fiscal do
 * cliente. "VISITA TÉCNICA" duplicado aparece na nota e no estoque. Quem decide
 * o que é produto é o dono; o hook avisa e espera.
 *
 * TRAVAS QUE SE MANTÊM: cria uma vez só (`pedido_bling`); falha não derruba a
 * venda; não cria contato (procura pelo CNPJ/CPF e para se não achar).
 *
 * ARMADILHAS DO JSVM: tudo inline (sem função de topo); `e.next()` sempre;
 * campo `json` se lê com getString + JSON.parse.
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

    // ---------- 5) Itens: orçamento -> catálogo -> produto do Bling ----------

    const normalizar = function (txt) {
      let s = String(txt || '').toUpperCase()
      s = s
        .replace(/[ÁÀÂÃÄ]/g, 'A')
        .replace(/[ÉÈÊË]/g, 'E')
        .replace(/[ÍÌÎÏ]/g, 'I')
        .replace(/[ÓÒÔÕÖ]/g, 'O')
        .replace(/[ÚÙÛÜ]/g, 'U')
        .replace(/Ç/g, 'C')
        .replace(/[^A-Z0-9 ]/g, ' ')
      return s.replace(/\s+/g, ' ').trim()
    }
    const compactar = function (txt) {
      return normalizar(txt).replace(/[^A-Z0-9]/g, '')
    }
    const codigosDe = function (txt) {
      return (
        String(txt || '')
          .toUpperCase()
          .match(/[A-Z]{1,4}[0-9]{3,5}/g) || []
      )
    }

    const porNome = {}
    const porCompacto = {}
    const porCodigoModelo = {}
    const nomesCatalogo = []
    try {
      const catalogo = $app.findRecordsByFilter('catalog_items', 'active = true', '', 1000, 0)
      for (let i = 0; i < catalogo.length; i++) {
        const brutoNome = catalogo[i].getString('name')
        const nomeN = normalizar(brutoNome)
        const nomeC = compactar(brutoNome)
        if (nomeN) {
          porNome[nomeN] = catalogo[i]
          nomesCatalogo.push(nomeN)
        }
        if (nomeC) porCompacto[nomeC] = catalogo[i]
        const cods = codigosDe(brutoNome)
        for (let c2 = 0; c2 < cods.length; c2++) {
          if (!porCodigoModelo[cods[c2]]) porCodigoModelo[cods[c2]] = []
          porCodigoModelo[cods[c2]].push(catalogo[i])
        }
      }
    } catch (_) {}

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

      // Degrau 0: o item já aponta para o catálogo (vendedor escolheu da lista).
      let cat = null
      const catId = String(it.catalog_item_id || '')
      if (catId) {
        try {
          cat = $app.findRecordById('catalog_items', catId)
        } catch (_) {
          cat = null
        }
      }

      const nomeIt = normalizar(it.descricao)

      // Degrau 1: nome exato.
      if (!cat) cat = porNome[nomeIt] || porCompacto[compactar(it.descricao)] || null

      // Degrau 2: nome do catálogo contido na descrição — o MAIS LONGO.
      if (!cat) {
        let melhor = null
        let melhorLen = 0
        for (let n = 0; n < nomesCatalogo.length; n++) {
          const nomeCat = nomesCatalogo[n]
          if (nomeCat.length <= melhorLen) continue
          if ((' ' + nomeIt + ' ').indexOf(' ' + nomeCat + ' ') >= 0) {
            melhor = porNome[nomeCat]
            melhorLen = nomeCat.length
          }
        }
        if (melhor) cat = melhor
      }

      // Degrau 3: código de modelo em comum, só se identificar UM item.
      if (!cat) {
        const noItem = codigosDe(it.descricao)
        for (let q = 0; q < noItem.length && !cat; q++) {
          const lista = porCodigoModelo[noItem[q]] || []
          if (lista.length === 1) cat = lista[0]
        }
      }

      let produtoBling = ''
      if (cat) produtoBling = String(cat.getString('bling_produto_id') || '')

      if (!produtoBling) {
        semProduto.push({
          descricao: String(it.descricao || '').slice(0, 70),
          tem_catalogo: Boolean(cat),
          nome_catalogo: cat ? cat.getString('name') : '',
        })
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

    /**
     * NUNCA PEDIDO PARCIAL (correção B).
     *
     * Antes: mandava só os itens com produto e deixava o resto fora, anotando.
     * Isso fazia o pedido do Bling sair com valor MENOR que a venda — e o Bling é
     * a fonte da verdade do faturamento. Melhor não criar nada e avisar do que
     * criar um pedido incompleto que alguém vai faturar sem perceber.
     */
    if (!itensBling.length || semProduto.length > 0) {
      let motivo =
        semProduto.length === 0
          ? 'O orçamento não tem item nenhum para faturar no Bling.'
          : 'Pedido NÃO criado: ' + semProduto.length + ' item(ns) sem produto no Bling — '
      if (semProduto.length) {
        const partes = []
        for (let k = 0; k < semProduto.length; k++) {
          const sp = semProduto[k]
          let texto = '"' + sp.descricao + '"'
          if (sp.tem_catalogo) {
            texto +=
              ' (existe no catálogo como "' + sp.nome_catalogo + '" mas sem vínculo no Bling)'
          } else {
            texto += ' (não encontrado no catálogo do Rota)'
          }
          partes.push(texto)
        }
        motivo += partes.join('; ')
        motivo +=
          '. Para destravar: cadastre ou vincule esse item no Catálogo com o produto do Bling ' +
          'correspondente. Depois é só abrir e salvar a negociação novamente.'
      }
      neg.set('pedido_bling_erro', motivo.slice(0, 1000))
      try {
        $app.save(neg)
      } catch (_) {}

      // Registra no histórico da negociação: é o que o vendedor vê na tela.
      try {
        const colI = $app.findCollectionByNameOrId('crm_interacoes')
        const inter = new Record(colI)
        inter.set('negociacao_id', neg.id)
        inter.set('tipo', 'sistema')
        inter.set('texto', 'Pedido no Bling não foi criado. ' + motivo.slice(0, 700))
        inter.set('autor_nome', 'Rota')
        inter.set('quando', new Date().toISOString())
        $app.save(inter)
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
       * situação". O pedido NASCE em aberto sozinho.
       */
      observacoes: observacoes,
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
