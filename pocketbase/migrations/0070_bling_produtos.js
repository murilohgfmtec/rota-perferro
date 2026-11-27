/// <reference path="../pb_data/types.d.ts" />

/**
 * PRODUTOS DO BLING — a ponte que falta para criar pedido de venda.
 *
 * PEDIDO DO DONO (27/11/2026): fazer tudo dentro do assistente do Rota —
 * cadastrar cliente no Rota e no Bling, criar o pedido de venda e agendar a OS.
 *
 * POR QUE ESTA COLEÇÃO EXISTE: para criar pedido no Bling, cada ITEM precisa do
 * ID do produto NO BLING. O catálogo do Rota (`catalog_items`) tem 97 itens com
 * código do fornecedor, mas nenhum vínculo com o produto do Bling. Sem esse
 * vínculo, o pedido não pode ser criado.
 *
 * Aqui guardamos o espelho dos produtos do Bling. O vínculo com o Rota vai em
 * `catalog_items.bling_produto_id`, criado na migration seguinte.
 *
 * LIÇÃO APLICADA: declarar campo no objeto da coleção pode passar o build e NÃO
 * criar a coluna no SQLite — foi assim que `bling_contatos` nasceu vazia. Por
 * isso cada campo é adicionado com `col.fields.add(new TextField(...))` e a
 * coleção salva depois; e o teste de aceitação é uma GRAVAÇÃO com leitura, não
 * um "listar coleção".
 */
migrate(
  (app) => {
    let col = null
    try {
      col = app.findCollectionByNameOrId('bling_produtos')
    } catch (_) {
      col = null
    }

    if (!col) {
      col = new Collection({
        name: 'bling_produtos',
        type: 'base',
        // Só administrador lê e escreve: é dado de espelho do ERP, não de campo.
        listRule: "@request.auth.role = 'admin'",
        viewRule: "@request.auth.role = 'admin'",
        createRule: "@request.auth.role = 'admin'",
        updateRule: "@request.auth.role = 'admin'",
        deleteRule: "@request.auth.role = 'admin'",
      })
      app.save(col)
      col = app.findCollectionByNameOrId('bling_produtos')
    }

    const GUARDAR = {}
    for (let i = 0; i < col.fields.length; i++) GUARDAR[col.fields[i].name] = true

    const texto = function (nome) {
      if (GUARDAR[nome]) return
      col.fields.add(new TextField({ name: nome }))
    }

    texto('bling_id') // id do produto no Bling — é a chave para o pedido
    texto('nome')
    texto('codigo') // código/SKU, usado para conciliar com o Rota
    texto('unidade')
    texto('descricao_curta')
    texto('situacao') // Ativo/Inativo no Bling
    texto('tipo') // P=produto, S=serviço, conforme o Bling

    if (!GUARDAR['preco']) {
      col.fields.add(new NumberField({ name: 'preco' }))
    }
    if (!GUARDAR['sincronizado_em']) {
      col.fields.add(new TextField({ name: 'sincronizado_em' }))
    }
    // Vínculo resolvido: id do item equivalente no catálogo do Rota (vazio = não
    // conciliado ainda). Guardado aqui além de em catalog_items para consulta
    // rápida dos dois lados.
    texto('catalog_item_id')

    app.save(col)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('bling_produtos')
      app.delete(col)
    } catch (_) {}
  },
)
