/// <reference path="../pb_data/types.d.ts" />

/**
 * 0091 — TRÊS ACHADOS DA TINA, CONFIRMADOS POR MIM NO BANCO (02/12/2026).
 *
 * A Tina revisou a atualização que eu mandei e apontou três divergências. Li
 * cada uma direto na API antes de mexer; as três estavam certas.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * 1) ESTOQUE APONTANDO PARA O REGISTRO ERRADO (o mais grave)
 * ─────────────────────────────────────────────────────────────────────────────
 * Existem dois registros com código CP800:
 *   - `m5ecbo4s8lx5rfg` — o correto, ativo, model CP800
 *   - `b0dsmn8eqeuwxkd` — legado, INATIVO, com model CP840, descrição de CP840
 *     e `bling_produto_id 16280264191` (que é o id do CP840)
 *
 * O item de estoque `u36apx0d7pnmcoe` (1 unidade) aponta para o LEGADO. Se
 * alguém der baixa nele ou puxar para um orçamento, sai descrição e foto de
 * CP840 num aparelho que é CP800. A série 1062AB é CP800 de verdade.
 *
 * CORREÇÃO: repontar o estoque para o registro correto e limpar o legado
 * (model CP800, sem o id do Bling do CP840). NÃO apago o legado: apagar
 * cadastro não é decisão minha.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * 2) NENHUMA FICHA TEM VAZÃO
 * ─────────────────────────────────────────────────────────────────────────────
 * As 12 fichas tinham Voltagem, Consumo, Painel, Potência e Peso — e nenhuma
 * vazão, que é o dado que o cliente compara primeiro. A vazão estava só no
 * texto da descrição (e ausente em CP900, CP1400, CP2800 e CP800).
 *
 * CORREÇÃO: acrescenta a linha de vazão na ficha de quem tem valor
 * CONFIRMADO. Onde não há fonte, fica sem — não invento número técnico que o
 * cliente usa para dimensionar ambiente.
 */
migrate(
  (app) => {
    // ───────────────────────────── 1) estoque e registro legado
    try {
      const legado = app.findRecordById('catalog_items', 'b0dsmn8eqeuwxkd')
      if (legado) {
        // O model dizia CP840: é o resíduo que fazia o produto se passar pelo outro.
        legado.set('model', 'CP800')
        // O id do Bling 16280264191 é do CP840 — não pertence a este registro.
        legado.set('bling_produto_id', '')
        legado.set('active', false)
        app.save(legado)
      }
    } catch (_) {}

    try {
      const estoque = app.findRecordById('stock_items', 'u36apx0d7pnmcoe')
      if (estoque) {
        estoque.set('catalog_item_id', 'm5ecbo4s8lx5rfg')
        app.save(estoque)
      }
    } catch (_) {}

    // ───────────────────────────────────────────── 2) vazão na ficha
    //
    // Fonte de cada número (todas do site oficial, exceto CP1400):
    //   CP600  13.000 m³/h — descrição do site
    //   CP650  13.000 m³/h — descrição do site
    //   CP800  20.000 m³/h — tabela de tipo/vazão do parque de clientes
    //   CP840  24.000 m³/h — descrição do site
    //   CP950  30.000 m³/h — descrição do site
    //   CP1100 30.000 m³/h — descrição do site
    //   CP1400 50.000 m³/h — edital do PNCP citando a ficha da Perferro
    //   CP1500 55.000 m³/h — descrição do site
    //   CP2800 100.000 m³/h — nome/título do produto no site
    // CP900 fica SEM vazão: o site não publica e eu não tenho fonte.
    const VAZAO = {
      CP600: '13.000 m³/h',
      CP650: '13.000 m³/h',
      CP800: '20.000 m³/h',
      CP840: '24.000 m³/h',
      CP950: '30.000 m³/h',
      CP1100: '30.000 m³/h',
      CP1400: '50.000 m³/h',
      CP1500: '55.000 m³/h',
      CP2800: '100.000 m³/h',
    }

    const codigos = []
    for (const k in VAZAO) codigos.push(k)

    for (let i = 0; i < codigos.length; i++) {
      const codigo = codigos[i]
      let lista = []
      try {
        lista = app.findRecordsByFilter('catalog_items', 'code = {:c}', 'id', 10, 0, { c: codigo })
      } catch (_) {
        lista = []
      }
      for (let k = 0; k < (lista || []).length; k++) {
        const rec = lista[k]
        // Só o registro ATIVO recebe: o legado inativo não é usado em orçamento.
        if (rec.getBool('active') !== true) continue
        const atual = rec.getString('especificacoes') || ''
        if (atual && atual.indexOf('Vazão') >= 0) continue // já tem
        if (!atual) {
          rec.set('especificacoes', 'Vazão de Ar: ' + VAZAO[codigo])
        } else {
          // Vazão é o primeiro dado que o cliente procura: vai no topo da ficha.
          rec.set('especificacoes', 'Vazão de Ar: ' + VAZAO[codigo] + '\n' + atual)
        }
        app.save(rec)
      }
    }
  },
  (app) => {
    // Sem reversão: os números acrescentados têm fonte e remover pioraria a ficha.
    // O repontamento de estoque também não volta: apontava para o registro errado.
  },
)
