/// <reference path="../pb_data/types.d.ts" />

/**
 * VENDA REALIZADA -> PEDIDO EM ABERTO NO BLING (dono, 15/12/2026).
 *
 * PEDIDO: "Criar um pedido em aberto no bling sempre que a negociação virar
 * Venda realizada. O pedido deve conter as observações da negociação e a forma
 * de pagamento conforme o orçamento."
 *
 * ⚠ ESTE HOOK É DA CONTA DA PERFERRO. Venda da GF sai por `crm_venda_gf.js`.
 * A trava está no passo 2b, logo depois de "já criou" — e tem motivo medido:
 * em 18/12/2026, ao virar venda uma negociação da GF MATRIZ, ESTE hook rodou
 * primeiro, criou o pedido na conta da PERFERRO (sem `loja`, que só existe na
 * conta da GF) e marcou `pedido_bling`. O hook da GF então encontrou o campo
 * preenchido e desistiu. Resultado: pedido na conta errada, sem unidade de
 * negócio — exatamente o defeito que estava sendo corrigido.
 *
 * ---------------------------------------------------------------------------
 * ARMADILHAS DO JSVM: tudo inline (sem função de topo); `e.next()` sempre;
 * campo `json` se lê com getString + JSON.parse.
 */
onRecordAfterUpdateSuccess((e) => {
  try {
    const neg = e.app.findRecordById('crm_negociacoes', e.record.id)
    if (neg.getString('status') !== 'ganha') return

    // ---------- 1) É venda ganha? ----------
    // ---------- 2) Já criou? ----------
    if (neg.getString('pedido_bling')) return

    // ---------- 2b) VENDA DA GF SAI POR OUTRO HOOK ----------
    /**
     * Medido em 18/12/2026: sem esta trava, a venda da GF criava o pedido na
     * conta da Perferro (sem loja) e bloqueava o hook da GF.
     */
    const empresaDaVenda = neg.getString('empresa_id')
    let cnpjEmp = ''
    if (empresaDaVenda) {
      try {
        const emp = e.app.findRecordById('empresa', empresaDaVenda)
        cnpjEmp = emp.getString('cnpj').replace(/\D/g, '')
      } catch (_) {}
    }
    if (cnpjEmp === '48059076000119' || cnpjEmp === '48059076000208') return
    if (cnpjEmp !== '22159872000130') {
      registrarErroEnvioBling(e.app, neg.id, 'A empresa da venda precisa ter um CNPJ válido da Perferro ou da GF antes do envio ao Bling.', '')
      return
    }

    // CRM inline: podeEnviarBling, enviarPedidoBlingProtegido
    function podeEnviarBling(app, negociacaoId) {
      try {
        return !consultarEnvioBling(app, negociacaoId)
      } catch (erro) {
        const mensagem = 'A proteção contra pedidos duplicados do Bling precisa ser verificada antes do envio.'
        app.logger().error('CRM: trava de envio Bling indisponível', 'negociacao', negociacaoId, 'erro', String(erro))
        try { registrarErroEnvioBling(app, negociacaoId, mensagem, '') } catch (_) {}
        return false
      }
    }

    function consultarEnvioBling(app, negociacaoId) {
      const [registro] = app.findRecordsByFilter(
        'bling_escritas', 'chave_envio_crm = {:chave}', '', 1, 0, { chave: chaveEnvioBling(negociacaoId) },
      )
      return registro || null
    }

    function chaveEnvioBling(negociacaoId) {
      return 'crm:venda:' + negociacaoId
    }

    function registrarErroEnvioBling(app, negociacaoId, mensagem, numero) {
      app.runInTransaction((tx) => {
        const neg = tx.findRecordById('crm_negociacoes', negociacaoId)
        if (neg.getString('pedido_bling')) return
        if (!numero && neg.getString('pedido_bling_erro') === mensagem) return
        if (numero) neg.set('pedido_bling', numero)
        neg.set('pedido_bling_erro', mensagem)
        tx.save(neg)
      })
    }

    function enviarPedidoBlingProtegido(app, neg, tipo, payload, enviar) {
      const referencia = 'Venda Rota ' + neg.id
      payload.observacoesInternas = (referencia + ' · ' + (payload.observacoesInternas || '')).slice(0, 1000)
      const corpoDoEnvio = JSON.stringify(payload)
      const id = reservarEnvioBling(app, neg, tipo, payload, referencia)
      if (!id) return null

      let resposta
      let erroTransporte = false
      try {
        resposta = enviar(corpoDoEnvio)
      } catch (_) {
        erroTransporte = true
      }
      let corpo = {}
      try { corpo = resposta?.json || {} } catch (_) {}
      const codigo = Number(resposta?.statusCode || 0)
      const ok = codigo >= 200 && codigo < 300
      const criado = ok ? corpo.data || {} : {}
      const numero = String(criado.numero || '').trim()
      const erroBling = corpo.error || {}
      const validacao = [400, 422].includes(codigo) && erroBling.type === 'VALIDATION_ERROR'
      const rejeitado = validacao || codigo === 401 || codigo === 403
      const mensagem = numero ? '' : rejeitado
        ? ('Bling recusou o pedido (' + codigo + '): ' + (erroBling.message || erroBling.description || 'confira os dados e a autorização.')).slice(0, 900)
        : 'Pedido sem confirmação do Bling' + (erroTransporte ? ' por falha de comunicação' : codigo ? ' (HTTP ' + codigo + ')' : '') +
          '. Confira a conta original do Bling pela referência ' + referencia + ' antes de reenviar.'
      const reg = app.findRecordById('bling_escritas', id)
      reg.set('status', numero ? 'criado' : rejeitado ? 'erro' : 'indeterminado')
      reg.set('bling_id', String(criado.id || ''))
      reg.set('bling_numero', numero)
      reg.set('erro', mensagem)
      app.save(reg)
      // Mantém a chave ao salvar a negociação, pois esse salvamento chama os hooks
      // de venda novamente. Só uma rejeição anterior à criação permite liberar.
      registrarErroEnvioBling(app, neg.id, mensagem, numero)
      if (rejeitado) {
        reg.set('chave_envio_crm', '')
        app.save(reg)
      }
      return { ok: !!numero, numero, mensagem }
    }

    function reservarEnvioBling(app, neg, tipo, payload, referencia) {
      let id = ''
      app.runInTransaction((tx) => {
        const atual = tx.findRecordById('crm_negociacoes', neg.id)
        if (atual.getString('status') !== 'ganha' || atual.getString('pedido_bling') ||
            atual.getString('empresa_id') !== neg.getString('empresa_id') ||
            consultarEnvioBling(tx, neg.id)) return
        const col = tx.findCollectionByNameOrId('bling_escritas')
        if (!col.fields.getByName('chave_envio_crm')) throw new Error('Trava de envio Bling não instalada.')
        const reg = new Record(col)
        reg.set('chave_envio_crm', chaveEnvioBling(neg.id))
        reg.set('tipo', tipo)
        reg.set('referencia', referencia)
        reg.set('status', 'enviando')
        reg.set('criado_em', new Date().toISOString())
        reg.set('usuario_nome', 'Automático (Venda Realizada)')
        reg.set('confirmado_pelo_usuario', true)
        reg.set('payload', payload)
        tx.save(reg)
        id = reg.id
      })
      return id
    }
    // Fim CRM inline
    if (!podeEnviarBling(e.app, neg.id)) return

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
    // CRM inline: orcamentoAtual
    function orcamentoAtual(app, negociacao) {
      const [proposta] = app.findRecordsByFilter(
        'crm_propostas',
        'negociacao_id = {:id}',
        '-versao,-criado_em',
        1,
        0,
        { id: negociacao.id },
      )
      return proposta
    }
    // Fim CRM inline
    const prop = orcamentoAtual(e.app, neg)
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
      if (!cat) {
        const desc = normalizar(it.descricao)
        const descC = compactar(it.descricao)
        if (porNome[desc]) cat = porNome[desc]
        if (!cat && porCompacto[descC]) cat = porCompacto[descC]
        if (!cat && desc) {
          // nome do catálogo contido na descrição — o mais longo primeiro
          let melhor = ''
          for (let k = 0; k < nomesCatalogo.length; k++) {
            const n = nomesCatalogo[k]
            if (desc.indexOf(n) >= 0 && n.length > melhor.length) melhor = n
          }
          if (melhor) cat = porNome[melhor]
        }
        if (!cat) {
          const cods = codigosDe(it.descricao)
          for (let c3 = 0; c3 < cods.length && !cat; c3++) {
            const lista = porCodigoModelo[cods[c3]]
            if (lista && lista.length === 1) cat = lista[0]
          }
        }
      }

      let idProduto = ''
      if (cat) idProduto = String(cat.getString('bling_produto_id') || '')

      if (!idProduto) {
        semProduto.push({
          descricao: String(it.descricao || 'item ' + (i + 1)),
          tem_catalogo: !!cat,
          nome_catalogo: cat ? cat.getString('name') : '',
        })
        continue
      }
      itensBling.push({
        produto: { id: Number(idProduto) },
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
     * VENDEDOR DO PEDIDO — lido do cadastro da pessoa (16/12/2026).
     *
     * A primeira tentativa foi um espelho de vendedores do Bling casado por
     * nome. Medi e não funcionou: 10 vendedores gravados e nenhum vínculo
     * confiável — casar nome é frágil ("REGIS" x "REGIS HATTANDA") e vendedor
     * errado no pedido é comissão errada.
     *
     * O caminho explícito é melhor: o dono informa, UMA vez por pessoa, o id do
     * vendedor no Bling (`users.bling_vendedor_id`) e o hook só lê.
     *
     * Sem o campo preenchido: o pedido sai SEM vendedor, como antes.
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
      /**
       * R-13 (18/12/2026): 429 NAO e "cliente nao existe".
       * O AUDITOR BLING mediu tres respostas seguidas mandando cadastrar o
       * contato durante rate-limit — a pessoa ia mexer num cadastro que existia.
       * Aqui o 429 aborta com mensagem propria.
       */
      if (r.statusCode === 429) {
        neg.set(
          'pedido_bling_erro',
          'Limite de requisicoes do Bling (3 por segundo) ao procurar o contato. ' +
            'O cliente NAO foi declarado inexistente e nada foi criado. Salve de novo em alguns segundos.',
        )
        try {
          $app.save(neg)
        } catch (_) {}
        return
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
       * referência inválida.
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

    const resultado = enviarPedidoBlingProtegido(e.app, neg, 'pedido', payload, (body) =>
      $http.send({
        url: BASE + '/pedidos/vendas',
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + token,
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body,
        timeout: 40,
      }),
    )
    if (!resultado) return

    // ---------- 12) Histórico ----------
    try {
      const colI = $app.findCollectionByNameOrId('crm_interacoes')
      const inter = new Record(colI)
      inter.set('negociacao_id', neg.id)
      inter.set('tipo', 'etapa')
      inter.set(
        'texto',
        resultado.ok
          ? 'Pedido criado no Bling (Em aberto): ' +
              resultado.numero +
              '.' +
              (vendedorBling
                ? ' Vendedor: ' + (nomeVendedorBling || vendedorBling) + '.'
                : ' SEM vendedor: nenhum vínculo entre o responsável e um vendedor do Bling' +
                  ' — vincule em Bling › Vendedores para a comissão sair automática.')
          : resultado.mensagem,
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
