/// <reference path="../pb_data/types.d.ts" />

/**
 * OS DE DIA FUTURO NÃO PODE SER INICIADA.
 *
 * PEDIDO DO DONO (26/11/2026): "o sistema não deveria deixar dar início a uma
 * OS em um dia no futuro".
 *
 * POR QUE NO SERVIDOR E NÃO SÓ NA TELA
 * A tela esconde o botão, mas existem outros caminhos até o mesmo estado: link
 * direto para a tela de execução, histórico do navegador, o assistente (que
 * age com o acesso do usuário) e uma chamada de API. Regra que vive só na
 * interface não é regra — é sugestão.
 *
 * O QUE É BLOQUEADO
 * Passar o status de `open`/`delayed`/`paused` para `in_progress` (ou `paused`,
 * que também é "já começou") quando `scheduled_date` é POSTERIOR a hoje.
 *
 * O QUE NÃO É BLOQUEADO
 *  - OS de hoje e de dias passados: é o uso normal, inclusive a atrasada que
 *    o técnico vai executar hoje.
 *  - Finalizar, cancelar, editar qualquer outro campo.
 *  - Criação de OS futura: agendar adiante é justamente o que se faz.
 *
 * ARMADILHA DO JSVM: nada de função no topo — o callback roda em outro pool de
 * VM e não enxerga declaração de arquivo. Tudo inline.
 */

// A data de "hoje" é comparada em texto ISO ('YYYY-MM-DD' ordena igual a data).
onRecordUpdateRequest((e) => {
  try {
    const registro = e.record
    const original = e.record.original()

    const statusNovo = registro.getString('status')
    const statusAntigo = original ? original.getString('status') : ''

    // Só interessa a transição para "começou".
    const comecou = statusNovo === 'in_progress' || statusNovo === 'paused'
    if (!comecou || statusAntigo === statusNovo) {
      return e.next()
    }

    const data = registro.getString('scheduled_date')
    if (!data) return e.next()

    const hoje = new Date().toISOString().slice(0, 10)
    if (data > hoje) {
      const bonita = data.split('-').reverse().join('/')
      throw new BadRequestError(
        'Esta OS está agendada para ' +
          bonita +
          '. Não é possível iniciar antes do dia do serviço. ' +
          'Se o atendimento foi antecipado, altere a data da OS para hoje.',
      )
    }
  } catch (err) {
    // BadRequestError precisa subir; erro inesperado não pode travar a edição.
    if (String(err).indexOf('agendada para') >= 0) throw err
  }

  e.next()
}, 'service_orders')
