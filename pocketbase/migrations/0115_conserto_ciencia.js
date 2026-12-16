/// <reference path="../pb_data/types.d.ts" />

/**
 * CIÊNCIA DOS AVISOS DE CONSERTO (15/12/2026).
 *
 * PEDIDO DO DONO:
 * "teria como colocar algumas indicações... Para os administradores quando
 * alguém criar uma nova OS de concerto; para os vendedores quando tiverem
 * novos orçamentos de concertos. Um contador ou alguma coisa mostrando no botão
 * que troca a tela para o funil de concertos."
 *
 * O PROBLEMA QUE ESTA TABELA RESOLVE
 * Um contador que nunca zera vira ruído: em uma semana ninguém olha mais. Para
 * o número significar "tem coisa NOVA esperando você", o sistema precisa
 * lembrar o que cada pessoa já viu — e isso é por PESSOA, não por registro.
 *
 * POR QUE UMA TABELA E NÃO UM CAMPO NO CONSERTO
 * Se o "visto" fosse um campo do conserto, o primeiro vendedor a abrir apagaria
 * o aviso do segundo. Com uma linha por (usuário, conserto, etapa), cada um tem
 * o seu. Custa quase nada: uma linha pequena por pessoa que abriu.
 *
 * POR QUE GUARDAR A ETAPA
 * O aviso é por etapa, não por registro: um conserto pode gerar dois avisos na
 * vida — um quando é criado (para o admin) e outro quando a avaliação termina
 * (para o vendedor). Sem a etapa, marcar ciência de um apagaria o outro.
 */
migrate(
  (app) => {
    const col = new Collection({
      name: 'conserto_ciencia',
      type: 'base',
      // Cada pessoa lê e escreve só o seu.
      listRule: "@request.auth.id != '' && usuario_id = @request.auth.id",
      viewRule: "@request.auth.id != '' && usuario_id = @request.auth.id",
      createRule: "@request.auth.id != '' && @request.body.usuario_id = @request.auth.id",
      updateRule: "@request.auth.id != '' && usuario_id = @request.auth.id",
      deleteRule: "@request.auth.role = 'admin'",
      fields: [
        {
          name: 'usuario_id',
          type: 'relation',
          required: true,
          maxSelect: 1,
          collectionId: '_pb_users_auth_',
        },
        {
          name: 'conserto_id',
          type: 'relation',
          required: true,
          maxSelect: 1,
          collectionId: 'pbc_1347269343',
        },
        { name: 'etapa', type: 'text', required: true, max: 40 },
        { name: 'visto_em', type: 'text', required: false, max: 30 },
      ],
      indexes: [
        'CREATE UNIQUE INDEX idx_ciencia_unica ON conserto_ciencia (usuario_id, conserto_id, etapa)',
        'CREATE INDEX idx_ciencia_usuario ON conserto_ciencia (usuario_id)',
      ],
    })
    app.save(col)
  },
  (app) => {
    try {
      app.delete(app.findCollectionByNameOrId('conserto_ciencia'))
    } catch (_) {}
  },
)
