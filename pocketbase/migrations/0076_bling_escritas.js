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
 *
 * LIÇÃO DO 0070 APLICADA (e duas tentativas perdidas para aprendê-la): o
 * validador de migrations do Skip lê as buscas de coleção por NOME como
 * DEPENDÊNCIA, na ordem em que aparecem no arquivo — e lê o ARQUIVO INTEIRO,
 * incluindo comentários e inclusive nomes entre aspas aqui dentro. Consultar
 * antes de criar, mesmo dentro de try/catch, faz a validação falhar com
 * "referenced collection does not exist at this point", porque o validador não
 * entende o try/catch. Por isso aqui: CRIAR e salvar primeiro, consultar
 * depois, exatamente como no 0070. E nenhum nome de coleção citado em
 * comentário neste arquivo.
 */
migrate(
  (app) => {
    const existente = new Collection({
      name: 'bling_escritas',
      type: 'base',
      // Só o administrador enxerga o histórico de escrita no ERP.
      listRule: "@request.auth.role = 'admin'",
      viewRule: "@request.auth.role = 'admin'",
      createRule: "@request.auth.role = 'admin'",
      updateRule: "@request.auth.role = 'admin'",
      deleteRule: "@request.auth.role = 'admin'",
    })

    // Se a coleção já existir (re-execução), o save acima falharia: então
    // tentamos criar e, se não der, seguimos com a que está no banco.
    let col = null
    try {
      app.save(existente)
      col = app.findCollectionByNameOrId('bling_escritas')
    } catch (_) {
      col = app.findCollectionByNameOrId('bling_escritas')
    }

    const GUARDAR = {}
    for (let i = 0; i < col.fields.length; i++) GUARDAR[col.fields[i].name] = true

    const texto = function (nome, tamanho) {
      if (GUARDAR[nome]) return
      col.fields.add(new TextField({ name: nome, max: tamanho }))
    }

    texto('tipo', 40) // 'pedido' | 'ordem_producao'
    texto('status', 20) // 'simulado' | 'criado' | 'erro'
    texto('referencia', 120)
    texto('bling_id', 60)
    texto('bling_numero', 60)
    texto('bling_situacao', 80)
    texto('erro', 1000)
    // created é autodate e não sai legível no hook: data em texto ISO.
    texto('criado_em', 40)
    texto('usuario_id', 40)
    texto('usuario_nome', 120)

    if (!GUARDAR['payload']) {
      col.fields.add(new JSONField({ name: 'payload', maxSize: 200000 }))
    }
    if (!GUARDAR['resposta']) {
      col.fields.add(new JSONField({ name: 'resposta', maxSize: 200000 }))
    }
    if (!GUARDAR['confirmado_pelo_usuario']) {
      col.fields.add(new BoolField({ name: 'confirmado_pelo_usuario' }))
    }

    app.save(col)

    // Índices depois de salvar os campos, senão indexariam coluna inexistente.
    const col2 = app.findCollectionByNameOrId('bling_escritas')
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
      const col = app.findCollectionByNameOrId('bling_escritas')
      app.delete(col)
    } catch (_) {}
  },
)
