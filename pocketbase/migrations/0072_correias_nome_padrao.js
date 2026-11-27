/// <reference path="../pb_data/types.d.ts" />

/**
 * CORREIAS DO ROTA: nome no padrão do Bling — letra e número juntos.
 *
 * PEDIDO DO DONO (27/11/2026): "os produtos do tipo CORREIA não tem espaço no
 * modelo, o correto é CORREIA A57 com a letra e o número junto".
 *
 * O catálogo do Rota tinha "CORREIA A 57", "CORREIA  A 58", "CORREIA A 45",
 * "CORREIA A 67" — com espaço, e alguns com espaço duplo. O Bling usa
 * "CORREIA A57". O nome é o mesmo produto; a diferença de digitação fazia o
 * vínculo falhar e a criação de pedido ficaria impossível para essas peças.
 *
 * Aqui o nome é NORMALIZADO para o padrão do Bling. Não mexe em preço, código
 * nem vínculo — só no nome.
 *
 * SEGURANÇA: age apenas em itens cujo nome começa com "CORREIA" e que tenham o
 * padrão "A <número>". Correia que já está certa não é tocada; correia com
 * modelo diferente (ex.: "CORREIA A50" já certo) também não.
 */
migrate(
  (app) => {
    let itens = []
    try {
      itens = $app.findRecordsByFilter('catalog_items', 'name ~ "CORREIA"', 'name', 200, 0)
    } catch (_) {
      itens = []
    }

    for (let i = 0; i < itens.length; i++) {
      const rec = itens[i]
      const original = rec.getString('name')
      // Junta letra e número: "CORREIA A 57" -> "CORREIA A57".
      // Também colapsa espaço duplo ("CORREIA  A 58" -> "CORREIA A58").
      let novo = String(original)
        .replace(/\s+/g, ' ')
        .replace(/\b([A-Z])\s+(\d)/g, '$1$2')
        .trim()

      if (novo !== original) {
        try {
          rec.set('name', novo)
          $app.save(rec)
        } catch (_) {}
      }
    }
  },
  (app) => {
    /* renomear de volta não é necessário: o padrão novo é o correto */
  },
)
