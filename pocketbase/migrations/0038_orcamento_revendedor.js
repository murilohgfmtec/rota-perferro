/// <reference path="../pb_data/types.d.ts" />

/**
 * 0038 — Orçamento: revendedor, fotos do catálogo e anexos.
 *
 * PEDIDO DO DONO (19/11/2026):
 *
 * 1. "O orçamento pode ser de revendedores mas também de vendedores internos
 *    que só usam a logo da Perferro, precisa ficar preparado para isso."
 *    → o revendedor é OPCIONAL na proposta. Sem revendedor, o documento sai
 *      só com a marca Perferro. Com revendedor, sai com as duas logos.
 *
 * 2. "No cadastro poderiam ter a possibilidade de anexar fotos de cada modelo,
 *    que são carregadas para o orçamento quando se adiciona um dos equipamentos."
 *    → campo de foto no CATÁLOGO (`catalog_items`). Ao montar o orçamento, a
 *      foto do item entra sozinha, sem o vendedor procurar arquivo.
 *
 * 3. "Mas o vendedor pode anexar projetos, simulações 3D, etc."
 *    → campo de anexos na PROPOSTA, livre: planta, 3D, memorial.
 *
 * Por que logo em coleção e não no usuário: um revendedor tem uma logo só, e
 * vários vendedores podem atender o mesmo revendedor. Guardar no revendedor
 * evita recadastrar imagem a cada usuário.
 */
migrate(
  (app) => {
    // ---------- revendedores ----------
    const rev = new Collection({
      name: 'crm_revendedores',
      type: 'base',
      listRule:
        "@request.auth.id != '' && (@request.auth.role = 'admin' || @request.auth.role = 'sales' || @request.auth.permissions.crm.view = true)",
      viewRule:
        "@request.auth.id != '' && (@request.auth.role = 'admin' || @request.auth.role = 'sales' || @request.auth.permissions.crm.view = true)",
      createRule:
        "@request.auth.id != '' && (@request.auth.role = 'admin' || @request.auth.permissions.crm.edit = true)",
      updateRule:
        "@request.auth.id != '' && (@request.auth.role = 'admin' || @request.auth.permissions.crm.edit = true)",
      deleteRule: "@request.auth.role = 'admin'",
      fields: [
        { name: 'nome', type: 'text', required: true },
        { name: 'razao_social', type: 'text' },
        { name: 'cnpj', type: 'text' },
        { name: 'telefone', type: 'text' },
        { name: 'email', type: 'text' },
        { name: 'cidade', type: 'text' },
        { name: 'representante', type: 'text' },
        { name: 'representante_telefone', type: 'text' },
        { name: 'representante_email', type: 'text' },
        // Logo do revendedor: aparece no orçamento junto com a da Perferro.
        {
          name: 'logo',
          type: 'file',
          maxSelect: 1,
          maxSize: 5242880,
          mimeTypes: ['image/jpeg', 'image/png', 'image/svg+xml', 'image/webp'],
        },
        { name: 'ativo', type: 'bool' },
        { name: 'observacoes', type: 'text' },
      ],
      indexes: ['CREATE INDEX idx_revendedor_nome ON crm_revendedores (nome)'],
    })
    app.save(rev)

    // ---------- fotos no catálogo ----------
    // Foto por modelo: entra sozinha no orçamento quando o item é escolhido.
    const cat = app.findCollectionByNameOrId('catalog_items')
    if (!cat.fields.getByName('fotos')) {
      cat.fields.add(
        new FileField({
          name: 'fotos',
          maxSelect: 6,
          maxSize: 5242880,
          mimeTypes: ['image/jpeg', 'image/png', 'image/webp'],
        }),
      )
    }
    if (!cat.fields.getByName('especificacoes')) {
      cat.fields.add(new TextField({ name: 'especificacoes' }))
    }
    app.save(cat)

    // ---------- proposta: revendedor, representante e anexos ----------
    const prop = app.findCollectionByNameOrId('crm_propostas')
    if (!prop.fields.getByName('revendedor_id')) {
      prop.fields.add(
        new RelationField({
          name: 'revendedor_id',
          collectionId: rev.id,
          maxSelect: 1,
        }),
      )
    }
    if (!prop.fields.getByName('representante_nome')) {
      prop.fields.add(new TextField({ name: 'representante_nome' }))
    }
    if (!prop.fields.getByName('representante_telefone')) {
      prop.fields.add(new TextField({ name: 'representante_telefone' }))
    }
    if (!prop.fields.getByName('representante_email')) {
      prop.fields.add(new TextField({ name: 'representante_email' }))
    }
    // Anexos do vendedor: projeto, simulação 3D, planta, memorial.
    if (!prop.fields.getByName('anexos')) {
      prop.fields.add(
        new FileField({
          name: 'anexos',
          maxSelect: 10,
          maxSize: 20971520,
          mimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'],
        }),
      )
    }
    if (!prop.fields.getByName('condicoes')) {
      prop.fields.add(new TextField({ name: 'condicoes' }))
    }
    // Snapshot do cliente: o orçamento enviado não muda se o cadastro mudar.
    if (!prop.fields.getByName('cliente_nome')) {
      prop.fields.add(new TextField({ name: 'cliente_nome' }))
    }
    app.save(prop)

    // ---------- usuário: a qual revendedor pertence ----------
    const users = app.findCollectionByNameOrId('users')
    if (!users.fields.getByName('revendedor_id')) {
      users.fields.add(
        new RelationField({
          name: 'revendedor_id',
          collectionId: rev.id,
          maxSelect: 1,
        }),
      )
    }
    app.save(users)
  },
  (app) => {
    for (const nome of ['crm_revendedores']) {
      try {
        app.delete(app.findCollectionByNameOrId(nome))
      } catch (_) {}
    }
    try {
      const cat = app.findCollectionByNameOrId('catalog_items')
      for (const campo of ['fotos', 'especificacoes']) {
        const f = cat.fields.getByName(campo)
        if (f) cat.fields.removeById(f.id)
      }
      app.save(cat)
    } catch (_) {}
  },
)
