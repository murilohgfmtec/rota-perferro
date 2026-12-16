/// <reference path="../pb_data/types.d.ts" />

/**
 * VENDA REALIZADA -> PEDIDO EM ABERTO NO BLING (dono, 15/12/2026).
 *
 * PEDIDO: "Criar um pedido em aberto no bling sempre que a negociação virar
 * Venda realizada. O pedido deve conter as observações da negociação e a forma
 * de pagamento conforme o orçamento."
 *
 * ---------------------------------------------------------------------------
 * O QUE FALHOU (16/12/2026) — dono: "o vendedor Régis colocou duas negociações
 * em Venda realizada ... mas não criou o pedido de venda em aberto no bling."
 *
 * CAUSA RAIZ, em cadeia:
 *  1) O item do orçamento não tinha `catalog_item_id`: quando o vendedor digita
 *     a descrição à mão ("Visita técnica (inspeção/laudo)"), o item nasce SEM
 *     vínculo com o catálogo — e o Bling exige o id do PRODUTO, não texto.
 *  2) O catálogo não tem `bling_produto_id` nos serviços: dos 132 itens, 45
 *     estavam sem vínculo e 29 deles são SERVIÇO. No Bling esses produtos
 *     EXISTEM ("VISITA TÉCNICA" 16107903891, "MÃO DE OBRA" 15994159073).
 *
 * CORREÇÕES: vínculo automático em três degraus (nome exato → nome do catálogo
 * contido na descrição, o mais longo → código de modelo único); NUNCA pedido
 * parcial; e mensagem que diz o que fazer.
 *
 * ---------------------------------------------------------------------------
 * VENDEDOR NO PEDIDO (dono, 16/12/2026 — segunda rodada):
 * "O pedido aberto no bling ficou correto, exceto que ele não colocou o
 * vendedor, coloquei agora o regis manualmente nos pedidos."
 *
 * O pedido de venda do Bling TEM campo próprio de vendedor (`vendedor.id`), e o
 * id vem de um cadastro de VENDEDORES separado do cadastro de contatos. Eu não
 * mandava esse campo, então o pedido nascia sem comissão e o dono escolhia a
 * pessoa na mão, pedido por pedido.
 *
 * DE ONDE VEM O ID: do espelho `bling_vendedores`, alimentado pela rota
 * `/bling/vendedores/sincronizar`. NÃO consulto o Bling aqui de propósito: este
 * hook já faz duas chamadas (contato e pedido), e uma terceira aumenta a chance
 * de 504 no gateway e de bater no limite de 3 req/s — já aconteceu neste fluxo.
 *
 * QUEM É O VENDEDOR: o `responsavel_id` da negociação, que é quem fechou a
 * venda. NÃO é o `tecnico_padrao_id` — esse é quem executa o serviço.
 *
 * ⚠ FILTRO DO CATÁLOGO: uso 'id != ""' e não 'active = true'.
 * Aprendi medindo: `active = true` devolvia lista VAZIA dentro do hook e a
 * conciliação não acontecia, embora a mesma consulta pela API respondesse 131
 * registros. É a armadilha do filtro no JSVM — o padrão comprovado no projeto
 * (usado em `bling_produtos.js`) é 'id != ""'.
 *
 * POR QUE NÃO CRIO PRODUTO NO BLING SOZINHO: é escrita no cadastro fiscal do
 * cliente. "VISITA TÉCNICA" duplicado aparece na nota e no estoque.
 *
 * TRAVAS: cria uma vez só (`pedido_bling`); falha não derruba a venda; não cria
 * contato (procura pelo CNPJ/CPF e para se não achar).
 *
 * ARMADILHAS DO JSVM: tudo inline (sem função de topo); `e.next()` sempre;
 * campo `json` se lê com getString + JSON.parse.
 */
onRecordAfterUpdateSuccess((e) => {
  try {
    const neg = e.record

    // ---------- 1) É venda ganha? ----------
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
      // ATENÇÃO: 'id != ""' e não 'active = true' — ver nota do topo.
      const catalogo = $app.findRecordsByFilter('catalog_items', 'id != ""', '', 1000, 0)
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
    } catch (err) {
      $app.logger().warn('pedido Bling: falha ao indexar catalogo', 'erro', String(err))
    }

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
      // "MÃO DE OBRA DA TROCA DE BOMBA" contém "MÃO DE OBRA"; escolher o mais
      // longo evita casar com o genérico.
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
     * NUNCA PEDIDO PARCIAL.
     *
     * Antes mandava só os itens com produto e deixava o resto fora, anotando.
     * O pedido do Bling é a fonte da verdade do faturamento: sair com menos
     * itens que a venda é pior que não sair. Se um item ficar sem produto, o
     * pedido NÃO é criado.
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
          'correspondente; depois abra a negociação, confira o orçamento e salve de novo.'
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

    // ---------- 5b) Vendedor do Bling (dono, 16/12/2026) ----------
    /**
     * PEDIDO: "O pedido aberto no bling ficou correto, exceto que ele não
     * colocou o vendedor, coloquei agora o regis manualmente nos pedidos."
     *
     * O pedido de venda do Bling tem campo PRÓPRIO de vendedor (`vendedor.id`),
     * e esse id vem de um cadastro separado do de contatos. Sem ele o pedido
     * nasce sem comissão e alguém escolhe a pessoa na mão em cada pedido.
     *
     * DE ONDE VEM O ID: do espelho `bling_vendedores`, alimentado pela rota
     * `/bling/vendedores/sincronizar`. NÃO consulto o Bling aqui de propósito:
     * este hook já faz duas chamadas (contato e pedido) e uma terceira aumenta
     * a chance de 504/limite de 3 req/s — já aconteceu neste fluxo.
     *
     * QUEM É O VENDEDOR: o `responsavel_id` da negociação, que é quem fechou a
     * venda. NÃO é o `tecnico_padrao_id` — esse é quem executa o serviço.
     *
     * SE NÃO ACHAR O VÍNCULO: mando o pedido SEM vendedor, em vez de travar a
     * venda. Venda sem comissão se corrige no Bling em dois cliques; venda que
     * não vira pedido trava o faturamento.
     */
    /**
     * VENDEDOR DO PEDIDO — lido do cadastro da pessoa (16/12/2026).
     *
     * A primeira tentativa foi um espelho de vendedores do Bling casado por
     * nome. Medi e não funcionou: 10 vendedores gravados e nenhum vínculo
     * confiável — casar nome é frágil ("REGIS" x "REGIS HATTANDA") e vendedor
     * errado no pedido é comissão errada.
     *
     * O caminho explícito é melhor: o dono informa, UMA vez por pessoa, o id do
     * vendedor no Bling (`users.bling_vendedor_id`) e o hook só lê. Sem
     * adivinhação, sem sincronização, sem depender de rede.
     *
     * Sem o campo preenchido: o pedido sai SEM vendedor, como antes. Venda sem
     * comissão se corrige no Bling em dois cliques; venda que não vira pedido
     * trava o faturamento.
     */
    let vendedorBling = ''
    let nomeVendedorBling = ''
    try {
      const respId = neg.getString('responsavel_id')
      if (respId) {
        const pessoa = $app.findRecordById('users', respId)
        vendedorBling = String(pessoa.getString('bling_vendedor_id') || '')
        nomeVendedorBling = String(pessoa.getString('name') || '')
      }
    } catch (_) {
      vendedorBling = ''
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
       * VENDEDOR DO PEDIDO (16/12/2026). Só entra quando o vínculo existe:
       * `{ id: 0 }` ou nome vazio fariam o Bling recusar o pedido inteiro por
       * referência inválida — e aí eu perderia a venda para não perder a
       * comissão.
       */
      ...(vendedorBling ? { vendedor: { id: Number(vendedorBling) } } : {}),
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
              '.' +
              (vendedorBling
                ? ' Vendedor: ' + (nomeVendedorBling || vendedorBling) + '.'
                : ' SEM vendedor: nenhum vínculo entre o responsável e um vendedor do Bling' +
                  ' — vincule em Bling › Vendedores para a comissão sair automática.')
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
