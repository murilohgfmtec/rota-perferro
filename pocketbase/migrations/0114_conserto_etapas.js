/// <reference path="../pb_data/types.d.ts" />

/**
 * AS CINCO ETAPAS DO CONSERTO — como o dono pediu, palavra por palavra.
 *
 * "Simpifique as etapas para:
 *   Em avaliação (vendedor e administradores veem)
 *   Avaliação finalizada (vendedor e administradores veem)
 *   Pronto para retirada (vendedor e administradores veem quando tem concerto)
 *   Concerto finalizado (apenas o administrador vê...)
 *   Sem concerto (o administrador apenas que vê)"
 *
 * POR QUE GUARDAR A ETAPA NUMA TABELA E NÃO SÓ NO CÓDIGO
 * Foi a lição do funil comercial: etapa em código vira `if` espalhado em três
 * telas e ninguém mais sabe a ordem. Numa tabela, a tela lê a lista pronta e
 * mexer na ordem não exige deploy.
 *
 * `visivel_para` é o campo novo que NÃO existe em `crm_etapas`: guarda quem
 * pode ver aquela coluna. É o que permite o vendedor não ter as duas últimas
 * etapas no funil dele, como o dono pediu.
 *
 * Nada de FK para `crm_etapas`: o conserto tem o seu próprio ciclo. Reaproveitar
 * a tabela comercial obrigaria a filtrar por origem em toda leitura e a etapa
 * "Perdido" do comercial apareceria no meio do conserto.
 */
migrate(
  (app) => {
    const col = new Collection({
      name: 'conserto_etapas',
      type: 'base',
      listRule: "@request.auth.id != ''",
      viewRule: "@request.auth.id != ''",
      createRule: "@request.auth.role = 'admin'",
      updateRule: "@request.auth.role = 'admin'",
      deleteRule: "@request.auth.role = 'admin'",
      fields: [
        { name: 'chave', type: 'text', required: true, max: 40 },
        { name: 'nome', type: 'text', required: true, max: 60 },
        { name: 'ordem', type: 'number', required: true },
        { name: 'cor', type: 'text', required: false, max: 20 },
        { name: 'descricao', type: 'text', required: false, max: 300 },
        /**
         * QUEM VÊ A COLUNA.
         *  - `todos`  → vendedor e admin
         *  - `admin`  → só administrador
         */
        {
          name: 'visivel_para',
          type: 'select',
          required: true,
          maxSelect: 1,
          values: ['todos', 'admin'],
        },
        // Ajuda a tela a montar o rótulo do botão que leva àquela etapa.
        { name: 'rotulo_acao', type: 'text', required: false, max: 40 },
      ],
      indexes: ['CREATE UNIQUE INDEX idx_conserto_etapa_chave ON conserto_etapas (chave)'],
    })
    app.save(col)

    const etapas = [
      {
        chave: 'em_avaliacao',
        nome: 'Em avaliação',
        ordem: 1,
        cor: 'sky',
        descricao: 'O técnico está avaliando o aparelho.',
        visivel_para: 'todos',
        rotulo_acao: '',
      },
      {
        chave: 'avaliacao_finalizada',
        nome: 'Avaliação finalizada',
        ordem: 2,
        cor: 'amber',
        descricao: 'Orçamento pronto. O vendedor envia ao cliente e marca a resposta.',
        visivel_para: 'todos',
        rotulo_acao: 'Finalizar avaliação',
      },
      {
        chave: 'pronto_retirada',
        nome: 'Pronto para retirada',
        ordem: 3,
        cor: 'emerald',
        descricao: 'Consertado e montado. O cliente pode buscar.',
        visivel_para: 'todos',
        rotulo_acao: 'Aprovado — consertar',
      },
      {
        chave: 'concerto_finalizado',
        nome: 'Concerto finalizado',
        ordem: 4,
        cor: 'slate',
        descricao: 'Conserto feito e aparelho entregue ao cliente.',
        visivel_para: 'admin',
        rotulo_acao: 'Entregue ao cliente',
      },
      {
        chave: 'sem_concerto',
        nome: 'Sem concerto',
        ordem: 5,
        cor: 'rose',
        descricao: 'Não tem reparo. O aparelho volta ou é descartado.',
        visivel_para: 'admin',
        rotulo_acao: 'Sem conserto',
      },
    ]

    for (let i = 0; i < etapas.length; i++) {
      const d = etapas[i]
      let existe = null
      try {
        existe = app.findFirstRecordByFilter('conserto_etapas', 'chave = {:c}', { c: d.chave })
      } catch (_) {
        existe = null
      }
      const rec = existe || new Record(col)
      rec.set('chave', d.chave)
      rec.set('nome', d.nome)
      rec.set('ordem', d.ordem)
      rec.set('cor', d.cor)
      rec.set('descricao', d.descricao)
      rec.set('visivel_para', d.visivel_para)
      rec.set('rotulo_acao', d.rotulo_acao)
      app.save(rec)
    }
  },
  (app) => {
    try {
      app.delete(app.findCollectionByNameOrId('conserto_etapas'))
    } catch (_) {}
  },
)
