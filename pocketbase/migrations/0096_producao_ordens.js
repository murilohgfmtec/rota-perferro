/// <reference path="../pb_data/types.d.ts" />

/**
 * ORDENS DE PRODUÇÃO DO ROTA (08/12/2026).
 *
 * PEDIDO DO DONO:
 *  "Na aba de Produção, quero também ter a possibilidade de criar, editar ou
 *   apagar ordens de produção"
 *  "Ao entrar em venda finalizada, se for instalação, precisa abrir uma OP
 *   dentro do rota para fabricação desse equipamento"
 *
 * POR QUE UMA COLEÇÃO SEPARADA DE `bling_ops`
 * `bling_ops` é um ESPELHO do Bling: a sincronização reescreve cada linha e,
 * na sincronização completa, APAGA o que não veio de lá. Uma OP criada no Rota
 * dentro dessa coleção seria apagada na primeira verificação — o dono criaria
 * uma ordem e ela desapareceria sem explicação.
 *
 * Aqui ficam as ordens que NASCEM NO ROTA (criadas à mão ou pela venda de
 * instalação). Elas convivem com as do Bling no painel e na fila de
 * agendamento, mas cada uma mora na sua casa: uma é espelho, a outra é origem.
 *
 * `origem` diz de onde veio:
 *  - 'rota'  — criada aqui (manual ou automática pela venda)
 *  - 'bling' — reservado para o dia em que uma OP do Rota for espelhada lá
 *
 * ACESSO: só administrador, igual ao painel de produção. Produção é informação
 * de fábrica e de custo; não é dado de técnico nem de vendedor.
 */
migrate(
  (app) => {
    // ---- coleção ----
    const col = new Collection({
      name: 'producao_ordens',
      type: 'base',
      listRule: "@request.auth.id != '' && @request.auth.role = 'admin'",
      viewRule: "@request.auth.id != '' && @request.auth.role = 'admin'",
      createRule: "@request.auth.id != '' && @request.auth.role = 'admin'",
      updateRule: "@request.auth.id != '' && @request.auth.role = 'admin'",
      deleteRule: "@request.auth.id != '' && @request.auth.role = 'admin'",
      fields: [
        { name: 'numero', type: 'text', required: false },
        {
          name: 'origem',
          type: 'select',
          required: false,
          maxSelect: 1,
          values: ['rota', 'bling'],
        },
        {
          name: 'status',
          type: 'select',
          required: false,
          maxSelect: 1,
          values: ['aberta', 'em_producao', 'finalizada', 'cancelada'],
        },
        { name: 'modelo', type: 'text', required: false },
        { name: 'descricao', type: 'text', required: false },
        { name: 'observacoes', type: 'text', required: false },
        { name: 'responsavel', type: 'text', required: false },
        { name: 'qtd', type: 'number', required: false },
        { name: 'dias', type: 'number', required: false },
        { name: 'prev_inicio', type: 'text', required: false },
        { name: 'prev_fim', type: 'text', required: false },
        { name: 'ini_real', type: 'text', required: false },
        { name: 'fim_real', type: 'text', required: false },
        { name: 'criado_por_nome', type: 'text', required: false },
        { name: 'origem_ref', type: 'text', required: false },
      ],
      indexes: [
        'CREATE UNIQUE INDEX idx_prod_ordem_numero ON producao_ordens (numero)',
        'CREATE INDEX idx_prod_ordem_status ON producao_ordens (status)',
        'CREATE INDEX idx_prod_ordem_prev ON producao_ordens (prev_inicio)',
      ],
    })

    // Relações com coleções que já existem — declaradas depois de a coleção
    // existir, senão o validador do Skip trata como dependência fora de ordem.
    col.fields.add(
      new RelationField({
        name: 'negociacao_id',
        collectionId: app.findCollectionByNameOrId('crm_negociacoes').id,
        maxSelect: 1,
        required: false,
        cascadeDelete: false,
      }),
    )
    col.fields.add(
      new RelationField({
        name: 'client_id',
        collectionId: app.findCollectionByNameOrId('clients').id,
        maxSelect: 1,
        required: false,
        cascadeDelete: false,
      }),
    )
    col.fields.add(
      new RelationField({
        name: 'equipment_id',
        collectionId: app.findCollectionByNameOrId('equipments').id,
        maxSelect: 1,
        required: false,
        cascadeDelete: false,
      }),
    )
    col.fields.add(
      new RelationField({
        name: 'os_id',
        collectionId: app.findCollectionByNameOrId('service_orders').id,
        maxSelect: 1,
        required: false,
        cascadeDelete: false,
      }),
    )

    app.save(col)
  },
  (app) => {
    try {
      app.delete(app.findCollectionByNameOrId('producao_ordens'))
    } catch (_) {}
  },
)
