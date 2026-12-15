/// <reference path="../pb_data/types.d.ts" />

// 0111 - PEDIDO NO BLING AO VIRAR VENDA REALIZADA + VENDEDOR PODE CRIAR PEDIDO.
//
// PEDIDO DO DONO (15/12/2026): "Criar um pedido em aberto no bling sempre que a
// negociação virar Venda realizada. O pedido deve conter as observações da
// negociação e a forma de pagamento conforme o orçamento. O assistente e os
// bots precisam conseguir criar esse pedido no bling não só para acessos de
// administrador mas para vendedores também."
//
// O QUE ESTA MIGRATION FAZ:
//   1. Cria `pedido_bling_erro` em crm_negociacoes — sem ele, quando o Bling
//      recusa, a negociação fica marcada como "sem pedido" e ninguém sabe por
//      quê. O erro precisa ficar no registro, não só no log.
//   2. Ensina a regra no agente comercial.
//
// A PARTE DE PERMISSÃO DA ROTA vai no hook `bling_escrita.js` (é código, não
// schema): `POST /bling/pedido` passa a aceitar `sales`, não só admin.
//
// ADITIVO: campo novo não toca em registro existente.

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('crm_negociacoes')

    // `col.fields.add` + `app.save`: campo criado só por ALTER TABLE é ignorado
    // em silêncio no `set()`.
    let jaTem = false
    try {
      jaTem = !!col.fields.getByName('pedido_bling_erro')
    } catch (_) {
      jaTem = false
    }
    if (!jaTem) {
      col.fields.add(new TextField({ name: 'pedido_bling_erro', max: 1000 }))
    }
    app.save(col)
    console.log('0111: crm_negociacoes ganhou pedido_bling_erro.')

    // ---- regras para o agente comercial ----
    const regras = [
      'VENDA REALIZADA CRIA PEDIDO NO BLING (15/12/2026). Quando uma negociação ' +
        'vira "Venda Realizada", o sistema cria SOZINHO o pedido no Bling, em ' +
        'aberto, com o valor do orçamento e a forma de pagamento. Você não precisa ' +
        'fazer nada — mas saiba que o campo `pedido_bling` da negociação recebe o ' +
        'número do pedido, e `pedido_bling_erro` recebe o motivo quando o Bling ' +
        'recusa.',

      'CRIAR PEDIDO NO BLING PELA MÃO — VENDEDOR PODE. A rota ' +
        'POST /bling/pedido aceita vendedor, não só administrador. Para criar: ' +
        'informe `numero_documento` do cliente (CNPJ/CPF), `itens` com ' +
        '`produto_id` do Bling e quantidade, `observacoes` e `situacao_id` 6 (Em ' +
        'aberto). SEMPRE rode antes com `confirmar: false` e mostre ao vendedor o ' +
        'que seria enviado; só depois de ele confirmar chame com `confirmar: true`.',

      'PEDIDO NO BLING — NUNCA DUPLIQUE. Antes de criar, confira se a negociação ' +
        'já tem `pedido_bling` preenchido. Pedido repetido no Bling não se apaga ' +
        'sem cancelamento e vira sujeira no faturamento.',

      'PEDIDO NO BLING — O QUE NÃO DÁ PARA FAZER SOZINHO. A rota não cria ' +
        'contato: se o cliente não estiver no Bling pelo CNPJ/CPF, ela para e ' +
        'avisa. Nunca invente `produto_id`: o item precisa existir no Bling e ' +
        'estar vinculado no catálogo (`bling_produto_id`). Item sem produto fica ' +
        'FORA do pedido — avise o vendedor em vez de mandar pedido incompleto.',
    ]

    $ai.agents.putMemories(
      app,
      'assistente-comercial',
      regras.map(function (t) {
        return { type: 'text', payload: { text: t } }
      }),
    )
    console.log('0111: ' + regras.length + ' regras de pedido no Bling.')
  },
  (app) => {
    console.log('0111: campo fica — apagar perderia o motivo registrado de uma falha.')
  },
)
