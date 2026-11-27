/// <reference path="../pb_data/types.d.ts" />

/**
 * `catalog_items.bling_produto_id` — o vínculo que destrava o pedido de venda.
 *
 * Para criar pedido no Bling, o item precisa do ID do produto no Bling. Este
 * campo guarda esse ID no item do Rota, para o assistente montar o pedido sem
 * ter de procurar de novo.
 *
 * LIÇÃO APLICADA (custou duas rodadas esta semana): campo novo precisa entrar
 * no SCHEMA da coleção, não só na tabela. `col.fields.add(new TextField(...))`
 * e `app.save(col)` — e o teste de aceitação é GRAVAR e LER um valor real.
 */
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('catalog_items')

    let existe = false
    for (let i = 0; i < col.fields.length; i++) {
      if (col.fields[i].name === 'bling_produto_id') existe = true
    }

    if (!existe) {
      col.fields.add(new TextField({ name: 'bling_produto_id' }))
      app.save(col)
    }
  },
  (app) => {
    /* estrutural: manter o campo é inofensivo */
  },
)
