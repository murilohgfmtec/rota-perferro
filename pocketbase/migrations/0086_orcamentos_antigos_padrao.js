/// <reference path="../pb_data/types.d.ts" />

/**
 * 0086 — ORÇAMENTOS ANTIGOS TAMBÉM NO PADRÃO: TÍTULO = MODELO.
 *
 * A Tina apontou na conferência de 02/12/2026: a ORC-2026-4772 (Braço Forte)
 * ainda tinha o texto comercial inteiro no TÍTULO do item. Corrigi a 8779 e o
 * padrão do sistema, mas os orçamentos feitos ANTES continuavam com o erro —
 * e eles vão ser reenviados ao cliente, não ficam no histórico para sempre.
 *
 * ACHADOS NA BASE (conferidos um a um):
 *   ORC-2026-4772 v1: "Exaustor industrial com instalação — inclui duto de 3 m..."
 *   ORC-2026-4773 v1..v3: "Climatizador evaporativo CP1500 com instalação e reforço..."
 *
 * O QUE FAZ EM CADA UM:
 *  - o título vira o MODELO, extraído do próprio texto (nada inventado);
 *  - o texto que estava no título passa para `descricao_completa`;
 *  - não toca em valor, quantidade, condição nem observação.
 *
 * O QUE **NÃO** FAZ: não enriquece com a ficha do catálogo. Aqueles itens foram
 * escritos à mão pelo vendedor e não têm `catalog_item_id`; inventar o vínculo
 * faria o PDF afirmar especificação que ninguém conferiu.
 *
 * MOTIVO DE SER MIGRATION: o preview perde dado entre sessões e o orçamento
 * voltaria ao estado antigo; e em produção esta correção precisa valer depois
 * de publicada, não só enquanto eu estiver olhando.
 */
migrate(
  (app) => {
    /** Modelo a partir do texto: CP1500, CP1400, EX-01... Sem inventar. */
    function modeloDoTexto(texto) {
      const t = String(texto || '')
      // Primeiro tenta um código de modelo conhecido (2-6 letras/dígitos).
      const acha = t.match(/\b(CP\s?-?\s?\d{3,4}|EX\s?-?\s?\d{1,3}|CP\s?\d{3,4})\b/i)
      if (acha) return String(acha[1]).toUpperCase().replace(/\s+/g, '')
      // Exaustor não tem código no cadastro: usa o nome curto do produto.
      if (/exaustor/i.test(t)) return 'Exaustor industrial'
      return ''
    }

    let propostas = []
    try {
      propostas = app.findRecordsByFilter('crm_propostas', 'id != ""', '-id', 500, 0)
    } catch (_) {
      propostas = []
    }

    for (let p = 0; p < (propostas || []).length; p++) {
      const prop = propostas[p]

      // ARMADILHA DO JSVM: em campo json, get() devolve BYTES. Só getString.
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
        const titulo = String(it['descricao'] || '').trim()
        // Só mexe em título longo, que é o sintoma do erro. Título curto
        // ("CP1500", "Instalação") já está certo e fica como está.
        if (titulo.length <= 40) continue

        const modelo = modeloDoTexto(titulo)
        if (!modelo) continue

        it['descricao_completa'] = titulo
        it['descricao'] = modelo
        mudou = true
      }

      if (!mudou) continue
      prop.set('itens', itens)
      app.save(prop)
    }
  },
  (app) => {
    // Reversão: devolve o texto longo para o título, como estava.
    let propostas = []
    try {
      propostas = app.findRecordsByFilter('crm_propostas', 'id != ""', '-id', 500, 0)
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
      let mudou = false
      for (let k = 0; k < itens.length; k++) {
        const it = itens[k] || {}
        const apoio = String(it['descricao_completa'] || '').trim()
        const titulo = String(it['descricao'] || '').trim()
        if (apoio && titulo.length <= 40) {
          it['descricao'] = apoio
          mudou = true
        }
      }
      if (!mudou) continue
      prop.set('itens', itens)
      app.save(prop)
    }
  },
)
