/// <reference path="../pb_data/types.d.ts" />

/**
 * CONTATOS DO BLING — cache local dos clientes/fornecedores.
 *
 * PEDIDO DO DONO (27/11/2026): "quero que o assistente acesse os clientes
 * cadastrados no Bling".
 *
 * POR QUE UMA COLEÇÃO PRÓPRIA, e não a `clients` do sistema:
 * a `clients` é o cadastro OPERACIONAL do Rota (tem equipamento vinculado, é o
 * que aparece na OS, é o que o técnico usa). O Bling tem milhares de contatos,
 * incluindo fornecedor e contato sem movimento. Se eu jogasse tudo em `clients`,
 * a lista de clientes da operação viraria um depósito — e o técnico teria
 * dificuldade de achar o cliente dele no meio de duzentos cadastros que nunca
 * pediram serviço.
 *
 * Então: `bling_contatos` é CONSULTA (o assistente lê e mostra), e o cliente
 * real só nasce em `clients` quando alguém decide atender. É a mesma lógica do
 * pedido, que já vivia em `bling_pedidos` e não em `service_orders`.
 *
 * REGRAS DE ACESSO: só administrador, igual a `bling_pedidos`. Contato do Bling
 * tem CPF/CNPJ, e-mail e telefone — dado pessoal (LGPD). Não é para vendedor
 * ler direto pela API; quem lê é o assistente, agindo como o usuário logado.
 */
migrate(
  (app) => {
    const col = new Collection({
      name: 'bling_contatos',
      type: 'base',
      // Só admin, de propósito. Ver a nota de LGPD acima.
      listRule: "@request.auth.id != '' && @request.auth.role = 'admin'",
      viewRule: "@request.auth.id != '' && @request.auth.role = 'admin'",
      createRule: "@request.auth.id != '' && @request.auth.role = 'admin'",
      updateRule: "@request.auth.id != '' && @request.auth.role = 'admin'",
      deleteRule: "@request.auth.id != '' && @request.auth.role = 'admin'",
      fields: [
        new TextField({ name: 'bling_id', required: true }),
        new NumberField({ name: 'id_bling' }),
        new TextField({ name: 'nome' }),
        new TextField({ name: 'numero_documento' }),
        new TextField({ name: 'tipo_pessoa' }),
        new TextField({ name: 'email' }),
        new TextField({ name: 'telefone' }),
        new TextField({ name: 'celular' }),
        new TextField({ name: 'endereco' }),
        new TextField({ name: 'numero' }),
        new TextField({ name: 'complemento' }),
        new TextField({ name: 'bairro' }),
        new TextField({ name: 'cidade' }),
        new TextField({ name: 'uf' }),
        new TextField({ name: 'cep' }),
        new TextField({ name: 'situacao' }),
        // Cliente do Bling é "cliente", "fornecedor", "ambos" ou vazio. Importa
        // para o assistente não oferecer fornecedor como quem compra serviço.
        new TextField({ name: 'tipos' }),
        new BoolField({ name: 'cliente' }),
        new BoolField({ name: 'fornecedor' }),
        // Marca se este contato já existe no cadastro operacional. Serve para o
        // assistente responder "esse cliente já está no Rota" sem varrer duas
        // coleções e para evitar cadastro duplicado.
        new TextField({ name: 'cliente_rota_id' }),
        new TextField({ name: 'sincronizado_em' }),
        new AutodateField({ name: 'created', onCreate: true, onUpdate: false }),
        new AutodateField({ name: 'updated', onCreate: true, onUpdate: true }),
      ],
      indexes: [
        'CREATE UNIQUE INDEX idx_bling_contato_id ON bling_contatos (bling_id)',
        'CREATE INDEX idx_bling_contato_nome ON bling_contatos (nome)',
        // Busca por CPF/CNPJ é o que o assistente mais vai fazer para casar com
        // o cliente do Rota.
        'CREATE INDEX idx_bling_contato_doc ON bling_contatos (numero_documento)',
      ],
    })
    app.save(col)
  },
  (app) => {
    try {
      app.delete(app.findCollectionByNameOrId('bling_contatos'))
    } catch (_) {}
  },
)
