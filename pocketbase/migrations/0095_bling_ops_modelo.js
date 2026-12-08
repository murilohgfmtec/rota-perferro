/// <reference path="../pb_data/types.d.ts" />

/**
 * MAIS DADOS NA OP — modelo, código, descrição (08/12/2026).
 *
 * PEDIDO DO DONO: "Gostaria que tivesse mais informações sobre a OP, como o
 * modelo, descrição e observações".
 *
 * POR QUE CAMPOS NOVOS, E POR QUE AGORA
 * A listagem do Bling (`GET /ordens-producao`) NÃO traz itens nem observações —
 * conferido no espelho: 100 de 100 com `qtd_itens = 0` e `observacoes` vazio.
 * Esses dados só vêm no DETALHE (`GET /ordens-producao/{id}`), que é uma
 * requisição por ordem. Então o espelho precisa de lugar para guardá-los
 * quando forem buscados, senão cada abertura exigiria ir ao Bling.
 *
 * O QUE ENTRA
 *  - `modelo`: nome do produto da OP (é o "modelo" que o dono chama: CP1500 etc.)
 *  - `modelo_codigo`: código/SKU do produto no Bling
 *  - `modelo_descricao`: descrição complementar do item, quando houver
 *  - `detalhe_em`: carimbo de quando o detalhe foi buscado (validade do cache)
 *
 * `observacoes` já existe desde a 0094 e passa a ser preenchida pela mesma
 * busca — antes ficava sempre vazia porque a listagem não a manda.
 *
 * LIÇÃO APLICADA: campo declarado no objeto da coleção pode passar o build e
 * NÃO criar a coluna no SQLite. Cada campo é adicionado com `fields.add()` e a
 * coleção é salva depois; o teste de aceitação é gravação com leitura.
 */
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('bling_ops')

    const existentes = {}
    for (let i = 0; i < col.fields.length; i++) {
      existentes[col.fields[i].name] = true
    }

    const texto = function (nome) {
      if (existentes[nome]) return
      col.fields.add(new TextField({ name: nome, required: false }))
    }

    texto('modelo')
    texto('modelo_codigo')
    texto('modelo_descricao')
    texto('detalhe_em')

    app.save(col)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('bling_ops')
      const nomes = ['modelo', 'modelo_codigo', 'modelo_descricao', 'detalhe_em']
      for (let i = 0; i < nomes.length; i++) {
        try {
          const campo = col.fields.getByName(nomes[i])
          if (campo) col.fields.remove(campo.id)
        } catch (_) {}
      }
      app.save(col)
    } catch (_) {}
  },
)
