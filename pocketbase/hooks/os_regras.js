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

  // ---------- número da OS quando não vier ----------
  //
  // O campo `order_number` é obrigatório e NÃO tem geração automática na
  // coleção. Quem cria pela tela digita ou usa o gerador do app; quem cria
  // pelo AGENTE não tem essa tela e a criação era recusada por campo vazio —
  // no teste, o agente teve que "inventar" OS-2026-0001 a partir da contagem,
  // o que colide assim que houver OS apagada no meio.
  //
  // Aqui o número é gerado de forma segura: sequencial sobre o MAIOR número do
  // ano (não sobre a contagem) e conferindo se já existe antes de usar.
  if (!os.getString('order_number')) {
    const ano = new Date().getFullYear()
    const prefixo = 'OS-' + ano + '-'
    let maior = 0
    try {
      const doAno = $app.findRecordsByFilter('service_orders', 'order_number ~ {:p}', '', 2000, 0, {
        p: prefixo,
      })
      for (let i = 0; i < doAno.length; i++) {
        const num = doAno[i].getString('order_number')
        const parte = String(num).slice(prefixo.length)
        const n = parseInt(parte, 10)
        if (!isNaN(n) && n > maior) maior = n
      }
    } catch (_) {}
    // Garante unicidade mesmo com criação simultânea.
    let candidato = maior + 1
    let numero = ''
    for (let tentativa = 0; tentativa < 50; tentativa++) {
      const cand = prefixo + String(candidato).padStart(4, '0')
      let existe = false
      try {
        const achados = $app.findRecordsByFilter(
          'service_orders',
          'order_number = {:n}',
          '',
          1,
          0,
          { n: cand },
        )
        if (achados.length) existe = true
      } catch (_) {}
      if (!existe) {
        numero = cand
        break
      }
      candidato++
    }
    if (numero) os.set('order_number', numero)
  }

  // Quem criou: quando não vier preenchido, assina o usuário logado. O agente
  // cria com o acesso de quem perguntou, então e.auth é a pessoa certa.
  if (!os.getString('criado_por_nome') && e.auth) {
    os.set('criado_por_nome', e.auth.getString('name') || e.auth.email())
  }
  if (!os.getString('criado_por') && e.auth) {
    os.set('criado_por', e.auth.id)
  }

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
      /**
       * AVISA, NÃO BLOQUEIA (02/12/2026).
       *
       * O dono liberou mais de uma OS no mesmo dia/horário do mesmo técnico:
       * "deixei liberado para adicionar mais de uma OS no mesmo dia, só mostre
       * a mensagem do conflito".
       *
       * AQUI ELE QUER UMA COISA QUE O SERVIDOR NÃO CONSEGUE ENTREGAR SOZINHO:
       * "só mostre a mensagem" e "deixe salvar" são incompatíveis no mesmo
       * passo — um 400 é resposta de recusa, e recusar é não salvar.
       *
       * Por isso a checagem continua existindo, mas em outra forma: a rota
       * pública `GET /backend/v1/os/conflito` responde a mesma mensagem ANTES
       * de salvar, a tela mostra o aviso e a pessoa decide. O que morre aqui é
       * só o bloqueio.
       *
       * O LOG fica: quando alguém agenda duas OS no mesmo horário, isso precisa
       * ser rastreável (foi decisão consciente ou descuido?).
       */
      $app
        .logger()
        .warn(
          'OS agendada em horario ja ocupado do tecnico (permitido)',
          'os_nova',
          os.getString('order_number'),
          'conflito_com',
          conflitos[0].getString('order_number'),
          'data',
          data,
          'hora',
          hora,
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
