/// <reference path="../pb_data/types.d.ts" />

/**
 * CONSERTO INTERNO — bancada de eletrônica (15/12/2026).
 *
 * PEDIDO DO DONO:
 * "Existe uma ordem de serviço interna para o setor de eletrônica. Quando um
 * equipamento como inversores, motores, bombas, estão com algum defeito, é
 * aberto uma ordem de serviço onde o técnico recebe esse equipamento, faz uma
 * avaliação do que precisa ser consertado ou se não tem conserto, e passa o
 * valor a ser cobrado. O vendedor pega o orçamento, encaminha para o cliente e
 * sinaliza se foi aprovado ou não, para o técnico devolver o equipamento."
 *
 * DECISÕES DO DONO, que moldaram a estrutura:
 *  - "não precisa ter alguma ligação com o bling" → nenhum campo de Bling,
 *    nenhuma sincronização. É controle interno puro.
 *  - "pode ser de terceiros" → o equipamento NÃO é relação de `equipments`
 *    (aquela coleção é do cliente e do histórico de campo). Aqui o aparelho é
 *    descrito em texto livre: marca, modelo e número de série. Assim o cliente
 *    pode trazer um inversor comprado em qualquer lugar.
 *  - "descarte não tem custo" → o desfecho "sem conserto" não gera cobrança;
 *    não há campo de taxa de descarte.
 *
 * POR QUE UMA COLEÇÃO PRÓPRIA, E NÃO `crm_negociacoes`
 * A negociação comercial é uma venda: tem funil, proposta, etapas de
 * fechamento e pode virar pedido no Bling. O conserto é uma ORDEM DE SERVIÇO de
 * bancada: o aparelho ENTRA na empresa, fica lá, e sai. Misturar isso em
 * `crm_negociacoes` faria o funil comercial contar conserto como venda e a
 * proposta comercial carregar campos que não usa.
 *
 * O dono pediu, porém, que a VISUALIZAÇÃO fique no funil comercial. Isso é
 * resolvido na TELA (`ComercialFunil.tsx` ganha o seletor "Consertos"), não na
 * estrutura do dado. Uma tabela para cada coisa, uma tela para o vendedor.
 *
 * AS CINCO ETAPAS pedidas, com quem vê cada uma:
 *   1. `em_avaliacao`      — vendedor e admin. O técnico avalia e diz o preço.
 *   2. `avaliacao_finalizada` — vendedor e admin. Orçamento pronto para enviar.
 *   3. `pronto_retirada`   — vendedor e admin. Consertado, esperando o cliente.
 *   4. `concerto_finalizado` — SÓ ADMIN. Peça já entregue ao cliente.
 *   5. `sem_concerto`      — SÓ ADMIN. Não tem reparo; descartado ou devolvido.
 *
 * NÃO EXISTE ETAPA "esperando o cliente": o dono pediu cinco e eu não invento
 * a sexta. O tempo parado no cliente aparece como DIAS no cartão de
 * `avaliacao_finalizada`, que é o que o vendedor precisa ver de fato.
 */
migrate(
  (app) => {
    const col = new Collection({
      name: 'consertos',
      type: 'base',

      /**
       * QUEM ENXERGA O QUÊ — regra no SERVIDOR, não na tela.
       *
       * O dono foi explícito: o vendedor NÃO tem as etapas finais no seu funil.
       * Se eu deixasse a coleção aberta e escondesse na tela, qualquer um
       * chamaria a API direto e veria. Aqui a regra é aplicada na leitura:
       *
       *   - admin: vê tudo;
       *   - sales: vê as três etapas do fluxo dele, e nada das finais;
       *   - técnico: NÃO vê o funil (o dono corrigiu: "deixe essa visualização
       *     do card no funil comercial mesmo, mas para vendedores e
       *     administradores e não técnicos"). Ele recebe a ordem de serviço por
       *     outro caminho — as OS de serviço dele continuam como são.
       *
       * `status` é o campo que a regra consulta; manter os dois sincronizados é
       * responsabilidade do hook `conserto_regras.js`.
       */
      listRule:
        "@request.auth.id != '' && (@request.auth.role = 'admin' || (@request.auth.role = 'sales' && status != 'concerto_finalizado' && status != 'sem_concerto'))",
      viewRule:
        "@request.auth.id != '' && (@request.auth.role = 'admin' || (@request.auth.role = 'sales' && status != 'concerto_finalizado' && status != 'sem_concerto'))",
      createRule:
        "@request.auth.id != '' && (@request.auth.role = 'admin' || @request.auth.role = 'sales')",
      // O técnico precisa poder gravar a avaliação e o relato, mesmo sem ver o
      // funil: é ele quem preenche. A regra de UPDATE é mais larga de propósito
      // — o que ele NÃO pode é listar.
      updateRule:
        "@request.auth.id != '' && (@request.auth.role = 'admin' || @request.auth.role = 'sales' || @request.auth.role = 'technician')",
      deleteRule: "@request.auth.id != '' && @request.auth.role = 'admin'",

      fields: [
        { name: 'numero', type: 'text', required: true, max: 30 },

        // ---------- o que o VENDEDOR preenche na abertura ----------
        {
          name: 'client_id',
          type: 'relation',
          required: true,
          maxSelect: 1,
          collectionId: 'pbc_2442875294',
        },
        // Cliente que não está no cadastro (trouxe de outra cidade, por ex.).
        { name: 'cliente_nome', type: 'text', required: false, max: 160 },
        { name: 'cliente_telefone', type: 'text', required: false, max: 40 },

        /**
         * EQUIPAMENTO EM TEXTO LIVRE — decisão do dono: "pode ser de terceiros".
         * Não é relação de `equipments`: aquele cadastro é do cliente e serve ao
         * histórico de campo. Aqui o aparelho é o que chegou na bancada.
         */
        { name: 'equipamento', type: 'text', required: true, max: 120 },
        { name: 'marca_modelo', type: 'text', required: false, max: 120 },
        { name: 'numero_serie', type: 'text', required: false, max: 80 },
        // "descrição do problema apresentado pelo cliente" — palavra do dono.
        { name: 'problema_cliente', type: 'text', required: false, max: 4000 },

        // ---------- o que o TÉCNICO preenche ----------
        // "relato do técnico de como estava a peça no recebimento"
        { name: 'relato_recebimento', type: 'text', required: false, max: 4000 },
        // "descrição do problema, serviços e peças que foram realizadas"
        { name: 'diagnostico', type: 'text', required: false, max: 4000 },
        { name: 'servicos_realizados', type: 'text', required: false, max: 4000 },
        { name: 'pecas_utilizadas', type: 'text', required: false, max: 4000 },
        // "valor total do conserto"
        { name: 'valor', type: 'number', required: false },

        /**
         * FOTOS ANTES E DEPOIS — 12 no total.
         *
         * Campo `file` na própria coleção, e não uma coleção de anexos: são
         * poucas por ordem e sempre lidas junto com ela. O limite de tamanho
         * segue o do resto do sistema (o app comprime antes de enviar).
         */
        {
          name: 'fotos_antes',
          type: 'file',
          required: false,
          maxSelect: 6,
          maxSize: 10485760,
          mimeTypes: ['image/jpeg', 'image/png', 'image/webp'],
        },
        {
          name: 'fotos_depois',
          type: 'file',
          required: false,
          maxSelect: 6,
          maxSize: 10485760,
          mimeTypes: ['image/jpeg', 'image/png', 'image/webp'],
        },

        // ---------- fluxo ----------
        {
          name: 'status',
          type: 'select',
          required: true,
          maxSelect: 1,
          values: [
            'em_avaliacao',
            'avaliacao_finalizada',
            'pronto_retirada',
            'concerto_finalizado',
            'sem_concerto',
          ],
        },
        // "não tem conserto" precisa de motivo: é o que o cliente vai ouvir.
        { name: 'motivo_sem_concerto', type: 'text', required: false, max: 500 },

        {
          name: 'tecnico_id',
          type: 'relation',
          required: false,
          maxSelect: 1,
          collectionId: '_pb_users_auth_',
        },
        { name: 'tecnico_nome', type: 'text', required: false, max: 120 },
        // Quem abriu: aparece no cartão para o técnico saber com quem falar.
        {
          name: 'criado_por',
          type: 'relation',
          required: false,
          maxSelect: 1,
          collectionId: '_pb_users_auth_',
        },
        { name: 'criado_por_nome', type: 'text', required: false, max: 120 },

        // Datas em texto ISO — `created`/`updated` automáticos não são legíveis
        // de forma confiável no JSVM e não servem de sort (ver runbook).
        { name: 'entrada_em', type: 'text', required: false, max: 30 },
        { name: 'avaliado_em', type: 'text', required: false, max: 30 },
        { name: 'enviado_em', type: 'text', required: false, max: 30 },
        { name: 'aprovado_em', type: 'text', required: false, max: 30 },
        { name: 'entregue_em', type: 'text', required: false, max: 30 },
      ],

      indexes: [
        'CREATE UNIQUE INDEX idx_conserto_numero ON consertos (numero)',
        'CREATE INDEX idx_conserto_status ON consertos (status)',
        'CREATE INDEX idx_conserto_client ON consertos (client_id)',
        'CREATE INDEX idx_conserto_tecnico ON consertos (tecnico_id)',
      ],
    })
    app.save(col)
  },
  (app) => {
    try {
      app.delete(app.findCollectionByNameOrId('consertos'))
    } catch (_) {}
  },
)
