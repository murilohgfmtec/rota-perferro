/// <reference path="../pb_data/types.d.ts" />

/**
 * PAPEL "PERSONALIZADO" (custom) — o banco passa a aceitar de verdade.
 *
 * PEDIDO DO DONO (27/11/2026):
 *   "Precisa ter o campo personalizado real, as telas elas não podem apenas se
 *    basear se é vendedor, técnico ou administrador para decidir o que mostrar
 *    ou não, ela precisa verificar os campos selecionados daquele usuário. Um
 *    técnico com acesso ao funil de vendas deveria ser transformado em um
 *    Personalizado."
 *
 * PROBLEMA: a tela oferecia "personalizado", mas o select `role` só aceitava
 * admin | technician | sales. Escolher personalizado gravava `sales` — foi
 * assim que o Adriano ficou "vendedor" com permissões de técnico.
 *
 * SEGUNDA TENTATIVA (esta): a primeira versão fazia
 *   `campoRole.values = valores.concat(['custom']); app.save(col)`
 * e NÃO funcionou — o select continuou com 3 valores e o PATCH devolvia
 * "Invalid value custom". Mutar a propriedade do campo existente não persiste.
 *
 * Aqui o campo é SUBSTITUÍDO por um novo SelectField com os quatro valores,
 * ocupando a mesma posição e mantendo o mesmo `id` (para não perder os dados
 * já gravados nessa coluna).
 */
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('users')

    let idx = -1
    let idCampo = ''
    for (let i = 0; i < col.fields.length; i++) {
      if (col.fields[i].name === 'role') {
        idx = i
        idCampo = col.fields[i].id
      }
    }

    const novo = new SelectField({
      name: 'role',
      maxSelect: 1,
      values: ['admin', 'technician', 'sales', 'custom'],
    })
    // Mesmo id: a coluna é a mesma, só ganha um valor permitido a mais.
    if (idCampo) novo.id = idCampo

    if (idx >= 0) {
      col.fields[idx] = novo
    } else {
      col.fields.add(novo)
    }

    app.save(col)
  },
  (app) => {
    /* estrutural: deixar `custom` no select não atrapalha nada */
  },
)
