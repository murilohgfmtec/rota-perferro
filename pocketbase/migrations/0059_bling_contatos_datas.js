/// <reference path="../pb_data/types.d.ts" />

/**
 * FECHA A TABELA `bling_contatos`: adiciona as colunas de data.
 *
 * Continuação da 0058: lá eu criei por SQL todas as colunas de dados, mas
 * esqueci as duas `autodate` (`created`, `updated`). A gravação falhou com
 * `table bling_contatos has no column named created`.
 *
 * Lição: ao espelhar o schema por SQL, conferir TODOS os tipos — inclusive os
 * que o PocketBase gerencia sozinho (`autodate`), porque eles também são
 * colunas reais na tabela.
 */
migrate(
  (app) => {
    const existentes = {}
    try {
      const linhas = arrayOf(new DynamicModel({ name: '' }))
      app.db().newQuery('PRAGMA table_info(bling_contatos)').all(linhas)
      for (let i = 0; i < linhas.length; i++) {
        existentes[linhas[i].name] = true
      }
    } catch (_) {}

    if (!existentes['created']) {
      try {
        app
          .db()
          .newQuery("ALTER TABLE bling_contatos ADD COLUMN created TEXT NOT NULL DEFAULT ''")
          .execute()
      } catch (_) {}
    }
    if (!existentes['updated']) {
      try {
        app
          .db()
          .newQuery("ALTER TABLE bling_contatos ADD COLUMN updated TEXT NOT NULL DEFAULT ''")
          .execute()
      } catch (_) {}
    }
  },
  (app) => {
    /* estrutural: nada a reverter */
  },
)
