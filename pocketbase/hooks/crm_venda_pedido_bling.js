/// <reference path="../pb_data/types.d.ts" />

/**
 * VENDA REALIZADA -> PEDIDO EM ABERTO NO BLING (dono, 15/12/2026).
 *
 * PEDIDO: "Criar um pedido em aberto no bling sempre que a negociação virar
 * Venda realizada. O pedido deve conter as observações da negociação e a forma
 * de pagamento conforme o orçamento."
 *
 * ---------------------------------------------------------------------------
 * O QUE FALHOU DE VERDADE (16/12/2026) — relato do dono:
 * "O vendedor Régis colocou duas negociações em Venda realizada, a OS não foi
 * criada automaticamente, a OP não criou o que está correto já que é serviço e
 * não instalação, mas não criou o pedido de venda em aberto no bling."
 *
 * MEDIDO: as duas negociações ficaram com
 *   pedido_bling_erro = "Nenhum item do orçamento tem produto vinculado no Bling."
 *
 * CAUSA RAIZ — e eram DUAS, em cadeia:
 *
 *  1) O item do orçamento não tinha `catalog_item_id`. Quando o vendedor digita
 *     a descrição à mão ("Visita técnica (inspeção/laudo)"), o item nasce SEM
 *     vínculo com o catálogo — e o Bling exige o id do PRODUTO, não texto. Este
 *     hook só sabia caminhar `catalog_item_id` -> `bling_produto_id`, então
 *     desistia.
 *
 *  2) O catálogo não tem `bling_produto_id` nos serviços. Medi: dos 132 itens do
 *     catálogo, 45 não tinham vínculo, e 29 deles são SERVIÇO (mão de obra,
 *     visita técnica, manutenção preventiva/corretiva). No Bling esses produtos
 *     EXISTEM — "VISITA TÉCNICA" id 16107903891, "MANUTENÇÃO PREVENTIVA" id
 *     16573152825, "MÃO DE OBRA" id 15994159073. Só faltava o vínculo.
 *
 * TRÊS CORREÇÕES (todas medidas antes de escrever):
 *
 *  A) VÍNCULO AUTOMÁTICO POR NOME. Se o item não tem `catalog_item_id`, procuro
 *     no catálogo pelo NOME exato (sem acento, sem caixa, sem pontuação). Não
 *     faço casamento por semelhança: produto errado no pedido fatura errado.
 *
 *  B) NUNCA PEDIDO PARCIAL. A regra antiga mandava os itens que tinham produto e
 *     deixava o resto de fora, anotando. Isso é pior que não criar: o pedido do
 *     Bling é a fonte da verdade do faturamento e sairia com menos itens que a
 *     venda. Agora, se UM item não tiver produto, o pedido NÃO é criado e o
 *     motivo fica escrito na negociação (`pedido_bling_erro`) e no histórico.
 *
 *  C) MENSAGEM QUE DIZ O QUE FAZER. O vendedor lia "Nenhum item tem produto
 *     vinculado no Bling" e não sabia o que fazer. Agora a mensagem nomeia o
 *     item, diz se existe no catálogo e instrui o que cadastrar.
 *
 * POR QUE NÃO CRIO O PRODUTO NO BLING SOZINHO: criar produto é escrita no
 * cadastro fiscal do cliente. Um "VISITA TÉCNICA" duplicado aparece na nota e no
 * estoque. Quem decide o que é produto é o dono; o hook avisa e espera.
 *
 * TRAVAS QUE SE MANTÊM:
 *   1. SÓ CRIA UMA VEZ. Com `pedido_bling` preenchido, não manda de novo.
 *   2. FALHA NÃO DERRUBA A VENDA. O vendedor fechou, isso é fato; o erro fica
 *      registrado.
 *   3. NÃO CRIA CONTATO. Procura pelo CNPJ/CPF; sem contato, para e avisa.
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

    /**
     * Índice do catálogo por nome normalizado, montado UMA vez.
     *
     * Normalização: maiúsculas, sem acento, só letras e números. "MÃO DE OBRA
     * TROCA DE HÉLICE" e "MAO DE OBRA TROCA DE HELICE" casam; "CORREIA A57" e
     * "CORREIA A58" NÃO casam, que é o comportamento certo.
     */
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

    const porNome = {}
    const porCompacto = {}
    try {
      const catalogo = $app.findRecordsByFilter('catalog_items', 'active = true', '', 1000, 0)
      for (let i = 0; i < catalogo.length; i++) {
        const nomeN = normalizar(catalogo[i].getString('name'))
        const nomeC = compactar(catalogo[i].getString('name'))
        if (nomeN) porNome[nomeN] = catalogo[i]
        if (nomeC) porCompacto[nomeC] = catalogo[i]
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

      /**
       * CAMINHO 1: o item já aponta para o catálogo (vendedor escolheu da lista).
       * CAMINHO 2 (NOVO): o item foi digitado à mão; procuro pelo NOME EXATO no
       * catálogo. Só o nome idêntico normalizado — sem semelhança parcial.
       */
      let cat = null
      const catId = String(it.catalog_item_id || '')
      if (catId) {
        try {
          cat = $app.findRecordById('catalog_items', catId)
        } catch (_) {
          cat = null
        }
      }
      if (!cat) {
        const nomeIt = normalizar(it.descricao)
        cat = porNome[nomeIt] || porCompacto[compactar(it.descricao)] || null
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
