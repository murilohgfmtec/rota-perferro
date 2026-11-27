/// <reference path="../pb_data/types.d.ts" />

/**
 * PEDIDOS DO BLING: guardar a DATA PREVISTA e o NOME DA SITUAÇÃO.
 *
 * PEDIDO DO DONO (27/11/2026):
 *  1) "os pedidos de venda no bling possuem situações diferentes... pedi para
 *      listar em situação 'Em digitação', ele não encontrou";
 *  2) "no bling, os pedidos de venda tem a data de criação e data prevista,
 *      essa data prevista é a data para agendar a OS do pedido, o assistente só
 *      conseguiu achar as datas de criação".
 *
 * CAUSA DOS DOIS: o cache `bling_pedidos` só guardava `data` (criação) e
 * `situacao` — e a listagem do Bling manda a situação só como ID numérico, sem
 * o nome. Resultado: filtrar por "Em digitação" era impossível (não havia
 * texto) e agendar usava a data errada (não havia data prevista).
 *
 * POR SQL DIRETO, e não por `new Collection({fields})`: já aprendi nesta
 * semana que declarar campo no objeto da coleção passa pelo build e pode NÃO
 * criar a coluna no SQLite — foi assim que `bling_contatos` nasceu vazia e a
 * gravação falhou com "no column named bairro". Aqui uso PRAGMA + ALTER, que é
 * idempotente e confere o que existe de verdade.
 */
migrate(
  (app) => {
    const existentes = {}
    try {
      const linhas = arrayOf(new DynamicModel({ name: '' }))
      app.db().newQuery('PRAGMA table_info(bling_pedidos)').all(linhas)
      for (let i = 0; i < linhas.length; i++) {
        existentes[linhas[i].name] = true
      }
    } catch (_) {}

    if (!existentes['data_prevista']) {
      try {
        app
          .db()
          .newQuery("ALTER TABLE bling_pedidos ADD COLUMN data_prevista TEXT NOT NULL DEFAULT ''")
          .execute()
      } catch (_) {}
    }
    if (!existentes['situacao_nome']) {
      try {
        app
          .db()
          .newQuery("ALTER TABLE bling_pedidos ADD COLUMN situacao_nome TEXT NOT NULL DEFAULT ''")
          .execute()
      } catch (_) {}
    }
    // Guarda o "para onde" do pedido: no Bling é a data de saída/entrega
    // combinada. Serve de fallback quando dataPrevista vier vazia.
    if (!existentes['data_saida']) {
      try {
        app
          .db()
          .newQuery("ALTER TABLE bling_pedidos ADD COLUMN data_saida TEXT NOT NULL DEFAULT ''")
          .execute()
      } catch (_) {}
    }

    // Índice para o assistente filtrar por situação por texto.
    try {
      app
        .db()
        .newQuery(
          'CREATE INDEX IF NOT EXISTS idx_bling_pedido_situacao_nome ON bling_pedidos (situacao_nome)',
        )
        .execute()
    } catch (_) {}
  },
  (app) => {
    /* estrutural: colunas extras são inofensivas */
  },
)
