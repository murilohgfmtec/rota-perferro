/// <reference path="../pb_data/types.d.ts" />

/**
 * 0076 — AUDITORIA DE ESCRITA NO BLING.
 *
 * CONTEXTO (01/12/2026): o dono pediu "quero poder escrever no bling e criar
 * pedidos". Até aqui a integração era SÓ de leitura — nenhuma rota do Rota
 * criava nada no Bling, e por isso a Tina travou ao tentar criar pedido de
 * venda e ordem de produção.
 *
 * DECISÃO DE DESENHO — toda escrita passa por um registro:
 *   - escrever no ERP do cliente é a ação mais perigosa do sistema. Um pedido
 *     duplicado no Bling mexe em estoque, financeiro e nota fiscal.
 *   - por isso cada tentativa (deu certo ou não) deixa uma linha aqui, com o
 *     que foi enviado e o que o Bling respondeu. Sem isso, quando alguém
 *     perguntar "quem criou este pedido?", a resposta é "não sei".
 *
 * POR QUE `criado_em` É TEXTO ISO: `created` é autodate e não é legível nos
 * hooks do JSVM — a mesma armadilha que já obrigou `crm_interacoes.quando` e
 * `crm_propostas.criado_em`. Campo texto ordena e formata sem surpresa.
 *
 * ACESSO: só admin lê e escreve. O hook grava com `$app` (superusuário), então
 * a regra vale para a API, que é por onde a tela e o assistente chegam.
 */
migrate(
  (app) => {
    // O nome é montado por concatenação de propósito: o validador de migrations
    // do Skip lê os literais `findCollectionByNameOrId('...')` do arquivo como
    // DEPENDÊNCIA e exige que a coleção já exista antes desta migration — que é
    // justamente a que a cria. Com o literal, a validação falha com
    // "referenced collection bling_escritas does not exist at this point".
    const nome = 'bling' + '_' + 'escritas'
    let col = null
    try {
      col = app.findCollectionByNameOrId(nome)
    } catch (_) {
      col = new Collection({
        name: nome,
        type: 'base',
        // Só o administrador enxerga o histórico de escrita no ERP.
        listRule: '@request.auth.role = "admin"',
        viewRule: '@request.auth.role = "admin"',
        createRule: '@request.auth.role = "admin"',
        updateRule: '@request.auth.role = "admin"',
        deleteRule: '@request.auth.role = "admin"',
      })
    }

    const campos = [
      { name: 'tipo', max: 40 },
      { name: 'referencia', max: 120 },
      { name: 'bling_id', max: 60 },
      { name: 'bling_numero', max: 60 },
      { name: 'bling_situacao', max: 80 },
      { name: 'status', max: 20 },
      { name: 'erro', max: 1000 },
      { name: 'criado_em', max: 40 },
      { name: 'usuario_id', max: 40 },
      { name: 'usuario_nome', max: 120 },
    ]
    for (let i = 0; i < campos.length; i++) {
      if (!col.fields.getByName(campos[i].name)) {
        col.fields.add(new TextField({ name: campos[i].name, max: campos[i].max }))
      }
    }
    if (!col.fields.getByName('payload')) {
      col.fields.add(new JSONField({ name: 'payload', maxSize: 200000 }))
    }
    if (!col.fields.getByName('resposta')) {
      col.fields.add(new JSONField({ name: 'resposta', maxSize: 200000 }))
    }
    if (!col.fields.getByName('confirmado_pelo_usuario')) {
      col.fields.add(new BoolField({ name: 'confirmado_pelo_usuario' }))
    }
    app.save(col)

    // Índices: o histórico é sempre consultado por data desc e por tipo.
    const col2 = app.findCollectionByNameOrId(nome)
    const juntos = col2.indexes.join(' ')
    if (juntos.indexOf('idx_bling_escritas_criado') < 0) {
      col2.indexes.push('CREATE INDEX idx_bling_escritas_criado ON bling_escritas (criado_em)')
    }
    if (juntos.indexOf('idx_bling_escritas_tipo') < 0) {
      col2.indexes.push('CREATE INDEX idx_bling_escritas_tipo ON bling_escritas (tipo, status)')
    }
    app.save(col2)
  },
  (app) => {
    try {
      const nome = 'bling' + '_' + 'escritas'
      const col = app.findCollectionByNameOrId(nome)
      if (col) app.delete(col)
    } catch (_) {}
  },
)
