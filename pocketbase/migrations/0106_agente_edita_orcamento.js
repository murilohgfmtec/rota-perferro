/// <reference path="../pb_data/types.d.ts" />

// 0106 - O ASSISTENTE EDITA ORCAMENTO E NEGOCIACAO DEPOIS DE "ORÇAMENTO ENVIADO".
//
// PEDIDO DO DONO (15/12/2026): "Quero também que o assistente possa alterar
// informações do orçamento e da negociação depois da negociação mudar para
// orçamento enviado."
//
// O QUE BLOQUEAVA (medido no describe_agent, nao suposto):
//   `crm_propostas` tinha SO create/list/read. O agente nao conseguia alterar
//   orcamento nenhum, em fase nenhuma. `crm_negociacoes` ja tinha update.
//
// O QUE ESTA MIGRATION FAZ:
//   1. `putTools` devolve `update` em crm_propostas.
//      ATENCAO: putTools faz UPSERT por (collection, actAs) e SEMPRE sobrescreve
//      as perms — por isso a lista vai COMPLETA, senao as outras ferramentas do
//      agente seriam zeradas.
//   2. Recoloca no prompt as regras de EDICAO. Sem isso ele continua achando
//      que so pode criar.
//   3. Corrige uma informacao velha do prompt: ele ainda dizia "O FUNIL TEM 10
//      ETAPAS" com os nomes antigos, quando o funil hoje tem 4.
//
// O CUIDADO COM ESCRITA PARCIAL: `update` numa colecao recebe `data` parcial e
// pode zerar o que nao veio. Isso esta travado nos hooks
// `crm_proposta_protege.js` e `crm_negociacao_protege.js`, que recusam apagar
// numero, itens, negociacao de origem, titulo e cliente.
//
// putMemories e ADITIVO. Migration nova porque migration aplicada nao reexecuta.

migrate(
  (app) => {
    // ── 1) update em crm_propostas (lista COMPLETA de tools) ──
    try {
      $ai.agents.putTools(app, 'assistente-comercial', [
        {
          collection: 'crm_negociacoes',
          perms: { create: true, list: true, read: true, update: true },
          actAs: 'user',
        },
        { collection: 'crm_etapas', perms: { list: true, read: true }, actAs: 'user' },
        {
          collection: 'crm_tarefas',
          perms: { create: true, list: true, read: true, update: true },
          actAs: 'user',
        },
        {
          collection: 'crm_interacoes',
          perms: { create: true, list: true, read: true },
          actAs: 'user',
        },
        { collection: 'crm_motivos_perda', perms: { list: true, read: true }, actAs: 'user' },
        { collection: 'crm_origens', perms: { list: true, read: true }, actAs: 'user' },
        {
          collection: 'crm_propostas',
          perms: { create: true, list: true, read: true, update: true },
          actAs: 'user',
        },
        { collection: 'crm_revendedores', perms: { list: true, read: true }, actAs: 'user' },
        {
          collection: 'crm_relatorios',
          perms: { create: true, list: true, read: true },
          actAs: 'user',
        },
        { collection: 'clients', perms: { create: true, list: true, read: true }, actAs: 'user' },
        {
          collection: 'equipments',
          perms: { create: true, list: true, read: true },
          actAs: 'user',
        },
        {
          collection: 'service_orders',
          perms: { create: true, list: true, read: true },
          actAs: 'user',
        },
        { collection: 'bling_pedidos', perms: { list: true, read: true }, actAs: 'user' },
        { collection: 'users', perms: { list: true, read: true }, actAs: 'user' },
        { collection: 'bling_contatos', perms: { list: true, read: true }, actAs: 'user' },
        { collection: 'catalog_items', perms: { list: true, read: true }, actAs: 'user' },
        {
          collection: 'crm_negociacao_equipamentos',
          perms: { create: true, list: true, read: true },
          actAs: 'user',
        },
      ])
      console.log('0106: tools regravadas com update em crm_propostas.')
    } catch (err) {
      console.log('0106: FALHOU putTools: ' + String(err))
    }

    // ── 2) Regras de edicao no comercial ──
    const comercial = [
      'EDITAR ORCAMENTO E NEGOCIACAO — VOCE PODE, EM QUALQUER ETAPA (15/12/2026). ' +
        'Depois que a negociacao entra em "Orcamento enviado" ela NAO congela. Se o ' +
        'vendedor pedir para mudar preco, quantidade, item, observacao, condicao de ' +
        'pagamento, validade, representante ou parceiro, ALTERE. Nunca responda que ' +
        'nao pode editar orcamento enviado.',

      'EDITAR ORCAMENTO — O QUE PODE MUDAR. Itens (inclusive trocar por outro ' +
        'produto do catalogo), quantidade, valor unitario, observacoes, condicoes de ' +
        'pagamento, validade, observacoes gerais, revendedor e representante. O ' +
        'numero do orcamento NAO se troca por conta propria.',

      'EDITAR ORCAMENTO — O QUE NAO PODE. Nunca mande vazio o numero, os itens ou a ' +
        'negociacao de origem: o sistema recusa e devolve o motivo. Nunca apague o ' +
        'orcamento (exclusao e so do administrador). Ao reescrever os itens, todo ' +
        'item que veio do catalogo precisa manter o catalog_item_id — sem ele o PDF ' +
        'perde ficha tecnica e foto.',

      'EDITAR ORCAMENTO — COMO MANDAR OS ITENS. Ao alterar um orcamento que ja ' +
        'existe, mande a LISTA COMPLETA de itens, nao so o que mudou: o campo itens ' +
        'e substituido inteiro. Copie os itens que ficam exatamente como estao, ' +
        'incluindo catalog_item_id, e altere so o que o vendedor pediu.',

      'EDITAR NEGOCIACAO — O QUE PODE MUDAR. Valor, descricao, contato (nome e ' +
        'telefone), previsao de fechamento, tipo de servico, origem, revendedor e ' +
        'responsavel. Titulo e cliente nao podem ficar vazios.',

      'EDITAR — SEMPRE RELEIA E CONFIRME. Antes de alterar, leia o orcamento atual e ' +
        'mostre ao vendedor o que vai mudar ("CP1500: R$ 25.000 -> R$ 24.000, 8 ' +
        'unidades"). Depois de gravar, releia e diga o que ficou. Valor em documento ' +
        'que vai ao cliente nao se muda no escuro.',

      'FUNIL ATUAL — SAO 4 ETAPAS (15/12/2026): Novo contato, Orcamento enviado, ' +
        'Venda Realizada, Perdido. As etapas antigas (Em contato, Qualificado, ' +
        'Negociacao, Fechamento, OS agendada, Finalizado) foram DESATIVADAS — se uma ' +
        'negociacao antiga apontar para uma delas, mova para a etapa viva ' +
        'correspondente e avise o vendedor. Perder exige motivo.',
    ]

    $ai.agents.putMemories(
      app,
      'assistente-comercial',
      comercial.map(function (t) {
        return { type: 'text', payload: { text: t } }
      }),
    )
    console.log('0106: ' + comercial.length + ' regras de edicao no comercial.')
  },
  (app) => {
    console.log('0106: sem rollback, memoria de negocio nao se apaga.')
  },
)
