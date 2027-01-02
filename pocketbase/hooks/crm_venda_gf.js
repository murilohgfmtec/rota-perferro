/// <reference path="../pb_data/types.d.ts" />

/**
 * VENDA DA GF -> PEDIDO EM ABERTO NO BLING DA GF.
 *
 * PEDIDO DO DONO:
 *   1. "Negociação de serviço precisa gerar pedido em aberto no bling ao virar venda."
 *   2. "Negociação de instalação precisa gerar pedido em aberto no bling e ao
 *      virar venda e criar OS agendada no rota e OP no rota."
 *
 * POR QUE UM HOOK SEPARADO DO `crm_venda_pedido_bling.js`
 *
 * O hook que já existe escreve SEMPRE na conta da Perferro. Apenas "deixar" a
 * venda da GF cair ali faria o pedido sair na conta errada. Este hook trata AS
 * VENDAS DA GF; a Perferro tem uma trava em `crm_venda_pedido_bling.js` que
 * impede o hook dela de agir quando a empresa é a GF.
 *
 * A LOJA E A UNIDADE DE NEGÓCIO (o ponto que o dono apontou)
 *
 * Medido no Bling em 18/12/2026, lendo os pedidos existentes:
 *   - o campo é `loja: { id, unidadeNegocio: { id } }`; não existe campo texto;
 *   - a API v3 não expõe /lojas nem /unidades-negocio (404 nos dois);
 *   - só duas combinações aparecem preenchidas nos 61 pedidos de 2026 da GF:
 *       loja 204479969 · unidade 1403903 -> todos os clientes do MATO GROSSO
 *           => FILIAL (48.059.076/0002-08)
 *       loja 204479969 · unidade 1403881 -> pedidos da própria GF matriz
 *           => MATRIZ (48.059.076/0001-19)
 *   - 46 dos 61 pedidos estão com loja 0 / unidade 0: o defeito em si.
 *
 * A LOJA é a mesma nas duas ("GF CLIMATIZAÇÃO"). Quem separa matriz de filial é
 * a UNIDADE DE NEGÓCIO, escolhida pelo CNPJ da EMPRESA DA NEGOCIAÇÃO.
 *
 * ARMADILHAS DO JSVM respeitadas: nada de função no topo; `json` por
 * getString+JSON.parse; filtro 'id != ""'; nenhum laço de espera; `e.next()`
 * sempre.
 */
onRecordAfterUpdateSuccess((e) => {
  try {
    const neg = e.app.findRecordById('crm_negociacoes', e.record.id)

    // ---------- 1) virou venda? ----------
    if (neg.getString('status') !== 'ganha') return

    // ---------- 2) já tem pedido? ----------
    if (neg.getString('pedido_bling')) return

    // ---------- 3) é da GF? ----------
    const empresaId = neg.getString('empresa_id')
    if (!empresaId) return

    let empresa = null
    try {
      empresa = $app.findRecordById('empresa', empresaId)
    } catch (_) {
      return
    }
    const cnpjEmpresa = String(empresa.getString('cnpj') || '').replace(/\D/g, '')

    let unidadeNegocio = 0
    let nomeUnidade = ''
    if (cnpjEmpresa === '48059076000119') {
      unidadeNegocio = 1403881
      nomeUnidade = 'GF CLIMATIZACAO LTDA (matriz PR)'
    } else if (cnpjEmpresa === '48059076000208') {
      unidadeNegocio = 1403903
      nomeUnidade = 'GF CLIMATIZACAO LTDA (filial MT)'
    } else {
      return // Perferro ou outra: não é deste hook
    }
    const LOJA_GF = 204479969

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

    // ---------- 4) cliente ----------
    const clientId = neg.getString('client_id')
    if (!clientId) return
    let cliente = null
    try {
      cliente = $app.findRecordById('clients', clientId)
    } catch (_) {
      return
    }
    const documento = String(cliente.getString('document') || '').replace(/\D/g, '')
    const registrarErro = function (msg) {
      const mensagem = String(msg).slice(0, 900)
      if (neg.getString('pedido_bling_erro') === mensagem) return
      neg.set('pedido_bling_erro', mensagem)
      try {
        $app.save(neg)
      } catch (_) {}
    }
    if (!documento) {
      registrarErro('Cliente sem CNPJ/CPF: o Bling exige contato identificado.')
      return
    }

    // ---------- 5) orçamento ----------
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
      registrarErro('Negociação sem orçamento: não há o que faturar no Bling.')
      return
    }

    // ---------- 6) itens: descrição -> código de produto ----------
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
    const semCodigo = []
    for (let i = 0; i < bruto.length; i++) {
      const it = bruto[i] || {}
      const qtd = Number(it.quantidade || 0)
      if (!(qtd > 0)) continue
      const valor = Number(it.valor_unitario || 0)
      let codigo = String(it.produto_codigo || it.codigo || '').trim()
      if (!codigo) {
        const catId = String(it.catalog_item_id || '')
        if (catId) {
          try {
            const cat = $app.findRecordById('catalog_items', catId)
            codigo = String(cat.getString('code') || cat.getString('name') || '').trim()
          } catch (_) {}
        }
      }
      if (!codigo) {
        semCodigo.push(String(it.descricao || 'item ' + (i + 1)))
        continue
      }
      itensBling.push({
        produto_codigo: codigo,
        quantidade: qtd,
        valor: valor,
        descricao: String(it.descricao || ''),
      })
    }

    if (!itensBling.length || semCodigo.length > 0) {
      registrarErro(
        'Pedido NÃO criado: ' +
          (semCodigo.length
            ? semCodigo.length +
              ' item(ns) sem código de produto para o Bling da GF: ' +
              semCodigo.join('; ') +
              '. Vincule o item ao catálogo (com código) e salve de novo.'
            : 'o orçamento não tem item para faturar.'),
      )
      return
    }

    // ---------- 7) observações ----------
    const pedacos = []
    const descNeg = String(neg.getString('descricao') || '').trim()
    if (descNeg) pedacos.push(descNeg)
    const obsProp = String(prop.getString('observacoes') || '').trim()
    if (obsProp && obsProp !== descNeg) pedacos.push(obsProp)
    const observacoes = pedacos.join('\n\n').slice(0, 4000)
    const condicoes = String(prop.getString('condicoes') || '').trim()

    // ---------- 8) token da GF ----------
    const segredo = $secrets.get('BLING_GF_CLIENT_SECRET') || ''
    if (!segredo) {
      registrarErro('Bling da GF sem secret configurado (BLING_GF_CLIENT_SECRET).')
      return
    }
    const chave = $security.sha256(segredo).slice(0, 32)
    let token = ''
    try {
      const cfg = $app.findFirstRecordByFilter('bling_config', 'chave = {:c}', { c: 'bling_gf' })
      const cifrado = cfg.getString('access_token_cifrado') || ''
      if (cifrado) token = $security.decrypt(cifrado, chave)
    } catch (_) {}
    if (!token) {
      registrarErro('Bling da GF sem token válido. Reautorize a conta da GF.')
      return
    }

    const BASE = 'https://api.bling.com.br/Api/v3'
    const cab = { Authorization: 'Bearer ' + token, Accept: 'application/json' }

    // ---------- 9) contato na conta da GF ----------
    let contato = null
    try {
      const r = $http.send({
        url: BASE + '/contatos?numeroDocumento=' + encodeURIComponent(documento) + '&limite=5',
        method: 'GET',
        headers: cab,
        timeout: 25,
      })
      if (r.statusCode === 401) {
        registrarErro('Bling da GF recusou o token (401). Reautorize a conta da GF.')
        return
      }
      /**
       * 429 NÃO É "CLIENTE NÃO EXISTE" (corrigido 18/12/2026).
       *
       * O Bling limita a 3 req/s. Numa venda o hook faz contato + produto +
       * pedido. O 429 aparecia na PRIMEIRA chamada e eu tratava o retorno
       * vazio como "contato não encontrado", mandando cadastrar um cliente
       * que já existe. Mensagem ERRADA é pior que erro: faz a pessoa mexer no
       * cadastro sem necessidade.
       */
      if (r.statusCode === 429) {
        registrarErro(
          'Bling da GF limitou as requisicoes (3/s) ao procurar o cliente. Nada foi criado. ' +
            'Abra a negociacao e salve de novo em alguns segundos: a venda continua em ' +
            'Venda Realizada e o pedido sera criado.',
        )
        return
      }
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
      registrarErro(
        'Cliente não encontrado no Bling da GF pelo documento ' +
          documento +
          '. Cadastre o contato na conta da GF: não crio contato sozinho para não duplicar.',
      )
      return
    }

    // ---------- 10) abre o pedido ----------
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
      itens: [],
      /**
       * LOJA + UNIDADE DE NEGÓCIO — o campo que o dono mandou preencher.
       * Sem ele o pedido nasce com loja 0, como 46 dos 61 pedidos de 2026.
       */
      loja: { id: LOJA_GF, unidadeNegocio: { id: unidadeNegocio } },
      observacoes: observacoes,
      observacoesInternas: ('Forma de pagamento: ' + condicoes).slice(0, 1000),
    }

    for (let i = 0; i < itensBling.length; i++) {
      const it = itensBling[i]
      const rp = $http.send({
        url: BASE + '/produtos?codigo=' + encodeURIComponent(it.produto_codigo) + '&limite=5',
        method: 'GET',
        headers: cab,
        timeout: 25,
      })
      if (rp.statusCode === 429) {
        registrarErro(
          'Bling da GF limitou as requisicoes (3/s) ao buscar o produto ' +
            it.produto_codigo +
            '. Nada foi criado. Salve de novo em alguns segundos.',
        )
        return
      }
      const arr = rp.statusCode >= 200 && rp.statusCode < 300 ? rp.json.data || [] : []
      let idProduto = 0
      let nomeProduto = ''
      for (let k = 0; k < arr.length; k++) {
        if (String(arr[k].codigo) === it.produto_codigo && arr[k].id) {
          idProduto = Number(arr[k].id)
          nomeProduto = String(arr[k].nome || '')
          break
        }
      }
      if (!idProduto) {
        registrarErro(
          'Produto "' +
            it.produto_codigo +
            '" não existe no Bling da GF. O cadastro da Perferro é outra conta e tem outros ' +
            'IDs: cadastre este produto na conta da GF antes de vender por ela.',
        )
        return
      }
      payload.itens.push({
        produto: { id: idProduto },
        quantidade: it.quantidade,
        valor: it.valor,
        descricao: it.descricao || nomeProduto,
        unidade: 'UN',
      })
    }

    const resultado = enviarPedidoBlingProtegido(e.app, neg, 'pedido_gf', payload, (body) =>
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

    // ---------- 12) histórico ----------
    try {
      const colI = $app.findCollectionByNameOrId('crm_interacoes')
      const inter = new Record(colI)
      inter.set('negociacao_id', neg.id)
      inter.set('tipo', 'etapa')
      inter.set(
        'texto',
        resultado.ok
          ? 'Pedido criado no Bling da GF (Em aberto): ' + resultado.numero + ' · ' + nomeUnidade + '.'
          : resultado.mensagem,
      )
      inter.set('quando', new Date().toISOString())
      $app.save(inter)
    } catch (_) {}
  } catch (err) {
    $app.logger().warn('venda GF -> pedido falhou', 'erro', String(err))
  } finally {
    e.next()
  }
}, 'crm_negociacoes')
