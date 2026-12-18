/// <reference path="../pb_data/types.d.ts" />

/**
 * O TÉCNICO PRECISA LER O RELATÓRIO DA PRÓPRIA OS (18/12/2026).
 *
 * DEFEITO ENCONTRADO NO TESTE DO OFFLINE, medido com o token de um técnico de
 * verdade: `GET /api/collections/service_reports` respondia **403** para ele,
 * mesmo na OS em que ele é o responsável.
 *
 * As regras eram:
 *   list/view: @request.auth.role = 'admin' || permissions.service_orders.view
 *   create/update: ... || service_order_id.technician_id = @request.auth.id
 *
 * Ou seja: o técnico podia CRIAR e ALTERAR o relatório da OS dele, mas não podia
 * LER. Isso não aparecia na tela porque o relatório era lido e gravado na MESMA
 * sessão em que ele acabara de salvar (o objeto ficava em memória). O defeito só
 * aparece quando a tela precisa RELER o relatório do servidor — e era exatamente
 * isso que o modo offline faz ao baixar a OS: o download ficava com a cópia sem
 * `id` e sem fotos, e o PDF offline saía sem imagem.
 *
 * A CORREÇÃO repete a condição que já valia para escrita (`o técnico dono da OS`),
 * então NÃO amplia o que ele já podia fazer — apenas permite ler o que ele
 * próprio escreve. Quem enxerga o relatório continua sendo quem enxerga a OS.
 *
 * NÃO mexo em `users`: ela guarda hash de senha e permissões, e abri-la seria
 * outro problema. Aqui o alcance é uma linha por OS do próprio técnico.
 */

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('service_reports')

    // A condição do técnico dono da OS — a MESMA que já valia para escrever.
    const donoDaOs = 'service_order_id.technician_id = @request.auth.id'

    col.listRule =
      "@request.auth.id != '' && (@request.auth.role = 'admin' || @request.auth.permissions.service_orders.view = true || " +
      donoDaOs +
      ')'
    col.viewRule =
      "@request.auth.id != '' && (@request.auth.role = 'admin' || @request.auth.permissions.service_orders.view = true || " +
      donoDaOs +
      ')'

    app.save(col)
  },
  (app) => {
    // Volta ao estado anterior (sem a leitura do técnico).
    const col = app.findCollectionByNameOrId('service_reports')
    col.listRule =
      "@request.auth.id != '' && (@request.auth.role = 'admin' || @request.auth.permissions.service_orders.view = true)"
    col.viewRule =
      "@request.auth.id != '' && (@request.auth.role = 'admin' || @request.auth.permissions.service_orders.view = true)"
    app.save(col)
  },
)
