/// <reference path="../pb_data/types.d.ts" />

/**
 * Regras de agenda na COLEÇÃO de OS.
 *
 * POR QUE AQUI E NÃO NA ROTA
 *
 * A validação de conflito nasceu na rota `/crm/agendar`, que é o caminho do
 * vendedor pela tela. Só que o agente não usa rota: ele escreve direto na
 * coleção pelas ferramentas. Se a regra morasse só na rota, bastava o agente
 * criar OS para furar a checagem — e dois serviços cairiam no mesmo horário do
 * mesmo técnico sem ninguém perceber.
 *
 * Aqui a regra vale para TODO caminho: tela, agente, importação, API direta.
 *
 * O QUE É BLOQUEADO E O QUE É SÓ AVISADO
 *
 *  - EQUIPAMENTO DE OUTRO CLIENTE: bloqueia. Não existe razão legítima para
 *    atender o aparelho de outra pessoa na OS deste cliente.
 *  - HORÁRIO JÁ OCUPADO DO MESMO TÉCNICO: bloqueia, mas com escotilha
 *    (`ignorar_conflito`). O caso legítimo existe (dois serviços curtos no
 *    mesmo endereço), e bloquear sem saída obrigaria a pessoa a burlar por
 *    fora. Com a escotilha, a decisão é consciente e fica registrada.
 *  - OS SEM TÉCNICO: não bloqueia, mas registra aviso no log. É um problema
 *    real do dia a dia (ninguém vê a OS, estoque não baixa), e travar a
 *    criação faria o vendedor parar por falta de técnico disponível.
 */
onRecordCreateRequest((e) => {
  const os = e.record

  const clienteId = os.getString('client_id')
  const tecnicoId = os.getString('technician_id')
  const data = os.getString('scheduled_date')
  const hora = os.getString('scheduled_time')

  // ---------- equipamento tem de ser do cliente ----------
  let equipamentos = []
  try {
    const viaSlice = os.getStringSlice('equipment_ids')
    if (viaSlice && viaSlice.length) equipamentos = viaSlice
  } catch (_) {}
  if (!equipamentos.length) {
    const unico = os.getString('equipment_id')
    if (unico) equipamentos = [unico]
  }

  if (clienteId && equipamentos.length) {
    for (let i = 0; i < equipamentos.length; i++) {
      let eq = null
      try {
        eq = $app.findRecordById('equipments', equipamentos[i])
      } catch (_) {
        throw new BadRequestError('Equipamento não encontrado: ' + equipamentos[i])
      }
      const dono = eq.getString('client_id')
      if (dono && dono !== clienteId) {
        throw new BadRequestError(
          'O equipamento ' +
            (eq.getString('code') || equipamentos[i]) +
            ' pertence a outro cliente. Corrija o cliente ou o aparelho da OS.',
        )
      }
    }
  }

  // ---------- conflito de horário do mesmo técnico ----------
  const ignorar = os.getBool('ignorar_conflito')
  if (tecnicoId && data && hora && !ignorar) {
    let conflitos = []
    try {
      conflitos = $app.findRecordsByFilter(
        'service_orders',
        'technician_id = {:t} && scheduled_date = {:d} && scheduled_time = {:h} && status != {:c}',
        '',
        3,
        0,
        { t: tecnicoId, d: data, h: hora, c: 'canceled' },
      )
    } catch (_) {
      conflitos = []
    }
    if (conflitos.length) {
      // Mensagem em português, com o número da OS que já está lá: quem estiver
      // na tela ou conversando com o agente precisa saber qual é o choque.
      throw new BadRequestError(
        'O técnico já tem a OS ' +
          conflitos[0].getString('order_number') +
          ' em ' +
          data +
          ' às ' +
          hora +
          '. Mude o horário, escolha outro técnico, ou marque ignorar_conflito para agendar assim mesmo.',
      )
    }
  }

  // ---------- OS sem técnico: avisa, não bloqueia ----------
  if (!tecnicoId) {
    $app
      .logger()
      .warn(
        'OS criada sem tecnico: nao aparece para nenhum tecnico e nao baixa estoque',
        'os',
        os.getString('order_number'),
      )
  }

  e.next()
}, 'service_orders')
