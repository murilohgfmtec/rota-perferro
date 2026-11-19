/// <reference path="../pb_data/types.d.ts" />

/**
 * 0031 — Base do módulo comercial (CRM).
 *
 * Decisão do dono (19/11/2026): o CRM é um MÓDULO dentro do Rota, não um
 * sistema separado. Substitui o RD Station (CRM pago) e o Field (sistema
 * antigo). Consequência de desenho: a negociação nasce ligada ao cliente e ao
 * EQUIPAMENTO que já existem aqui. "Criar OS da negociação" não é integração,
 * é a mesma transação com os mesmos IDs.
 *
 * O CRM não é um funil de marketing. É o comercial de uma empresa de
 * climatização: serviço, peça, aparelho instalado e contrato de preventiva.
 *
 * Permissões: grupo `crm` no JSON `permissions` do usuário, igual ao padrão que
 * já existe para as outras áreas. Admin faz tudo; vendedor vê as dele; técnico
 * não enxerga nada do comercial.
 *
 * Regra de acesso a campo que não existe ainda quebra a collection em runtime,
 * então o JSON `permissions` é lido com checagem defensiva em cada regra.
 */
migrate(
  (app) => {
    // ---------- funil e etapas ----------
    const etapas = new collection.Collection({
      name: 'crm_etapas',
      type: 'base',
      listRule: "@request.auth.id != ''",
      viewRule: "@request.auth.id != ''",
      createRule: "@request.auth.role = 'admin'",
      updateRule: "@request.auth.role = 'admin'",
      deleteRule: "@request.auth.role = 'admin'",
      fields: [
        { name: 'nome', type: 'text', required: true },
        { name: 'ordem', type: 'number', required: true },
        { name: 'cor', type: 'text' },
        { name: 'probabilidade', type: 'number' },
        { name: 'dias_alerta', type: 'number' },
        { name: 'eh_ganho', type: 'bool' },
        { name: 'eh_perdido', type: 'bool' },
        { name: 'ativo', type: 'bool' },
        { name: 'descricao', type: 'text' },
      ],
      indexes: ['CREATE UNIQUE INDEX idx_crm_etapas_ordem ON crm_etapas (ordem)'],
    })
    app.save(etapas)

    // ---------- origens e motivos de perda ----------
    const origens = new collection.Collection({
      name: 'crm_origens',
      type: 'base',
      listRule: "@request.auth.id != ''",
      viewRule: "@request.auth.id != ''",
      createRule: "@request.auth.role = 'admin'",
      updateRule: "@request.auth.role = 'admin'",
      deleteRule: "@request.auth.role = 'admin'",
      fields: [
        { name: 'nome', type: 'text', required: true },
        { name: 'ativo', type: 'bool' },
      ],
      indexes: ['CREATE UNIQUE INDEX idx_crm_origens_nome ON crm_origens (nome)'],
    })
    app.save(origens)

    const motivos = new collection.Collection({
      name: 'crm_motivos_perda',
      type: 'base',
      listRule: "@request.auth.id != ''",
      viewRule: "@request.auth.id != ''",
      createRule: "@request.auth.role = 'admin'",
      updateRule: "@request.auth.role = 'admin'",
      deleteRule: "@request.auth.role = 'admin'",
      fields: [
        { name: 'nome', type: 'text', required: true },
        { name: 'ativo', type: 'bool' },
      ],
      indexes: ['CREATE UNIQUE INDEX idx_crm_motivos_nome ON crm_motivos_perda (nome)'],
    })
    app.save(motivos)

    // ---------- negociações ----------
    const negociacoes = new collection.Collection({
      name: 'crm_negociacoes',
      type: 'base',
      // Vendedor vê as dele; admin e quem tem crm.view vê todas.
      listRule:
        "@request.auth.id != '' && (@request.auth.role = 'admin' || responsavel_id = @request.auth.id || @request.auth.permissions.crm.view = true)",
      viewRule:
        "@request.auth.id != '' && (@request.auth.role = 'admin' || responsavel_id = @request.auth.id || @request.auth.permissions.crm.view = true)",
      createRule:
        "@request.auth.id != '' && (@request.auth.role = 'admin' || @request.auth.permissions.crm.create = true)",
      updateRule:
        "@request.auth.id != '' && (@request.auth.role = 'admin' || responsavel_id = @request.auth.id || @request.auth.permissions.crm.edit = true)",
      deleteRule:
        "@request.auth.id != '' && (@request.auth.role = 'admin' || @request.auth.permissions.crm.delete = true)",
      fields: [
        { name: 'titulo', type: 'text', required: true },
        { name: 'client_id', type: 'relation', collectionId: 'pbc_2442875294', maxSelect: 1 },
        { name: 'etapa_id', type: 'relation', collectionId: etapas.id, maxSelect: 1 },
        { name: 'origem_id', type: 'relation', collectionId: origens.id, maxSelect: 1 },
        { name: 'motivo_perda_id', type: 'relation', collectionId: motivos.id, maxSelect: 1 },
        {
          name: 'responsavel_id',
          type: 'relation',
          collectionId: '_pb_users_auth_',
          maxSelect: 1,
        },
        { name: 'valor', type: 'number' },
        { name: 'status', type: 'select', values: ['aberta', 'ganha', 'perdida'], maxSelect: 1 },
        {
          name: 'tipo_servico',
          type: 'select',
          values: ['preventiva', 'corretiva', 'instalacao', 'laudo', 'peca', 'contrato'],
          maxSelect: 1,
        },
        { name: 'contato_nome', type: 'text' },
        { name: 'contato_telefone', type: 'text' },
        { name: 'descricao', type: 'text' },
        { name: 'previsao_fechamento', type: 'text' },
        { name: 'ultima_interacao', type: 'text' },
        { name: 'os_id', type: 'relation', collectionId: 'pbc_4228091215', maxSelect: 1 },
        { name: 'pedido_bling', type: 'text' },
        { name: 'motivo_perda_texto', type: 'text' },
      ],
      indexes: [
        'CREATE INDEX idx_crm_neg_etapa ON crm_negociacoes (etapa_id)',
        'CREATE INDEX idx_crm_neg_client ON crm_negociacoes (client_id)',
        'CREATE INDEX idx_crm_neg_resp ON crm_negociacoes (responsavel_id)',
        'CREATE INDEX idx_crm_neg_status ON crm_negociacoes (status)',
      ],
    })
    app.save(negociacoes)

    // ---------- equipamentos da negociação (o diferencial) ----------
    const negEquip = new collection.Collection({
      name: 'crm_negociacao_equipamentos',
      type: 'base',
      listRule: "@request.auth.id != ''",
      viewRule: "@request.auth.id != ''",
      createRule:
        "@request.auth.id != '' && (@request.auth.role = 'admin' || @request.auth.permissions.crm.create = true)",
      updateRule:
        "@request.auth.id != '' && (@request.auth.role = 'admin' || @request.auth.permissions.crm.edit = true)",
      deleteRule:
        "@request.auth.id != '' && (@request.auth.role = 'admin' || @request.auth.permissions.crm.edit = true)",
      fields: [
        {
          name: 'negociacao_id',
          type: 'relation',
          collectionId: negociacoes.id,
          maxSelect: 1,
          required: true,
          cascadeDelete: true,
        },
        {
          name: 'equipment_id',
          type: 'relation',
          collectionId: 'pbc_2447119828',
          maxSelect: 1,
        },
        { name: 'descricao', type: 'text' },
        { name: 'quantidade', type: 'number' },
      ],
      indexes: ['CREATE INDEX idx_crm_negequip_neg ON crm_negociacao_equipamentos (negociacao_id)'],
    })
    app.save(negEquip)

    // ---------- interações (histórico) ----------
    const interacoes = new collection.Collection({
      name: 'crm_interacoes',
      type: 'base',
      listRule: "@request.auth.id != ''",
      viewRule: "@request.auth.id != ''",
      createRule:
        "@request.auth.id != '' && (@request.auth.role = 'admin' || @request.auth.permissions.crm.create = true)",
      updateRule: "@request.auth.role = 'admin'",
      deleteRule: "@request.auth.role = 'admin'",
      fields: [
        {
          name: 'negociacao_id',
          type: 'relation',
          collectionId: negociacoes.id,
          maxSelect: 1,
          cascadeDelete: true,
        },
        {
          name: 'tipo',
          type: 'select',
          values: ['nota', 'ligacao', 'email', 'whatsapp', 'visita', 'etapa', 'proposta', 'os'],
          maxSelect: 1,
        },
        { name: 'texto', type: 'text' },
        { name: 'autor_id', type: 'relation', collectionId: '_pb_users_auth_', maxSelect: 1 },
        { name: 'autor_nome', type: 'text' },
      ],
      indexes: ['CREATE INDEX idx_crm_inter_neg ON crm_interacoes (negociacao_id)'],
    })
    app.save(interacoes)

    // ---------- tarefas ----------
    const tarefas = new collection.Collection({
      name: 'crm_tarefas',
      type: 'base',
      listRule:
        "@request.auth.id != '' && (@request.auth.role = 'admin' || responsavel_id = @request.auth.id || @request.auth.permissions.crm.view = true)",
      viewRule:
        "@request.auth.id != '' && (@request.auth.role = 'admin' || responsavel_id = @request.auth.id || @request.auth.permissions.crm.view = true)",
      createRule:
        "@request.auth.id != '' && (@request.auth.role = 'admin' || @request.auth.permissions.crm.create = true)",
      updateRule:
        "@request.auth.id != '' && (@request.auth.role = 'admin' || responsavel_id = @request.auth.id || @request.auth.permissions.crm.edit = true)",
      deleteRule:
        "@request.auth.id != '' && (@request.auth.role = 'admin' || @request.auth.permissions.crm.edit = true)",
      fields: [
        {
          name: 'negociacao_id',
          type: 'relation',
          collectionId: negociacoes.id,
          maxSelect: 1,
          cascadeDelete: true,
        },
        { name: 'client_id', type: 'relation', collectionId: 'pbc_2442875294', maxSelect: 1 },
        { name: 'titulo', type: 'text', required: true },
        {
          name: 'tipo',
          type: 'select',
          values: ['ligacao', 'visita', 'email', 'whatsapp', 'outro'],
          maxSelect: 1,
        },
        { name: 'prazo', type: 'text', required: true },
        {
          name: 'responsavel_id',
          type: 'relation',
          collectionId: '_pb_users_auth_',
          maxSelect: 1,
        },
        { name: 'concluida_em', type: 'text' },
        { name: 'observacoes', type: 'text' },
      ],
      indexes: [
        'CREATE INDEX idx_crm_tarefa_prazo ON crm_tarefas (prazo)',
        'CREATE INDEX idx_crm_tarefa_resp ON crm_tarefas (responsavel_id)',
      ],
    })
    app.save(tarefas)

    // ---------- propostas ----------
    const propostas = new collection.Collection({
      name: 'crm_propostas',
      type: 'base',
      listRule:
        "@request.auth.id != '' && (@request.auth.role = 'admin' || @request.auth.permissions.crm.view = true)",
      viewRule:
        "@request.auth.id != '' && (@request.auth.role = 'admin' || @request.auth.permissions.crm.view = true)",
      createRule:
        "@request.auth.id != '' && (@request.auth.role = 'admin' || @request.auth.permissions.crm.create = true)",
      updateRule:
        "@request.auth.id != '' && (@request.auth.role = 'admin' || @request.auth.permissions.crm.edit = true)",
      deleteRule: "@request.auth.role = 'admin'",
      fields: [
        {
          name: 'negociacao_id',
          type: 'relation',
          collectionId: negociacoes.id,
          maxSelect: 1,
          required: true,
          cascadeDelete: true,
        },
        { name: 'numero', type: 'text' },
        { name: 'itens', type: 'json', maxSize: 200000 },
        { name: 'valor_total', type: 'number' },
        { name: 'validade', type: 'text' },
        {
          name: 'status',
          type: 'select',
          values: ['rascunho', 'enviada', 'aceita', 'recusada'],
          maxSelect: 1,
        },
        { name: 'observacoes', type: 'text' },
        { name: 'enviada_em', type: 'text' },
      ],
      indexes: ['CREATE UNIQUE INDEX idx_crm_proposta_numero ON crm_propostas (numero)'],
    })
    app.save(propostas)

    // ---------- contratos recorrentes ----------
    const contratos = new collection.Collection({
      name: 'crm_contratos',
      type: 'base',
      listRule:
        "@request.auth.id != '' && (@request.auth.role = 'admin' || @request.auth.permissions.crm.view = true)",
      viewRule:
        "@request.auth.id != '' && (@request.auth.role = 'admin' || @request.auth.permissions.crm.view = true)",
      createRule:
        "@request.auth.id != '' && (@request.auth.role = 'admin' || @request.auth.permissions.crm.create = true)",
      updateRule:
        "@request.auth.id != '' && (@request.auth.role = 'admin' || @request.auth.permissions.crm.edit = true)",
      deleteRule: "@request.auth.role = 'admin'",
      fields: [
        {
          name: 'client_id',
          type: 'relation',
          collectionId: 'pbc_2442875294',
          maxSelect: 1,
          required: true,
        },
        { name: 'nome', type: 'text' },
        { name: 'periodicidade_meses', type: 'number', required: true },
        { name: 'valor', type: 'number' },
        { name: 'equipamentos', type: 'json', maxSize: 100000 },
        { name: 'inicio', type: 'text' },
        { name: 'fim', type: 'text' },
        { name: 'proxima_visita', type: 'text' },
        { name: 'ativo', type: 'bool' },
        { name: 'observacoes', type: 'text' },
      ],
      indexes: [
        'CREATE INDEX idx_crm_contrato_client ON crm_contratos (client_id)',
        'CREATE INDEX idx_crm_contrato_prox ON crm_contratos (proxima_visita)',
      ],
    })
    app.save(contratos)
  },
  (app) => {
    // Ordem inversa por causa das relações.
    const nomes = [
      'crm_contratos',
      'crm_propostas',
      'crm_tarefas',
      'crm_interacoes',
      'crm_negociacao_equipamentos',
      'crm_negociacoes',
      'crm_motivos_perda',
      'crm_origens',
      'crm_etapas',
    ]
    for (let i = 0; i < nomes.length; i++) {
      try {
        app.delete(app.findCollectionByNameOrId(nomes[i]))
      } catch (_) {}
    }
  },
)
