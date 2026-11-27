/// <reference path="../pb_data/types.d.ts" />

/**
 * FORÇA A RECRIAÇÃO DA TABELA `bling_contatos` NO SQLITE.
 *
 * O QUE ACONTECEU (27/11/2026)
 * A 0057 adicionou os campos ao SCHEMA da coleção (a API lista `bairro`,
 * `cidade`, `nome`...), mas a TABELA no SQLite continuou sem essas colunas. O
 * resultado foi o pior tipo de erro: a API parecia certa, e a gravação falhava
 * com `SQL logic error: table bling_contatos has no column named bairro`.
 *
 * Por que aconteceu: o `app.save(col)` com campos novos normalmente recria a
 * tabela; aqui a coleção nasceu vazia de campos (0056), recebeu registros, e o
 * ALTER não se completou.
 *
 * A SOLUÇÃO: ler as colunas que EXISTEM de fato (`PRAGMA table_info`) e criar
 * por SQL as que faltam. É idempotente: rodar de novo não faz nada.
 *
 * ARMADILHA REGISTRADA: em migration, o schema da coleção e a tabela do SQLite
 * podem divergir sem erro. Conferir SEMPRE com uma gravação real, não só
 * listando a coleção — foi listar a coleção que me enganou.
 */
migrate(
  (app) => {
    // 1) apaga registros antigos: são derivados e podem estar vazios/quebrados
    try {
      const velhos = app.findRecordsByFilter('bling_contatos', 'id != ""', '', 3000, 0)
      for (let i = 0; i < velhos.length; i++) {
        try {
          app.delete(velhos[i])
        } catch (_) {}
      }
    } catch (_) {}

    // 2) descobre as colunas reais da tabela
    const existentes = {}
    try {
      const linhas = arrayOf(new DynamicModel({ name: '' }))
      app.db().newQuery('PRAGMA table_info(bling_contatos)').all(linhas)
      for (let i = 0; i < linhas.length; i++) {
        existentes[linhas[i].name] = true
      }
    } catch (_) {}

    // 3) cria por SQL as que faltam. TEXT com default '' evita nulo em campo
    // obrigatório; os numéricos e booleanos ficam com o padrão do SQLite.
    const colunasTexto = [
      'nome',
      'numero_documento',
      'tipo_pessoa',
      'email',
      'telefone',
      'celular',
      'endereco',
      'numero',
      'complemento',
      'bairro',
      'cidade',
      'uf',
      'cep',
      'situacao',
      'tipos',
      'cliente_rota_id',
      'sincronizado_em',
    ]
    for (let i = 0; i < colunasTexto.length; i++) {
      const nome = colunasTexto[i]
      if (existentes[nome]) continue
      try {
        app
          .db()
          .newQuery('ALTER TABLE bling_contatos ADD COLUMN ' + nome + " TEXT NOT NULL DEFAULT ''")
          .execute()
      } catch (_) {}
    }

    const colunasNumero = ['id_bling']
    for (let i = 0; i < colunasNumero.length; i++) {
      const nome = colunasNumero[i]
      if (existentes[nome]) continue
      try {
        app
          .db()
          .newQuery('ALTER TABLE bling_contatos ADD COLUMN ' + nome + ' NUMERIC')
          .execute()
      } catch (_) {}
    }

    const colunasBool = ['cliente', 'fornecedor']
    for (let i = 0; i < colunasBool.length; i++) {
      const nome = colunasBool[i]
      if (existentes[nome]) continue
      try {
        app
          .db()
          .newQuery('ALTER TABLE bling_contatos ADD COLUMN ' + nome + ' BOOLEAN DEFAULT FALSE')
          .execute()
      } catch (_) {}
    }

    // `bling_id` é obrigatório e único: entra com default vazio, e como a
    // tabela foi limpa no passo 1, o índice único pode ser criado sem conflito.
    if (!existentes['bling_id']) {
      try {
        app
          .db()
          .newQuery("ALTER TABLE bling_contatos ADD COLUMN bling_id TEXT NOT NULL DEFAULT ''")
          .execute()
      } catch (_) {}
    }
  },
  (app) => {
    /* estrutural: reverter não é necessário, a coleção é cache */
  },
)
