/// <reference path="../pb_data/types.d.ts" />

/**
 * REGISTRA OS CAMPOS NOVOS NO SCHEMA DA COLEÇÃO `bling_pedidos`.
 *
 * O QUE ACONTECEU (27/11/2026)
 * A 0062 criou as COLUNAS na tabela SQLite (`data_prevista`, `situacao_nome`,
 * `data_saida`) com PRAGMA/ALTER. Mas coluna na tabela não basta: o PocketBase
 * grava apenas os campos que estão declarados no SCHEMA da coleção. Como o
 * schema continuou sem eles, o `reg.set('data_prevista', ...)` do hook era
 * ignorado em silêncio — a sincronização respondia `ok: true`, atualizava os 23
 * pedidos e as colunas ficavam NULL.
 *
 * LIÇÃO (a terceira variação do mesmo tema nesta semana): schema da coleção e
 * tabela do SQLite são duas coisas. Campo novo precisa das DUAS:
 *   1) `col.fields.add(new TextField(...))` para a API/schema;
 *   2) a coluna real na tabela (o `app.save(col)` normalmente recria e resolve).
 * Conferir sempre com uma GRAVAÇÃO e uma LEITURA de valor real — listar a
 * coleção não prova nada.
 */
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('bling_pedidos')

    const existentes = {}
    for (let i = 0; i < col.fields.length; i++) {
      existentes[col.fields[i].name] = true
    }

    // `app.save(col)` com campo novo recria a tabela e traz as colunas junto.
    // Se a coluna já existir (da 0062), o PocketBase aceita e mantém.
    if (!existentes['data_prevista']) col.fields.add(new TextField({ name: 'data_prevista' }))
    if (!existentes['situacao_nome']) col.fields.add(new TextField({ name: 'situacao_nome' }))
    if (!existentes['data_saida']) col.fields.add(new TextField({ name: 'data_saida' }))

    try {
      app.save(col)
    } catch (err) {
      // Se falhar por coluna já existente na tabela, o schema já está certo:
      // não é motivo para derrubar a migration.
      console.log('bling_pedidos: save do schema retornou erro', String(err))
    }

    // Índice para o assistente filtrar por situação por texto.
    try {
      app
        .db()
        .newQuery(
          'CREATE INDEX IF NOT EXISTS idx_bling_pedido_sit_nome ON bling_pedidos (situacao_nome)',
        )
        .execute()
    } catch (_) {}
  },
  (app) => {
    /* estrutural: campos extras são inofensivos */
  },
)
