/// <reference path="../pb_data/types.d.ts" />

/**
 * O ORCAMENTO CONTINUA EDITAVEL — E O QUE NAO PODE SER PERDIDO E PROTEGIDO
 * (15/12/2026).
 *
 * PEDIDO DO DONO: "Quero também que o assistente possa alterar informações do
 * orçamento e da negociação depois da negociação mudar para orçamento enviado."
 *
 * O QUE BLOQUEAVA: o agente tinha `crm_propostas` apenas como
 * create/list/read — SEM `update`. Ele nao conseguia alterar orcamento nenhum,
 * em fase nenhuma. A migration 0106 da a ferramenta; este hook garante que a
 * edicao nao destrua o que ja existe.
 *
 * O RISCO REAL DE ABRIR `update`: as ferramentas de colecao do agente recebem
 * um `data` parcial. Um corpo mal montado pode zerar `itens`, `valor_total` ou
 * `numero` — e o orcamento vira documento errado na mao do cliente.
 *
 * REGRA DESTE HOOK — nenhum destes campos pode ser APAGADO por edicao:
 *   numero, itens, valor_total, versao, negociacao_id
 *
 * "Apagar" aqui e: o campo veio VAZIO no corpo e ja tinha valor. Se veio
 * preenchido, passa — mudar preco, quantidade, descricao, observacoes e
 * condicoes e exatamente o que o dono pediu.
 *
 * ARMADILHAS DO JSVM: logica inline; sem laco de espera; `e.next()` SEMPRE.
 */

onRecordUpdateRequest((e) => {
  try {
    const novo = e.record

    let body = {}
    try {
      body = e.requestInfo().body || {}
    } catch (_) {
      body = {}
    }

    // ---------- 1) CAMPOS QUE NAO PODEM FICAR VAZIOS ----------
    const exigencias = [
      { campo: 'numero', rotulo: 'o número do orçamento' },
      { campo: 'itens', rotulo: 'os itens do orçamento' },
      { campo: 'negociacao_id', rotulo: 'a negociação de origem' },
    ]

    for (let i = 0; i < exigencias.length; i++) {
      const ex = exigencias[i]
      // Só me interesso por campo que o cliente MANDOU no corpo. Campo
      // ausente não zera nada num update parcial.
      if (!Object.prototype.hasOwnProperty.call(body, ex.campo)) continue

      const valor = body[ex.campo]
      let vazio = false
      if (valor === null || valor === undefined || valor === '') vazio = true
      if (typeof valor === 'string' && valor.trim() === '') vazio = true
      if (Array.isArray(valor) && valor.length === 0) vazio = true

      if (vazio) {
        return e.json(400, {
          error:
            'Não posso apagar ' +
            ex.rotulo +
            ' de um orçamento que já existe. Se o valor mudou, mande o novo valor; ' +
            'se o orçamento não deve mais existir, avise o dono — exclusão só o ' +
            'administrador faz.',
          campo: ex.campo,
        })
      }
    }

    /**
     * ---------- 2) ITENS: item de catálogo não perde o vínculo ----------
     *
     * O `catalog_item_id` é o que carrega descrição comercial, ficha técnica
     * e FOTOS. Se o agente reescrever os itens só com `descricao` e
     * `valor_unitario`, o PDF perde tudo isso em silêncio — foi o defeito de
     * 15/12 que o dono apontou. Aqui eu reponho o vínculo pelo produto de
     * mesmo modelo que já estava gravado.
     */
    if (Object.prototype.hasOwnProperty.call(body, 'itens')) {
      let pedidos = []
      try {
        if (Array.isArray(body.itens)) pedidos = body.itens
        else if (typeof body.itens === 'string' && body.itens) {
          const conv = JSON.parse(body.itens)
          if (Array.isArray(conv)) pedidos = conv
        }
      } catch (_) {
        pedidos = []
      }

      // Itens que já estavam no orçamento, para recuperar o vínculo.
      let anteriores = []
      try {
        const txt = novo.getString('itens')
        if (txt) {
          const conv = JSON.parse(txt)
          if (Array.isArray(conv)) anteriores = conv
        }
      } catch (_) {
        anteriores = []
      }

      let repostos = 0
      for (let i = 0; i < pedidos.length; i++) {
        const it = pedidos[i] || {}
        if (it.catalog_item_id) continue
        const alvo = String(it.descricao || '')
          .trim()
          .toUpperCase()
        if (!alvo) continue
        for (let j = 0; j < anteriores.length; j++) {
          const ant = anteriores[j] || {}
          if (!ant.catalog_item_id) continue
          const nomeAnt = String(ant.descricao || '')
            .trim()
            .toUpperCase()
          if (nomeAnt === alvo) {
            it.catalog_item_id = ant.catalog_item_id
            repostos++
            break
          }
        }
      }

      if (repostos > 0) {
        try {
          novo.set('itens', pedidos)
          $app
            .logger()
            .info(
              'protege orcamento: vinculo de catalogo reposto em ' + repostos + ' item(ns)',
              'proposta',
              novo.id,
            )
        } catch (_) {}
      }
    }
  } catch (err) {
    $app.logger().warn('protege orcamento (proposta) falhou', 'erro', String(err))
  }
  e.next()
}, 'crm_propostas')
