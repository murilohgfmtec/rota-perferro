/// <reference path="../pb_data/types.d.ts" />

/**
 * O TÉCNICO PASSA A ENTRAR NO FUNIL DE CONSERTO (16/12/2026).
 *
 * PEDIDO DO DONO: "A OS de concerto também precisa ficar disponível os técnicos
 * e admin."
 *
 * O QUE ESTAVA ERRADO
 * A `0113` fechou a coleção para o técnico de propósito: o dono tinha dito
 * "deixe essa visualização do card no funil comercial mesmo, mas para vendedores
 * e administradores e não técnicos". Só que a consequência não foi prevista: o
 * técnico é quem faz a avaliação, e sem LER o registro ele não conseguia abrir a
 * própria ordem pela tela. Ele dependia do vendedor para tudo — inclusive para
 * saber o que tinha na bancada.
 *
 * O QUE MUDA AQUI
 *   listRule   → técnico lê as ordens EM QUE É O RESPONSÁVEL, e só as etapas de
 *                trabalho (em_avaliacao, avaliacao_finalizada, pronto_retirada).
 *                As etapas de encerramento continuam invisíveis para ele — é
 *                decisão administrativa, e a regra do dono de esconder isso não
 *                foi revogada.
 *   viewRule   → idem.
 *   createRule → técnico pode abrir ordem: ele recebe o aparelho na mão; obrigar
 *                a pedir para o vendedor cadastrar só criava atraso e ordem
 *                esquecida.
 *   updateRule → já permitia técnico (é ele quem preenche a avaliação).
 *   deleteRule → continua SÓ ADMIN. Apagar é ato de escritório; a tela mostra o
 *                botão apenas para admin.
 *
 * POR QUE `tecnico_id = @request.auth.id` NO FILTRO
 * Aberta sem filtro, qualquer técnico leria as ordens de todos os clientes e
 * colegas. A bancada é compartilhada, mas a responsabilidade é de um. O
 * administrador continua vendo tudo (é quem distribui).
 *
 * ⚠ A REGRA USA `status` DIRETO, e não uma subconsulta: no PocketBase a regra de
 * lista roda por linha, então `status != 'sem_concerto'` é barato. Manter `status`
 * coerente é responsabilidade do hook `conserto_regras.js`, que já valida as
 * transições.
 */
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('consertos')

    col.listRule =
      "@request.auth.id != '' && (" +
      "@request.auth.role = 'admin' || " +
      "(@request.auth.role = 'sales' && status != 'concerto_finalizado' && status != 'sem_concerto') || " +
      "(@request.auth.role = 'technician' && tecnico_id = @request.auth.id && status != 'concerto_finalizado' && status != 'sem_concerto')" +
      ')'

    col.viewRule =
      "@request.auth.id != '' && (" +
      "@request.auth.role = 'admin' || " +
      "(@request.auth.role = 'sales' && status != 'concerto_finalizado' && status != 'sem_concerto') || " +
      "(@request.auth.role = 'technician' && tecnico_id = @request.auth.id && status != 'concerto_finalizado' && status != 'sem_concerto')" +
      ')'

    col.createRule =
      "@request.auth.id != '' && (" +
      "@request.auth.role = 'admin' || " +
      "@request.auth.role = 'sales' || " +
      "@request.auth.role = 'technician'" +
      ')'

    // update e delete ficam como estavam: técnico atualiza, só admin apaga.
    app.save(col)
  },
  (app) => {
    // Volta à regra da 0113 (técnico fora do funil).
    const col = app.findCollectionByNameOrId('consertos')
    col.listRule =
      "@request.auth.id != '' && (@request.auth.role = 'admin' || (@request.auth.role = 'sales' && status != 'concerto_finalizado' && status != 'sem_concerto'))"
    col.viewRule =
      "@request.auth.id != '' && (@request.auth.role = 'admin' || (@request.auth.role = 'sales' && status != 'concerto_finalizado' && status != 'sem_concerto'))"
    col.createRule =
      "@request.auth.id != '' && (@request.auth.role = 'admin' || @request.auth.role = 'sales')"
    app.save(col)
  },
)
