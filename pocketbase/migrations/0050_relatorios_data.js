/// <reference path="../pb_data/types.d.ts" />

/**
 * 0050 — `crm_relatorios` ganha campo de data de criação.
 *
 * DEFEITO ENCONTRADO NO USO REAL (24/11/2026)
 *
 * O dono pediu relatório de **OS abertas** ao assistente de Serviços. O agente
 * gravou certo (`dsq65fvh51ymipo`, tipo=servicos), mas a tela abriu um
 * relatório de **negociações**. Ele não estava errado em reclamar.
 *
 * Causa: a coleção `crm_relatorios` foi criada na 0045 SEM nenhum campo de
 * data — os registros não têm `created`. Sem data:
 *   - `sort: '-created'` dá erro 400;
 *   - `sort: '-id'` ordena alfabeticamente: "1tndz..." < "4ek9..." < "dsq65...",
 *     o que NÃO é ordem de criação. O relatório de OS era o mais novo e ficava
 *     em terceiro na lista — a tela mostrava outro.
 *
 * Correção: campo `criado_em` (date) preenchido na gravação, e a tela ordena
 * por ele. Registros antigos recebem a data pelo `updated`... que também não
 * existe. Então os antigos ficam com data vazia e são empurrados para o fim —
 * o que é honesto: relatório sem data é relatório antigo, de teste.
 */
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('crm_relatorios')
    if (!col.fields.getByName('criado_em')) {
      col.fields.add(new DateField({ name: 'criado_em' }))
    }
    // Campo automático do PocketBase também, para os próximos registros não
    // dependerem do app preencher.
    if (!col.fields.getByName('created')) {
      col.fields.add(new AutodateField({ name: 'created', onCreate: true, onUpdate: false }))
    }
    app.save(col)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('crm_relatorios')
      const a = col.fields.getByName('criado_em')
      if (a) col.fields.removeById(a.id)
      const b = col.fields.getByName('created')
      if (b) col.fields.removeById(b.id)
      app.save(col)
    } catch (_) {}
  },
)
