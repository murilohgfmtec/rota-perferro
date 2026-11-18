/// <reference path="../pb_data/types.d.ts" />

/**
 * 0025 — Base da integração com o Bling.
 *
 * Duas coleções, com papéis diferentes:
 *
 * 1) `bling_config` (uma linha só, id fixo): guarda o estado da autorização
 *    OAuth. Os TOKENS NÃO ficam aqui — eles vivem nos secrets do sistema
 *    (BLING_CLIENT_ID, BLING_CLIENT_SECRET, BLING_ACCESS_TOKEN,
 *    BLING_REFRESH_TOKEN). Esta coleção guarda apenas o que não é segredo:
 *    quando o token expira, quando foi renovado, e o resultado da última
 *    sincronização. Guardar token em coleção seria expor segredo a qualquer
 *    consulta com acesso de admin.
 *
 * 2) `bling_pedidos` (cache): cópia dos pedidos de venda do Bling, com contato
 *    e itens já resolvidos. O agente consulta ESTA coleção, nunca o Bling
 *    direto — assim o assistente responde na hora e não consome os limites do
 *    Bling (3 req/s, 120 mil/dia por conta).
 *
 * Acesso: tudo restrito a admin. Pedido de venda tem dado de cliente e valor.
 */
migrate(
  (app) => {
    const config = new Collection({
      name: 'bling_config',
      type: 'base',
      // Só admin lê e escreve: contém estado de autorização da integração.
      listRule: "@request.auth.id != '' && @request.auth.role = 'admin'",
      viewRule: "@request.auth.id != '' && @request.auth.role = 'admin'",
      createRule: "@request.auth.id != '' && @request.auth.role = 'admin'",
      updateRule: "@request.auth.id != '' && @request.auth.role = 'admin'",
      deleteRule: "@request.auth.id != '' && @request.auth.role = 'admin'",
      fields: [
        { name: 'chave', type: 'text', required: true },
        { name: 'autorizado', type: 'bool' },
        { name: 'expira_em', type: 'text' },
        { name: 'autorizado_em', type: 'text' },
        { name: 'ultima_sincronizacao', type: 'text' },
        { name: 'ultimo_erro', type: 'text' },
        { name: 'observacoes', type: 'text' },
      ],
      indexes: ['CREATE UNIQUE INDEX idx_bling_config_chave ON bling_config (chave)'],
    })
    app.save(config)

    const pedidos = new Collection({
      name: 'bling_pedidos',
      type: 'base',
      listRule: "@request.auth.id != '' && @request.auth.role = 'admin'",
      viewRule: "@request.auth.id != '' && @request.auth.role = 'admin'",
      createRule: "@request.auth.id != '' && @request.auth.role = 'admin'",
      updateRule: "@request.auth.id != '' && @request.auth.role = 'admin'",
      deleteRule: "@request.auth.id != '' && @request.auth.role = 'admin'",
      fields: [
        { name: 'bling_id', type: 'number', required: true },
        { name: 'numero', type: 'number' },
        { name: 'numero_loja', type: 'text' },
        { name: 'data', type: 'text' },
        { name: 'total', type: 'number' },
        { name: 'situacao_id', type: 'number' },
        { name: 'situacao', type: 'text' },
        // Contato como veio do pedido (a lista já traz; o detalhe confirma)
        { name: 'contato_id', type: 'number' },
        { name: 'contato_nome', type: 'text' },
        { name: 'contato_documento', type: 'text' },
        { name: 'contato_tipo_pessoa', type: 'text' },
        // Detalhe do contato (preenchido pela consulta a /contatos/{id})
        { name: 'contato_email', type: 'text' },
        { name: 'contato_telefone', type: 'text' },
        { name: 'contato_endereco', type: 'text' },
        { name: 'contato_cidade', type: 'text' },
        { name: 'contato_uf', type: 'text' },
        { name: 'contato_cep', type: 'text' },
        // Itens do pedido (do detalhe: exige 1 chamada por pedido)
        { name: 'itens', type: 'json', maxSize: 500000 },
        { name: 'itens_resumo', type: 'text' },
        { name: 'observacoes', type: 'text' },
        // Controle de sincronização
        { name: 'detalhe_carregado', type: 'bool' },
        { name: 'sincronizado_em', type: 'text' },
      ],
      indexes: [
        'CREATE UNIQUE INDEX idx_bling_pedido_id ON bling_pedidos (bling_id)',
        'CREATE INDEX idx_bling_pedido_numero ON bling_pedidos (numero)',
        'CREATE INDEX idx_bling_pedido_contato ON bling_pedidos (contato_id)',
      ],
    })
    app.save(pedidos)
  },
  (app) => {
    try {
      app.delete(app.findCollectionByNameOrId('bling_pedidos'))
    } catch (_) {}
    try {
      app.delete(app.findCollectionByNameOrId('bling_config'))
    } catch (_) {}
  },
)
