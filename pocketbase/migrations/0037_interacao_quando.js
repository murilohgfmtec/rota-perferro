/// <reference path="../pb_data/types.d.ts" />

/**
 * 0037 — Campo `quando` na interação.
 *
 * POR QUE UM CAMPO DE TEXTO PARA A DATA
 *
 * A coleção `crm_interacoes` tem `created` (autodate). No hook do PocketBase
 * ele não sai legível: `getString('created')` devolve vazio e
 * `getDateTime('created').string()` também. Nem `-created` funciona como
 * ordenação ("invalid sort field").
 *
 * Consequência prática: o histórico gravava as notas, mas a tela mostrava todas
 * sem data — e uma linha do tempo sem data não serve para reconstruir o que
 * aconteceu com a negociação.
 *
 * A saída é guardar a data explicitamente, em texto ISO, na criação. ISO
 * ordena alfabeticamente na ordem cronológica certa e não depende de resolução
 * de campo do runtime.
 *
 * Isso serve como regra geral do projeto: **data que a tela precisa mostrar
 * vira campo de texto no momento da gravação**, nunca depende de `created`.
 */
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('crm_interacoes')
    if (!col.fields.getByName('quando')) {
      col.fields.add(new TextField({ name: 'quando' }))
      app.save(col)
    }
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('crm_interacoes')
      const campo = col.fields.getByName('quando')
      if (campo) {
        col.fields.removeById(campo.id)
        app.save(col)
      }
    } catch (_) {}
  },
)
