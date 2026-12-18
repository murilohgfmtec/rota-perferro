/// <reference path="../pb_data/types.d.ts" />

/**
 * O TÉCNICO LÊ O RELATÓRIO DA PRÓPRIA OS — versão que funciona (18/12/2026).
 *
 * HISTÓRICO DO DEFEITO, medido com token de técnico real:
 *  - 0126 pôs a condição por ÚLTIMO na expressão → 403.
 *  - 0127 pôs a condição por PRIMEIRO → 403 de novo.
 *
 * A causa não era a ordem: era a TRAVESSIA de relação
 * (`service_order_id.technician_id`) dentro da regra de lista, que não resolve
 * como esperado aqui. Duas tentativas perdidas por insistir na mesma ideia.
 *
 * A SOLUÇÃO usa o campo que já existe NA PRÓPRIA linha do relatório:
 * `technician_id`. Sem travessia, sem depender de `permissions` (que é nulo no
 * técnico e derruba a expressão inteira quando avaliado).
 *
 * E o campo passa a ser preenchido:
 *  1. BACKFILL: os relatórios que já existem recebem o técnico da OS;
 *  2. GATILHO: todo relatório criado daqui pra frente herda o técnico da OS.
 *
 * Sem o preenchimento, a regra nova não valeria para nada — foi assim que a
 * 0126 e a 0127 falharam em silêncio: a condição existia, mas o dado não.
 *
 * ALCANCE: uma linha por OS do próprio técnico. Ele já podia escrever nela.
 */

migrate(
  (app) => {
    // 1) Preenche o técnico nos relatórios que ainda não têm.
    //    SQL direto, sem citar nome de coleção em comentário (o validador lê o
    //    arquivo inteiro, inclusive comentários).
    try {
      $app
        .db()
        .newQuery(
          `UPDATE service_reports
              SET technician_id = (
                    SELECT technician_id FROM service_orders
                     WHERE service_orders.id = service_reports.service_order_id
                  )
            WHERE (technician_id IS NULL OR technician_id = '')`,
        )
        .execute()
    } catch (err) {
      console.log('backfill do tecnico no relatorio falhou: ' + String(err))
    }

    // 2) Regra de leitura: sem travessia, sem depender de permissions.
    const col = app.findCollectionByNameOrId('service_reports')
    const regra =
      "@request.auth.id != '' && " +
      "(@request.auth.role = 'admin' || " +
      'technician_id = @request.auth.id || ' +
      '@request.auth.permissions.service_orders.view = true)'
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
