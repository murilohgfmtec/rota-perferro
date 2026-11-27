/// <reference path="../pb_data/types.d.ts" />

/**
 * PAPEL "PERSONALIZADO" (custom) — força o select `role` a aceitar `custom`.
 *
 * POR QUE ESTA MIGRATION EXISTE: a 0068 tentou o mesmo e NÃO funcionou —
 * mutar `campoRole.values` e salvar a coleção não persistiu. O select continuou
 * com admin | technician | sales e qualquer PATCH com `custom` devolvia
 * "Invalid value custom". Como a 0068 já está aplicada, ela não reexecuta:
 * a correção precisa vir em migration nova.
 *
 * O QUE MUDA AQUI: o campo `role` é SUBSTITUÍDO por um SelectField novo com os
 * quatro valores, mantendo o mesmo `id` (a coluna é a mesma, para não perder o
 * papel já gravado de ninguém) e a mesma posição.
 *
 * EFEITO NO SISTEMA, e é o que o dono pediu: `custom` não tem padrão de
 * permissão. As telas decidem SÓ pelo que estiver marcado em `permissions`
 * daquele usuário — um técnico com funil de vendas vira personalizado com
 * exatamente as áreas marcadas.
 */
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('users')

    let idx = -1
    let idCampo = ''
    let valoresAtuais = []
    for (let i = 0; i < col.fields.length; i++) {
      if (col.fields[i].name === 'role') {
        idx = i
        idCampo = col.fields[i].id
        valoresAtuais = col.fields[i].values || []
      }
    }

    let jaTem = false
    for (let i = 0; i < valoresAtuais.length; i++) {
      if (valoresAtuais[i] === 'custom') jaTem = true
    }
    if (jaTem) return // nada a fazer

    const novo = new SelectField({
      name: 'role',
      maxSelect: 1,
      values: ['admin', 'technician', 'sales', 'custom'],
    })
    if (idCampo) novo.id = idCampo

    if (idx >= 0) {
      col.fields[idx] = novo
    } else {
      col.fields.add(novo)
    }

    app.save(col)

    // Confere o resultado e falha a migration se não pegou — melhor falhar
    // alto do que deixar o select sem `custom` e o dono achando que resolveu.
    const confere = app.findCollectionByNameOrId('users')
    let ok = false
    for (let i = 0; i < confere.fields.length; i++) {
      if (confere.fields[i].name === 'role') {
        const vals = confere.fields[i].values || []
        for (let k = 0; k < vals.length; k++) {
          if (vals[k] === 'custom') ok = true
        }
      }
    }
    if (!ok) {
      throw new Error('role sem o valor custom depois de salvar a colecao')
    }
  },
  (app) => {
    /* estrutural: deixar `custom` no select não atrapalha nada */
  },
)
