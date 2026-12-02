/// <reference path="../pb_data/types.d.ts" />

/**
 * 0083 — O ITEM É O MODELO; A DESCRIÇÃO É TEXTO DE APOIO.
 *
 * CORREÇÃO DO DONO (02/12/2026): "Totalmente errado, o item deve ser apenas o
 * modelo do equipamento, nesse caso CP1500. O restante das informações que
 * devem ser colocadas no campo de descrição do item".
 *
 * O QUE EU FIZ DE ERRADO na 0082: joguei a descrição comercial inteira do
 * cadastro dentro de `descricao` — que é a coluna DESCRIÇÃO da tabela. O item
 * passou a exibir um parágrafo de 480 caracteres mais a ficha técnica, e os
 * mesmos dados apareciam duas vezes (vazão, medidas e peso estavam na descrição
 * E nas especificações).
 *
 * ESTRUTURA CORRETA:
 *   descricao            -> "CP1500"  (o modelo)
 *   descricao_completa   -> o texto do cadastro (o que o produto é)
 *   especificacoes       -> a ficha técnica linha a linha
 *
 * A descrição comercial NÃO se perde: sai da coluna da tabela e vira o texto de
 * apoio logo abaixo do modelo, que é o que o dono pediu.
 */
migrate(
  (app) => {
    let propostas = []
    try {
      propostas = app.findRecordsByFilter('crm_propostas', "numero ~ '8779'", '-versao', 20, 0)
    } catch (_) {
      propostas = []
    }
    if (!propostas || !propostas.length) return

    let cat = null
    try {
      cat = app.findFirstRecordByFilter('catalog_items', 'code = {:c}', { c: 'CP1500' })
    } catch (_) {}

    const modelo = cat ? cat.getString('model') || cat.getString('name') : 'CP1500'
    const descricaoCadastro = cat ? cat.getString('description') : ''
    const especificacoes = cat ? cat.getString('especificacoes') : ''

    const fotos = cat ? cat.getStringSlice('fotos') : []
    const fotosUrls = []
    for (let f = 0; f < fotos.length; f++) {
      fotosUrls.push(
        '/api/files/' +
          cat.collection().id +
          '/' +
          cat.id +
          '/' +
          encodeURIComponent(String(fotos[f])),
      )
    }

    for (let p = 0; p < propostas.length; p++) {
      const prop = propostas[p]

      /**
       * ARMADILHA DO JSVM: em campo `json`, `get()` devolve BYTES e
       * `Array.isArray` dá `true` — vira lista de números, um por caractere.
       * Isto estourou o limite de 200 KB na primeira tentativa (0082).
       * Sempre `getString()` + `JSON.parse`.
       */
      let itens = []
      try {
        const texto = prop.getString('itens')
        if (texto) itens = JSON.parse(texto)
        if (!Array.isArray(itens)) itens = []
      } catch (_) {
        itens = []
      }
      if (!itens.length) continue

      const novos = []
      let mudou = false
      for (let k = 0; k < itens.length; k++) {
        const it = itens[k] || {}
        const novo = {}
        for (const chave in it) novo[chave] = it[chave]

        // Título = modelo. Só mexe quando o item veio do catálogo, para não
        // atropelar item livre (serviço avulso) que o vendedor escreveu.
        const veioDoCatalogo = !!novo['catalog_item_id']
        if (veioDoCatalogo) {
          if (novo['descricao'] !== modelo) {
            novo['descricao'] = modelo
            mudou = true
          }
          if (descricaoCadastro && novo['descricao_completa'] !== descricaoCadastro) {
            novo['descricao_completa'] = descricaoCadastro
            mudou = true
          }
          if (especificacoes && !novo['especificacoes']) {
            novo['especificacoes'] = especificacoes
            mudou = true
          }
          if (fotosUrls.length) {
            novo['foto'] = fotosUrls[0]
            novo['fotos'] = fotosUrls
            mudou = true
          }
        }
        novos.push(novo)
      }

      if (!mudou) continue

      prop.set('itens', novos)
      app.save(prop)
    }
  },
  (app) => {
    /**
     * Reversão: devolve a descrição comercial para `descricao`, como estava
     * antes desta migration — o estado que o dono rejeitou. É o contrário do
     * que se quer, mas reverter tem de ser possível.
     */
    let propostas = []
    try {
      propostas = app.findRecordsByFilter('crm_propostas', "numero ~ '8779'", '-versao', 20, 0)
    } catch (_) {
      propostas = []
    }
    for (let p = 0; p < (propostas || []).length; p++) {
      const prop = propostas[p]
      let itens = []
      try {
        const texto = prop.getString('itens')
        if (texto) itens = JSON.parse(texto)
      } catch (_) {
        itens = []
      }
      if (!Array.isArray(itens) || !itens.length) continue
      for (let k = 0; k < itens.length; k++) {
        if (itens[k] && itens[k]['descricao_completa']) {
          itens[k]['descricao'] = itens[k]['descricao_completa']
        }
      }
      prop.set('itens', itens)
      app.save(prop)
    }
  },
)
