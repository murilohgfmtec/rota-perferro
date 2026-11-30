/// <reference path="../pb_data/types.d.ts" />

/**
 * 0073 — HISTÓRICO DE ORÇAMENTOS: cada salvamento vira um registro novo.
 *
 * PROBLEMA RELATADO PELO DONO (27/11/2026): "ao criar orçamentos de uma
 * negociação, esses orçamentos não ficam salvos para ser enviados novamente
 * posteriormente, ou algum histórico para saber se foi criado um orçamento e
 * quando foi criado".
 *
 * CAUSA: a rota `POST /crm/propostas` fazia UPSERT — procurava um rascunho da
 * mesma negociação e sobrescrevia. Na prática existia UM orçamento por
 * negociação: o segundo apagava o primeiro, o número antigo continuava no
 * registro e nada indicava que houve uma versão anterior. Um orçamento já
 * enviado ao cliente podia ser reescrito sem deixar rastro.
 *
 * DECISÃO DE DESENHO — guardar VERSÃO, não sobrescrever:
 *   - `versao` (número): começa em 1 e sobe a cada novo orçamento da mesma
 *     negociação. O histórico é a própria lista ordenada por versão.
 *   - `criado_em` (texto ISO): `created` é autodate e não sai legível nos hooks
 *     do JSVM — o mesmo motivo que já obrigou `crm_interacoes.quando`. Sem este
 *     campo, a tela não consegue mostrar "criado em".
 *   - O CÓDIGO do orçamento passa a ser único por versão (idx composto), porque
 *     duas versões do mesmo documento não podem ter o mesmo número.
 *
 * POR QUE O ÍNDICE ANTIGO PRECISA CAIR: existe
 * `idx_crm_proposta_numero` UNIQUE só em `numero`. Com ele, salvar uma segunda
 * versão do mesmo orçamento estoura "constraint failed" — foi o que aconteceria
 * assim que o upsert fosse removido. Trocar por (numero, versao) mantém a
 * garantia de que um código não se repete na MESMA versão e libera as versões
 * seguintes.
 *
 * DADOS EXISTENTES: todo orçamento já gravado é a versão 1 da sua negociação.
 * Preencho `versao` e `criado_em` antes de criar o índice, senão os registros
 * antigos ficariam com versao NULL e o índice único não indexaria nada deles.
 */
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('crm_propostas')

    // ---------- campos novos ----------
    if (!col.fields.getByName('versao')) {
      col.fields.add(
        new NumberField({
          name: 'versao',
          required: false,
          onlyInt: true,
          min: 1,
        }),
      )
    }
    if (!col.fields.getByName('criado_em')) {
      col.fields.add(
        new TextField({
          name: 'criado_em',
          required: false,
        }),
      )
    }
    app.save(col)

    // ---------- backfill ----------
    // Versão 1 e data de criação para o que já existe. `created` sai vazio no
    // hook, então uso updated como aproximação quando não há nada melhor — é
    // melhor ter uma data do que "criado em —" na tela.
    try {
      app
        .db()
        .newQuery('UPDATE crm_propostas SET versao = 1 WHERE versao IS NULL OR versao = 0')
        .execute()
      app
        .db()
        .newQuery(
          "UPDATE crm_propostas SET criado_em = COALESCE(NULLIF(created,''), NULLIF(updated,''), datetime('now')) " +
            "WHERE criado_em IS NULL OR criado_em = ''",
        )
        .execute()
    } catch (_) {
      // Sem coluna criada por ALTER o UPDATE falha em silêncio em alguns casos;
      // o laço abaixo garante o preenchimento pelo caminho do registro.
      const todos = app.findRecordsByFilter('crm_propostas', 'id != ""', '', 0, 0)
      for (let i = 0; i < todos.length; i++) {
        const r = todos[i]
        if (!r.get('versao')) r.set('versao', 1)
        if (!r.getString('criado_em')) {
          r.set('criado_em', new Date().toISOString())
        }
        try {
          app.save(r)
        } catch (_) {}
      }
    }

    // ---------- índices ----------
    const col2 = app.findCollectionByNameOrId('crm_propostas')
    // Um código por versão, não um código para sempre.
    col2.indexes = col2.indexes.filter(function (ix) {
      return String(ix).indexOf('idx_crm_proposta_numero') < 0
    })
    if (col2.indexes.join(' ').indexOf('idx_crm_proposta_numero_versao') < 0) {
      col2.indexes.push(
        'CREATE UNIQUE INDEX idx_crm_proposta_numero_versao ON crm_propostas (numero, versao)',
      )
    }
    if (col2.indexes.join(' ').indexOf('idx_crm_proposta_negociacao') < 0) {
      col2.indexes.push(
        'CREATE INDEX idx_crm_proposta_negociacao ON crm_propostas (negociacao_id, versao)',
      )
    }
    app.save(col2)
  },
  (app) => {
    const col = app.findCollectionByNameOrId('crm_propostas')
    col.indexes = col.indexes.filter(function (ix) {
      const s = String(ix)
      return (
        s.indexOf('idx_crm_proposta_numero_versao') < 0 &&
        s.indexOf('idx_crm_proposta_negociacao') < 0
      )
    })
    col.indexes.push('CREATE UNIQUE INDEX idx_crm_proposta_numero ON crm_propostas (numero)')
    app.save(col)

    const col2 = app.findCollectionByNameOrId('crm_propostas')
    if (col2.fields.getByName('versao')) col2.fields.removeByName('versao')
    if (col2.fields.getByName('criado_em')) col2.fields.removeByName('criado_em')
    app.save(col2)
  },
)
