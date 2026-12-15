/// <reference path="../pb_data/types.d.ts" />

// 0107 - CONTATO DA PESSOA NO ORÇAMENTO (item 4 do pedido do dono, 15/12/2026).
//
// PEDIDO: "Na criação de orçamento, coloque um campo para inserir o contato
// daquele orçamento, com nome e número de telefone/celular. Essa informação
// deve aparecer no orçamento, se não for preenchido, não deve mostrar nada
// disso no orçamento."
//
// POR QUE NA PROPOSTA E NÃO NA NEGOCIAÇÃO: a negociação JÁ tem
// `contato_nome`/`contato_telefone`, mas eles são o contato do NEGÓCIO. O dono
// pediu o contato DAQUELE ORÇAMENTO — a pessoa com quem a proposta foi
// combinada. Se o orçamento for reemitido para outro responsável do cliente, o
// documento muda de contato sem mexer no cadastro do negócio.
//
// POR QUE NÃO NO CLIENTE: o cadastro é da empresa. O contato muda a cada
// negócio e gravar lá apagaria a referência dos outros.
//
// Os dois campos são TEXTO livre e OPCIONAIS. Não há máscara nem validação:
// o vendedor cola o número do jeito que está no WhatsApp dele. O PDF só monta
// o bloco quando ao menos um dos dois vem preenchido.
//
// ADITIVO E SEGURO: criar campo novo não toca em registro existente, e
// orçamento antigo fica com os dois vazios — que é o comportamento pedido
// ("se não for preenchido, não deve mostrar nada").

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('crm_propostas')

    // `col.fields.add(...)` e `app.save(col)` — não basta ALTER TABLE: campo
    // que existe no SQLite e não no schema é IGNORADO em silêncio no `set()`.
    const jaTem = function (nome) {
      try {
        return !!col.fields.getByName(nome)
      } catch (_) {
        return false
      }
    }

    if (!jaTem('contato_nome')) {
      col.fields.add(new TextField({ name: 'contato_nome', max: 120 }))
    }
    if (!jaTem('contato_telefone')) {
      col.fields.add(new TextField({ name: 'contato_telefone', max: 40 }))
    }

    app.save(col)
    console.log('0107: crm_propostas ganhou contato_nome e contato_telefone.')
  },
  (app) => {
    // Rollback: o campo fica. Apagar coluna com dado do cliente perde o que o
    // vendedor digitou, e um campo vazio é inofensivo.
    console.log('0107: sem rollback — campo opcional não atrapalha.')
  },
)
