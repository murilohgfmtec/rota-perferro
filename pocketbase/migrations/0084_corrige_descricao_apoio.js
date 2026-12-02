/// <reference path="../pb_data/types.d.ts" />

/**
 * 0084 — a descrição de apoio ficou igual ao modelo ("CP1500").
 *
 * O QUE ACONTECEU: a 0083 acertou o título (modelo) e as fotos, mas gravou
 * `descricao_completa` também como "CP1500". A causa está no hook, não nesta
 * migration: `if (!descricao) descricao = ci.getString('description')` — e
 * `descricao` já vinha preenchida com o que o formulário mandou. O teste nunca
 * dava falso e o texto comercial do cadastro nunca era lido.
 *
 * Consertado no hook (0.0.373). Esta migration corrige o DADO que já ficou
 * gravado na versão 5, porque migration aplicada não reexecuta.
 */
migrate(
  (app) => {
    let cat = null
    try {
      cat = app.findFirstRecordByFilter('catalog_items', 'code = {:c}', { c: 'CP1500' })
    } catch (_) {}
    const textoComercial = cat ? cat.getString('description') : ''
    if (!textoComercial) return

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
        // get() em campo json devolve BYTES no JSVM — sempre getString.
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
        // Só conserta quando o texto de apoio está vazio ou repetindo o modelo.
        const apoio = String(it['descricao_completa'] || '').trim()
        const titulo = String(it['descricao'] || '').trim()
        if (!apoio || apoio === titulo) {
          it['descricao_completa'] = textoComercial
          mudou = true
        }
      }
      if (!mudou) continue
      prop.set('itens', itens)
      app.save(prop)
    }
  },
  (app) => {
    // Reversão: devolve o campo vazio, que é de onde este dado partiu.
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
        const bruto = prop.getString('itens')
        if (bruto) itens = JSON.parse(bruto)
      } catch (_) {
        itens = []
      }
      if (!Array.isArray(itens) || !itens.length) continue
      for (let k = 0; k < itens.length; k++) {
        if (itens[k]) itens[k]['descricao_completa'] = ''
      }
      prop.set('itens', itens)
      app.save(prop)
    }
  },
)
