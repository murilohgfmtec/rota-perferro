/// <reference path="../pb_data/types.d.ts" />

/**
 * CACHE DAS ORDENS DE PRODUÇÃO DO BLING (07/12/2026).
 *
 * PEDIDO DO DONO: "Eu gostaria sim de um novo painel de OP no Rota baseado no
 * Bling, porém, mais simplificado, com as OPs abertas, em execução com o nome
 * do colaborador responsável, e as finalizadas. Quero que fique no calendário
 * junto com as OS e as atividades comerciais. Essa visualização e esse painel
 * só será visualizado por usuários administradores."
 *
 * POR QUE UMA COLEÇÃO DE CACHE, E NÃO CONSULTAR O BLING NA TELA
 * O calendário desenha um mês inteiro de uma vez. Chamar o Bling a cada troca
 * de mês, por cada usuário, gastaria a cota da conta (3 req/s, 120 mil/dia) à
 * toa e deixaria o calendário lento — o Bling fica fora da nossa rede. Com o
 * espelho aqui, o calendário lê do pocketbase (rápido) e a sincronização roda
 * numa rota própria, sob demanda, com trava de tempo.
 *
 * POR QUE UMA LINHA POR OP, E NÃO UM JSON GIGANTE
 * Uma linha por ordem permite filtrar por período, ordenar e contar sem
 * desempacotar nada. Também deixa o dado legível para quem abrir a coleção no
 * painel do PocketBase.
 *
 * REGRAS: só administrador lê e escreve. A tela também esconde de quem não é
 * admin, mas a trava de verdade é aqui — a tela é sugestão, a regra é a regra.
 */
migrate(
  (app) => {
    let col = null
    try {
      col = app.findCollectionByNameOrId('bling_ops')
    } catch (_) {
      col = null
    }

    if (!col) {
      col = new Collection({
        name: 'bling_ops',
        type: 'base',
        listRule: "@request.auth.role = 'admin'",
        viewRule: "@request.auth.role = 'admin'",
        createRule: "@request.auth.role = 'admin'",
        updateRule: "@request.auth.role = 'admin'",
        deleteRule: "@request.auth.role = 'admin'",
      })
      app.save(col)
      // Reler: o save pode não devolver os campos padrão (id, created) na hora.
      col = app.findCollectionByNameOrId('bling_ops')
    }

    // LIÇÃO APLICADA: campo declarado no objeto da coleção pode passar o build
    // e NÃO criar a coluna no SQLite. Cada campo é adicionado com fields.add()
    // e a coleção é salva depois; o teste de aceitação é uma gravação com
    // leitura, não um "listar coleção".
    const existentes = {}
    for (let i = 0; i < col.fields.length; i++) {
      existentes[col.fields[i].name] = true
    }

    const texto = function (nome) {
      if (existentes[nome]) return
      col.fields.add(new TextField({ name: nome, required: false }))
    }

    texto('bling_id') // id da OP no Bling — chave do upsert
    texto('situacao') // nome da situação já traduzido (Não iniciado, Em produção...)
    texto('situacao_id')
    texto('responsavel') // o colaborador responsável, como está no Bling
    texto('cliente') // extraído das observações ("CLIENTE: ...")
    texto('prev_inicio') // data prevista de início (YYYY-MM-DD)
    texto('prev_fim') // data prevista de fim
    texto('ini_real') // data real de início (vazia enquanto não começou)
    texto('fim_real') // data real de fim (vazia enquanto não terminou)
    texto('observacoes')
    texto('sincronizado_em') // ISO da última sincronização — serve de validade do cache

    if (!existentes['numero']) {
      col.fields.add(new NumberField({ name: 'numero', required: false }))
    }
    if (!existentes['qtd_itens']) {
      col.fields.add(new NumberField({ name: 'qtd_itens', required: false }))
    }

    app.save(col)

    // ÍNDICE ÚNICO no id do Bling: sem ele, sincronizar duas vezes cria OP
    // duplicada e o calendário mostra a mesma ordem em dois chips.
    // Consolidar antes de criar — a coleção nasce vazia, então não há duplicado.
    try {
      col = app.findCollectionByNameOrId('bling_ops')
      const temIndice = col.indexes || []
      let jaExiste = false
      for (let i = 0; i < temIndice.length; i++) {
        if (String(temIndice[i]).indexOf('bling_id') >= 0) jaExiste = true
      }
      if (!jaExiste) {
        col.indexes = temIndice.concat([
          'CREATE UNIQUE INDEX idx_bling_ops_id ON bling_ops (bling_id)',
        ])
        app.save(col)
      }
    } catch (_) {
      // Índice é conveniência, não requisito: a rota de sincronização também
      // procura antes de criar.
    }
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('bling_ops')
      app.delete(col)
    } catch (_) {}
  },
)
