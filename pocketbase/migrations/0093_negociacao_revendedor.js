/// <reference path="../pb_data/types.d.ts" />

/**
 * REVENDEDOR NA NEGOCIAÇÃO (07/12/2026).
 *
 * PEDIDO DO DONO: "coloque a opção de adicionar um dos revendedores nas
 * negociações dentro do funil".
 *
 * O QUE JÁ EXISTIA: `crm_propostas.revendedor_id` — o revendedor só podia ser
 * escolhido na hora de montar o ORÇAMENTO, depois que a negociação já estava
 * no funil. O parceiro é definido no primeiro contato ("quem está me pedindo
 * isso?"), não no fim; e sem o campo na negociação o funil não mostrava para
 * quem o negócio ia, então dois vendedores podiam puxar o mesmo parceiro sem
 * ninguém ver.
 *
 * O QUE ESTA MIGRATION FAZ
 * Cria `revendedor_id` (relação com `crm_revendedores`, opcional) em
 * `crm_negociacoes`. Opcional de propósito: a maior parte das negociações é
 * venda direta, sem parceiro.
 *
 * POR QUE RELAÇÃO E NÃO TEXTO: o nome do revendedor já é editável no cadastro;
 * guardar texto solto faria o funil mostrar um nome velho depois de corrigirem
 * o cadastro. A relação aponta sempre para o registro atual.
 *
 * CASCADE: `false`. Apagar um revendedor NÃO pode apagar a negociação — o
 * histórico comercial não pertence ao cadastro do parceiro.
 */
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('crm_negociacoes')

    // Coleção de destino precisa existir (dependência declarada para o
    // validador do Skip resolver a ordem).
    const revendedores = app.findCollectionByNameOrId('crm_revendedores')

    let campo = null
    try {
      campo = col.fields.getByName('revendedor_id')
    } catch (_) {
      campo = null
    }

    if (!campo) {
      col.fields.add(
        new RelationField({
          name: 'revendedor_id',
          collectionId: revendedores.id,
          maxSelect: 1,
          required: false,
          cascadeDelete: false,
        }),
      )
      app.save(col)
    }
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('crm_negociacoes')
      const campo = col.fields.getByName('revendedor_id')
      if (campo) {
        col.fields.remove(campo.id)
        app.save(col)
      }
    } catch (_) {}
  },
)
