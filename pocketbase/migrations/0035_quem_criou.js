/// <reference path="../pb_data/types.d.ts" />

/**
 * 0035 — Quem criou a OS e a tarefa.
 *
 * PEDIDO DO DONO (19/11/2026): a tarefa agendada e a OS criada precisam
 * mostrar QUAL VENDEDOR criou, e isso precisa aparecer para o administrador,
 * para os outros vendedores e para os técnicos. Motivo prático: quando o
 * técnico chega no cliente e algo não bate, ele precisa saber com quem falar —
 * e não adianta ligar para o vendedor errado.
 *
 * O PocketBase não guarda "quem criou" em coleção comum (só registra o autor
 * de arquivo e de log). Então o campo é explícito nos dois lugares.
 *
 * Dois campos, de propósito:
 *  - `criado_por` (relation): é o dado real, serve para filtrar e para regra.
 *  - `criado_por_nome` (text): cópia do nome no momento da criação. Se o
 *    usuário for renomeado ou desativado depois, o histórico continua legível —
 *    e a agenda não precisa de uma consulta extra por linha para mostrar.
 */
migrate(
  (app) => {
    // ---------- OS ----------
    const os = app.findCollectionByNameOrId('service_orders')
    if (!os.fields.getByName('criado_por')) {
      os.fields.add(
        new RelationField({
          name: 'criado_por',
          collectionId: '_pb_users_auth_',
          maxSelect: 1,
        }),
      )
    }
    if (!os.fields.getByName('criado_por_nome')) {
      os.fields.add(new TextField({ name: 'criado_por_nome' }))
    }
    app.save(os)

    // ---------- tarefas ----------
    const tarefas = app.findCollectionByNameOrId('crm_tarefas')
    if (!tarefas.fields.getByName('criado_por')) {
      tarefas.fields.add(
        new RelationField({
          name: 'criado_por',
          collectionId: '_pb_users_auth_',
          maxSelect: 1,
        }),
      )
    }
    if (!tarefas.fields.getByName('criado_por_nome')) {
      tarefas.fields.add(new TextField({ name: 'criado_por_nome' }))
    }
    // Técnico precisa enxergar a tarefa: é ele quem vai falar com o criador.
    tarefas.listRule =
      "@request.auth.id != '' && (@request.auth.role = 'admin' || responsavel_id = @request.auth.id || @request.auth.permissions.crm.view = true || @request.auth.role = 'technician')"
    tarefas.viewRule = tarefas.listRule
    app.save(tarefas)

    // ---------- negociação ----------
    const neg = app.findCollectionByNameOrId('crm_negociacoes')
    if (!neg.fields.getByName('criado_por_nome')) {
      neg.fields.add(new TextField({ name: 'criado_por_nome' }))
    }
    app.save(neg)
  },
  (app) => {
    for (const nome of ['service_orders', 'crm_tarefas']) {
      try {
        const col = app.findCollectionByNameOrId(nome)
        const a = col.fields.getByName('criado_por_nome')
        if (a) col.fields.removeById(a.id)
        const b = col.fields.getByName('criado_por')
        if (b) col.fields.removeById(b.id)
        app.save(col)
      } catch (_) {}
    }
  },
)
