/// <reference path="../pb_data/types.d.ts" />

/**
 * LIGAÇÕES DO FLUXO COMERCIAL → PRODUÇÃO → INSTALAÇÃO (08/12/2026).
 *
 * PEDIDO DO DONO:
 *  - "Ao criar uma negociação, se um orçamento for criado, ele automaticamente
 *     deve ir para o campo de orçamento enviado."
 *  - "Ao entrar em venda finalizada, se for instalação, precisa abrir uma OP
 *     dentro do rota para fabricação desse equipamento, com as informações
 *     contidas na negociação."
 *  - "abrir uma OS para instalação desse equipamento considerando 4 dias para
 *     fabricar 1 equipamento, e respeitando as filas de OS"
 *  - "Essas ordens de produção também precisam seguir a fila de OP"
 *
 * O QUE ENTRA AQUI
 *  1. `crm_negociacoes.proposta_id`      → qual orçamento foi enviado
 *     (`proposta_numero` evita abrir o registro para mostrar o número na tela)
 *  2. `crm_negociacoes.producao_ordem_id` / `os_instalacao_id` → o que a venda
 *     gerou, para a tela poder mostrar "OP #12 · OS-2026-1211" sem caçar
 *  3. `crm_negociacoes.fluxo_em`        → carimbo de quando a automação rodou
 *  4. `service_orders.aguarda_producao` → a OS de instalação nasce com esta
 *     marca: ela existe, aparece na agenda, mas NÃO conta como compromisso até
 *     o equipamento ficar pronto. Assim o vendedor já vê a instalação e a
 *     agenda não fica furada por uma obra que ainda nem começou.
 *
 * POR QUE `aguarda_producao` É BOOLEANO E NÃO UMA NOVA SITUAÇÃO
 * O status da OS é usado por agenda, relatórios, PDF e PWA offline. Inventar um
 * status novo ("aguardando peça") obrigaria a mexer em todos eles para não
 * quebrar; um booleano ao lado do status mantém tudo funcionando e só muda o
 * comportamento de quem quer saber se a data é firme.
 */
migrate(
  (app) => {
    // ---------- negociação: ligações do fluxo ----------
    const neg = app.findCollectionByNameOrId('crm_negociacoes')
    const temNeg = {}
    for (let i = 0; i < neg.fields.length; i++) temNeg[neg.fields[i].name] = true

    if (!temNeg['proposta_numero']) {
      neg.fields.add(new TextField({ name: 'proposta_numero', required: false }))
    }
    if (!temNeg['fluxo_em']) {
      neg.fields.add(new TextField({ name: 'fluxo_em', required: false }))
    }
    app.save(neg)

    // Relação com crm_propostas (coleção já existente).
    const propostasId = app.findCollectionByNameOrId('crm_propostas').id
    if (!temNeg['proposta_id']) {
      neg.fields.add(
        new RelationField({
          name: 'proposta_id',
          collectionId: propostasId,
          maxSelect: 1,
          required: false,
          cascadeDelete: false,
        }),
      )
    }

    // Relação com producao_ordens — criada na 0096.
    const prodId = app.findCollectionByNameOrId('producao_ordens').id
    if (!temNeg['producao_ordem_id']) {
      neg.fields.add(
        new RelationField({
          name: 'producao_ordem_id',
          collectionId: prodId,
          maxSelect: 1,
          required: false,
          cascadeDelete: false,
        }),
      )
    }

    // Relação com service_orders.
    const osId = app.findCollectionByNameOrId('service_orders').id
    if (!temNeg['os_instalacao_id']) {
      neg.fields.add(
        new RelationField({
          name: 'os_instalacao_id',
          collectionId: osId,
          maxSelect: 1,
          required: false,
          cascadeDelete: false,
        }),
      )
    }
    app.save(neg)

    // ---------- OS: marca de "espera a fábrica" ----------
    const os = app.findCollectionByNameOrId('service_orders')
    let temOs = false
    for (let i = 0; i < os.fields.length; i++) {
      if (os.fields[i].name === 'aguarda_producao') temOs = true
    }
    if (!temOs) {
      os.fields.add(new BoolField({ name: 'aguarda_producao', required: false }))
      app.save(os)
    }
  },
  (app) => {
    try {
      const os = app.findCollectionByNameOrId('service_orders')
      const campoOs = os.fields.getByName('aguarda_producao')
      if (campoOs) os.fields.remove(campoOs.id)
      app.save(os)
    } catch (_) {}

    try {
      const neg = app.findCollectionByNameOrId('crm_negociacoes')
      const nomes = [
        'proposta_id',
        'proposta_numero',
        'producao_ordem_id',
        'os_instalacao_id',
        'fluxo_em',
      ]
      for (let i = 0; i < nomes.length; i++) {
        const c = neg.fields.getByName(nomes[i])
        if (c) neg.fields.remove(c.id)
      }
      app.save(neg)
    } catch (_) {}
  },
)
