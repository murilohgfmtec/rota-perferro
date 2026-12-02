/// <reference path="../pb_data/types.d.ts" />

/**
 * 0090 — DESCRIÇÃO DO ITEM VOLTA A SER A DO CADASTRO.
 *
 * O TESTE PEGOU (02/12/2026, `qa-orcamento-e-bling.py`): a descrição de apoio
 * do item na ORC-2026-8779 ainda citava duto. A causa não estava no orçamento —
 * estava no meu texto.
 *
 * Quando criei o campo `description` do CP1500 (migration 0081), escrevi uma
 * descrição que incluía "abertura de 1,20 x 1,20 m, duto de 2 m de altura e
 * calha de captação". Isso mistura PRODUTO com INSTALAÇÃO — exatamente o erro
 * que o dono corrigiu: duto é condição da instalação e vai nas OBSERVAÇÕES.
 *
 * Depois, a migration 0087 trouxe a descrição do site (só produto) e substituiu
 * a do cadastro. Mas a VERSÃO JÁ GRAVADA da proposta ficou com o texto antigo:
 * o orçamento guarda uma cópia, não uma referência ao cadastro.
 *
 * O QUE FAZ: alinha `descricao_completa` das propostas ao texto atual do
 * catálogo. Não mexe em título, valor, quantidade nem observação.
 */
migrate(
  (app) => {
    let cat = null
    try {
      cat = app.findFirstRecordByFilter('catalog_items', 'code = {:c}', { c: 'CP1500' })
    } catch (_) {
      cat = null
    }
    if (!cat) return
    const textoProduto = cat.getString('description')
    if (!textoProduto) return

    let propostas = []
    try {
      propostas = app.findRecordsByFilter('crm_propostas', 'id != ""', '-id', 500, 0)
    } catch (_) {
      propostas = []
    }

    for (let p = 0; p < (propostas || []).length; p++) {
      const prop = propostas[p]

      // Campo json: get() devolve BYTES neste ambiente. Só getString.
      let itens = []
      try {
        const bruto = prop.getString('itens')
        if (bruto) itens = JSON.parse(bruto)
        if (!Array.isArray(itens)) itens = []
      } catch (_) {
        itens = []
      }
      if (!itens.length) continue

      let mudou = false
      for (let k = 0; k < itens.length; k++) {
        const it = itens[k] || {}
        if (!it['catalog_item_id']) continue
        const apoio = String(it['descricao_completa'] || '')
        // Só corrige onde o texto fala de duto/calha/abertura — resíduo da
        // mistura entre produto e instalação.
        if (/duto|calha|abertura/i.test(apoio)) {
          it['descricao_completa'] = textoProduto
          mudou = true
        }
      }

      if (!mudou) continue
      prop.set('itens', itens)
      app.save(prop)
    }
  },
  (app) => {
    // Sem reversão: restaurar o texto que misturava produto e instalação
    // traria de volta justamente o defeito.
  },
)
