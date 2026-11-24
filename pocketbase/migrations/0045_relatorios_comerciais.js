/// <reference path="../pb_data/types.d.ts" />

/**
 * 0045 — Relatórios comerciais SALVOS (link curto e confiável).
 *
 * POR QUE ISSO EXISTE
 *
 * Na 0.0.245 eu fiz o agente montar o link do relatório com os dados todos
 * dentro da URL (`?titulo=...&indicadores=...&acoes=...`). Não funcionou na
 * prática: na primeira tentativa o modelo cortou a URL no meio, no primeiro
 * parêntese do período, e os indicadores e ações nem chegaram. URL longa com
 * texto livre é frágil — e o agente não tem como testar o resultado.
 *
 * Solução: o agente SALVA o relatório nesta coleção e entrega um link curto
 *   /comercial/relatorio?id=<id>
 * O conteúdo viaja como JSON no campo `dados`, que o PocketBase aceita bem e o
 * modelo consegue escrever sem escapar caractere nenhum.
 *
 * PERMISSÃO: cada usuário vê os relatórios que criou; admin vê todos. Um
 * relatório comercial tem valor de negociação e nome de cliente — não é
 * conteúdo para qualquer pessoa logada abrir.
 */
migrate(
  (app) => {
    const col = new Collection({
      name: 'crm_relatorios',
      type: 'base',
      // Quem criou, ou admin. O agente age como o usuário, então o relatório
      // nasce com o `criado_por` dele.
      listRule:
        "@request.auth.id != '' && (@request.auth.role = 'admin' || criado_por = @request.auth.id)",
      viewRule:
        "@request.auth.id != '' && (@request.auth.role = 'admin' || criado_por = @request.auth.id)",
      createRule: "@request.auth.id != ''",
      updateRule:
        "@request.auth.id != '' && (@request.auth.role = 'admin' || criado_por = @request.auth.id)",
      deleteRule: "@request.auth.role = 'admin'",
      fields: [
        { name: 'titulo', type: 'text', required: true, max: 200 },
        { name: 'periodo', type: 'text', max: 200 },
        // JSON com a estrutura completa: resumo, indicadores, leitura, acoes.
        { name: 'dados', type: 'json', maxSize: 200000 },
        {
          name: 'criado_por',
          type: 'relation',
          collectionId: '_pb_users_auth_',
          maxSelect: 1,
        },
        { name: 'criado_por_nome', type: 'text', max: 200 },
      ],
    })
    app.save(col)

    // Índice para a lista por data (o mais recente primeiro).
    try {
      app
        .db()
        .newQuery(
          'CREATE INDEX IF NOT EXISTS idx_crm_relatorios_created ON crm_relatorios (created)',
        )
        .execute()
    } catch (_) {}
  },
  (app) => {
    try {
      app.delete(app.findCollectionByNameOrId('crm_relatorios'))
    } catch (_) {}
  },
)
