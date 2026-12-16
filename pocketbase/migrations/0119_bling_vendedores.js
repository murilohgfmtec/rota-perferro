/// <reference path="../pb_data/types.d.ts" />

// 0119 - VENDEDOR DO ROTA VIRA VENDEDOR NO PEDIDO DO BLING (dono, 16/12/2026).
//
// PEDIDO: "O pedido aberto no bling ficou correto, exceto que ele não colocou o
// vendedor, coloquei agora o regis manualmente nos pedidos."
//
// O QUE ACONTECEU: o hook montava o pedido com data, contato, itens, observações
// e forma de pagamento — e nada de `vendedor`. No Bling isso é um campo próprio,
// com id numérico de um cadastro de vendedores SEPARADO do cadastro de contatos.
// Sem ele o pedido fica sem comissão atribuída, e alguém precisa abrir cada
// pedido e escolher a pessoa na mão (foi o que o dono fez).
//
// POR QUE UMA COLEÇÃO DE ESPELHO, e não buscar no Bling na hora de criar:
//  - o hook da venda já faz 2 chamadas ao Bling (contato + pedido); somar uma
//    terceira aumenta a chance de estourar o tempo do gateway (já levei 504
//    nesse fluxo) e de bater no limite de 3 req/s;
//  - o id do vendedor no Bling NÃO muda; guardar o espelho resolve qualquer
//    venda sem falar com o Bling.
// Mesmo padrão do espelho de contatos e de produtos que já existe aqui.
//
// POR QUE `usuario_rota_id`: o vínculo entre "REGIS HATTANDA" do Bling e o
// usuário do Rota é dado de negócio, não de código. A sincronização casa por
// nome, mas o vínculo pode ser corrigido à mão se o nome divergir — e o hook do
// pedido só precisa ler o par.
//
// Não guardo token nem segredo aqui: só id, nome, e-mail e a situação.

migrate(
  (app) => {
    // Se a coleção já existir, não recrio: recriar apagaria os vínculos feitos.
    const existe = (() => {
      try {
        app.findCollectionByNameOrId('bling_vendedores')
        return true
      } catch (_) {
        return false
      }
    })()

    if (!existe) {
      const col = new Collection({
        name: 'bling_vendedores',
        type: 'base',
        fields: [
          // Id do vendedor NO BLING. Texto porque não faço conta com ele, e
          // texto não perde zero à esquerda nem estoura em número grande.
          new TextField({ name: 'bling_id', required: true }),
          new TextField({ name: 'nome', max: 0 }),
          new TextField({ name: 'email', max: 0 }),
          new TextField({ name: 'situacao', max: 0 }),
          // Vínculo com o usuário do Rota. Vazio = ainda não casado.
          new RelationField({
            name: 'usuario_rota_id',
            collectionId: '_pb_users_auth_',
            maxSelect: 1,
            cascadeDelete: false,
            required: false,
          }),
          new TextField({ name: 'sincronizado_em', max: 0 }),
        ],
        // Vendedor é dado comercial: só admin vê. É o mesmo critério das outras
        // coleções do Bling.
        listRule: "@request.auth.id != '' && @request.auth.role = 'admin'",
        viewRule: "@request.auth.id != '' && @request.auth.role = 'admin'",
        createRule: "@request.auth.id != '' && @request.auth.role = 'admin'",
        updateRule: "@request.auth.id != '' && @request.auth.role = 'admin'",
        deleteRule: "@request.auth.id != '' && @request.auth.role = 'admin'",
        indexes: [
          // Um registro por vendedor do Bling: a sincronização atualiza em vez
          // de duplicar.
          'CREATE UNIQUE INDEX idx_bling_vendedor_id ON bling_vendedores (bling_id)',
          'CREATE INDEX idx_bling_vendedor_usuario ON bling_vendedores (usuario_rota_id)',
        ],
      })
      app.save(col)
      console.log('0119: colecao de vendedores do Bling criada.')
    } else {
      console.log('0119: colecao de vendedores do Bling ja existia.')
    }
  },
  (app) => {
    // Rollback: a coleção fica. Apagar perderia o vínculo entre vendedor do Rota
    // e vendedor do Bling, que é trabalho manual de conferência.
    console.log('0119: sem rollback — colecao de vinculo nao atrapalha.')
  },
)
