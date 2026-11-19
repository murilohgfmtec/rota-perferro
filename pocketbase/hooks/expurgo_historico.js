/// <reference path="../pb_data/types.d.ts" />

/**
 * Expurgo do histórico do assistente — job diário.
 *
 * POR QUE ISSO EXISTE
 * Uma conversa com o assistente pode conter nome de cliente, CNPJ, endereço e
 * o que foi dito sobre o atendimento. Guardar isso indefinidamente, sem
 * finalidade definida e sem prazo, é passivo de LGPD: ninguém revisa, e num
 * incidente é exatamente o que vaza.
 *
 * REGRA
 * Conversa parada há mais de 90 dias é apagada, junto com suas mensagens.
 * Nada recente é tocado, e a conversa em uso nunca é apagada (a regra é por
 * `updated`, que muda a cada mensagem).
 *
 * POR QUE NO CRON NATIVO
 * cronAdd roda dentro do PocketBase, em UTC, sem depender de agendador
 * externo, sem segredo em header e sem chamada HTTP. Menos peça para falhar.
 */
cronAdd('expurgo_historico_assistente', '0 4 * * *', () => {
  const RETENCAO_DIAS = 90
  const corte = new Date(Date.now() - RETENCAO_DIAS * 86400000)
    .toISOString()
    .replace('T', ' ')
    .slice(0, 19)

  let conversasApagadas = 0
  let mensagensApagadas = 0

  try {
    const antigas = $app.findRecordsByFilter(
      '_agent_conversations',
      'updated < {:corte}',
      '',
      500,
      0,
      { corte: corte },
    )

    for (let i = 0; i < antigas.length; i++) {
      const conv = antigas[i]
      try {
        // Mensagens primeiro: apagar só a conversa deixaria as mensagens órfãs,
        // que continuam guardando o conteúdo sensível.
        const msgs = $app.findRecordsByFilter(
          '_agent_messages',
          'conversation_id = {:cid}',
          '',
          1000,
          0,
          { cid: conv.id },
        )
        for (let j = 0; j < msgs.length; j++) {
          try {
            $app.delete(msgs[j])
            mensagensApagadas++
          } catch (_) {
            /* segue: a próxima rodada tenta de novo */
          }
        }
        $app.delete(conv)
        conversasApagadas++
      } catch (_) {
        /* segue para a próxima */
      }
    }

    if (conversasApagadas > 0) {
      $app
        .logger()
        .info(
          'expurgo do historico do assistente',
          'conversas',
          conversasApagadas,
          'mensagens',
          mensagensApagadas,
        )
    }
  } catch (err) {
    $app.logger().error('falha no expurgo do historico', 'erro', String(err))
  }
})
