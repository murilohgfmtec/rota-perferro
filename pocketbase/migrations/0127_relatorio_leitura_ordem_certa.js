/// <reference path="../pb_data/types.d.ts" />

/**
 * O TÉCNICO PRECISA LER O RELATÓRIO DA PRÓPRIA OS (18/12/2026).
 *
 * DEFEITO ENCONTRADO NO TESTE DO OFFLINE, medido com o token de um técnico de
 * verdade: `GET /api/collections/service_reports` respondia **403** para ele,
 * mesmo na OS em que ele é o responsável.
 *
 * As regras eram:
 *   list/view: role = 'admin' || permissions.service_orders.view
 *   create/update: ... || service_order_id.technician_id = @request.auth.id
 *
 * O técnico podia CRIAR e ALTERAR o relatório da OS dele, mas não podia LER.
 * Não aparecia na tela porque o objeto ficava em memória na mesma sessão do
 * salvamento. O defeito só aparece quando a tela RELÊ o relatório do servidor —
 * e é exatamente isso que o download offline faz: a cópia ficava sem `id` e sem
 * fotos, e o PDF offline saía sem imagem.
 *
 * ── A ORDEM DA EXPRESSÃO É O PONTO CRÍTICO (0127) ──────────────────────────
 *
 * A 0126 pôs a condição do técnico por ÚLTIMO:
 *   admin || permissions.service_orders.view || service_order_id.technician_id
 *
 * e continuou dando 403. Motivo: o técnico tem `permissions` NULO (ele é
 * técnico; o campo só existe para quem tem papel personalizado). Avaliar
 * `@request.auth.permissions.service_orders.view` sobre nulo não devolve
 * "falso" — a avaliação falha, e a regra inteira vira 403 antes de chegar ao
 * `||` seguinte.
 *
 * A PROVA está na regra de `service_orders`, que funciona para o técnico: lá a
 * condição dele vem ANTES da de permissões. Aqui faço o mesmo: a condição do
 * dono vem primeiro, e o curto-circuito do `||` resolve antes de tocar em
 * `permissions`.
 *
 * ALCANCE: não amplia nada. O técnico passa a ler o relatório da OS em que ele
 * já podia escrever — uma linha por OS dele.
 */

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('service_reports')

    // Ordem que funciona para quem tem `permissions` nulo: dono ANTES de permissões.
    const donoDaOs = 'service_order_id.technician_id = @request.auth.id'
    const regra =
      "@request.auth.id != '' && (@request.auth.role = 'admin' || " +
      donoDaOs +
      ' || @request.auth.permissions.service_orders.view = true)'

    col.listRule = regra
    col.viewRule = regra

    app.save(col)
  },
  (app) => {
    const col = app.findCollectionByNameOrId('service_reports')
    col.listRule =
      "@request.auth.id != '' && (@request.auth.role = 'admin' || @request.auth.permissions.service_orders.view = true)"
    col.viewRule = col.listRule
    app.save(col)
  },
)
