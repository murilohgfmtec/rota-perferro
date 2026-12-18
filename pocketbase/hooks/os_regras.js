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
 * DOIS HOOKS, DE PROPÓSITO
 *
 *  - `onRecordCreateRequest` roda só quando a criação vem por HTTP (tela,
 *    agente, API). É o ÚNICO lugar onde `e.auth` existe — e sem ele não há como
 *    assinar "quem criou a OS".
 *  - `onRecordCreate` roda em TODA gravação, inclusive a rota `/crm/agendar`,
 *    que chama `$app.save()` direto e NÃO passa por hook de request. É aqui que
 *    mora a fila, senão o caminho do vendedor furaria a regra.
 *
 * Dividir assim evita rodar a fila duas vezes: o request hook só assina o
 * autor, o model hook decide a data.
 *
 * ⚠ TODO CAMINHO QUE DEVE SEGUIR TERMINA EM `e.next()`. Em hook de registro, o
 * trabalho de verdade — a GRAVAÇÃO — acontece DENTRO do `e.next()`. Um handler
 * que termina sem chamá-lo CANCELA a escrita e a API ainda responde 200. Não é
 * "pular o hook": é o registro sumir sem erro nenhum.
 *
 * O QUE É BLOQUEADO E O QUE É SÓ AVISADO
 *
 *  - EQUIPAMENTO DE OUTRO CLIENTE: bloqueia. Não existe razão legítima para
 *    atender o aparelho de outra pessoa na OS deste cliente.
 *  - HORÁRIO JÁ OCUPADO DO MESMO TÉCNICO: avisa no log, não bloqueia (decisão
 *    do dono em 02/12/2026).
 *  - OS SEM TÉCNICO: não bloqueia, mas registra aviso no log.
 */

/**
 * ---------- AUTOR DA OS ----------
 *
 * Roda no request porque `e.auth` não existe no hook de modelo. Sem isso, a OS
 * criada pelo agente ou pela tela ficaria sem `criado_por` e ninguém saberia
 * com quem falar quando algo não bate no atendimento.
 */
onRecordCreateRequest((e) => {
  const os = e.record

  if (!os.getString('criado_por_nome') && e.auth) {
    os.set('criado_por_nome', e.auth.getString('name') || e.auth.email())
  }
  if (!os.getString('criado_por') && e.auth) {
    os.set('criado_por', e.auth.id)
  }

  e.next()
}, 'service_orders')

/**
 * ---------- NÚMERO, FILA E VALIDAÇÕES ----------
 *
 * FILA DE AGENDAMENTO (15/12/2026) — pedido do dono:
 *
 *   1. "colocar apenas um serviço independente do tipo em um único dia, mas
 *      mantenha a lógica de pular o próximo dia para OS de instalação"
 *   2. "Nunca coloque OS nova na frente de OS já agendada antes, siga a fila e
 *      coloque no final no próximo dia disponível considerando a data atual da
 *      OS que pode ser alterada por algum administrador"
 *   3. "Nunca altere a agenda da OS mudando serviços já agendados para outro
 *      dia, apenas adicione as novas OS seguindo a fila"
 *
 * A REGRA QUE MUDA: antes a capacidade era em MEIOS-DIAS (dia = 2: preventiva 2,
 * corretiva 1, então duas corretivas cabiam no mesmo dia). Agora é **1 OS por
 * dia por técnico, qualquer que seja o tipo**. Instalação continua reservando o
 * dia seguinte, como já era.
 *
 * POR QUE AQUI E NÃO SÓ NA TELA: o dono foi explícito — "qualquer OS criado
 * manualmente por usuário, bots ou assistente do rota".
 *
 * O QUE ESTE HOOK **NÃO** FAZ: não mexe em OS que já existem. Só ajusta a data
 * da OS que está sendo CRIADA. Mover OS já agendada é proibido (item 3) — e a
 * data de uma OS existente só muda quando um administrador edita de propósito.
 *
 * COMO A DATA É ESCOLHIDA
 *  - a data pedida é o piso (nunca antes de hoje);
 *  - o novo serviço entra no FIM da fila: nunca antes da última OS já agendada
 *    do técnico. É por isso que a fila anda para a frente em vez de aproveitar
 *    buracos no meio — furar o buraco seria passar na frente de quem já estava
 *    marcado;
 *  - a partir dali, anda para o primeiro dia ÚTIL que não esteja ocupado nem
 *    reservado.
 *
 * O QUE CONTA COMO DIA OCUPADO
 *  - OS não cancelada do MESMO técnico (a fila é por técnico, como já era a
 *    conta de capacidade);
 *  - para OS SEM técnico, todas as OS não canceladas contam: sem responsável a
 *    fila é da empresa inteira, senão tudo cairia no mesmo dia;
 *  - o dia seguinte de cada INSTALAÇÃO, que fica reservado.
 *
 * FERIADO: nacional bloqueia; ponto facultativo é dia útil (a Perferro atende
 * cliente aberto) — mesma decisão de `0098_feriados.js` e `src/lib/feriados.ts`.
 * Fim de semana nunca.
 */
onRecordCreate((e) => {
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

  const clienteId = os.getString('client_id')
  const dataOriginal = os.getString('scheduled_date')
  const tecnicoId = os.getString('technician_id')
  const tipoServico = os.getString('service_type')

  /**
   * ============ FILA: ESCOLHE O DIA DA OS NOVA ============
   *
   * Tudo dentro de um try: se a conta da fila falhar por qualquer motivo, a
   * OS é criada com a data que veio. Perder um serviço por causa de uma
   * checagem de agenda seria pior que aceitar uma data ruim.
   */
  try {
    if (dataOriginal) {
      // ---- data de hoje em Brasília (o servidor roda em UTC) ----
      const agoraMs = new Date().getTime()
      const brasilia = new Date(agoraMs - 3 * 3600 * 1000)
      const dois = function (n) {
        return String(n).padStart(2, '0')
      }
      const hojeIso =
        brasilia.getUTCFullYear() +
        '-' +
        dois(brasilia.getUTCMonth() + 1) +
        '-' +
        dois(brasilia.getUTCDate())

      const isoParaMs = function (iso) {
        return Date.UTC(
          parseInt(String(iso).slice(0, 4), 10),
          parseInt(String(iso).slice(5, 7), 10) - 1,
          parseInt(String(iso).slice(8, 10), 10),
        )
      }
      const msParaIso = function (ms) {
        const d = new Date(ms)
        return d.getUTCFullYear() + '-' + dois(d.getUTCMonth() + 1) + '-' + dois(d.getUTCDate())
      }

      // ---- feriados NACIONAIS (facultativo é dia útil) ----
      const feriadoNacional = {}
      try {
        const fs = $app.findRecordsByFilter('feriados', 'tipo = {:t}', 'data', 500, 0, {
          t: 'nacional',
        })
        for (let i = 0; i < fs.length; i++) feriadoNacional[fs[i].getString('data')] = true
      } catch (_) {}

      const ehDiaUtil = function (ms) {
        const dow = new Date(ms).getUTCDay() // 0=domingo, 6=sábado
        if (dow === 0 || dow === 6) return false
        if (feriadoNacional[msParaIso(ms)]) return false
        return true
      }
      const proximoDiaUtil = function (ms) {
        let d = ms
        for (let i = 0; i < 400; i++) {
          if (ehDiaUtil(d)) return d
          d += 86400000
        }
        return d
      }

      // ---- o que já está na agenda ----
      const ocupados = {}
      let fimFilaMs = 0
      let ordens = []
      try {
        ordens = $app.findRecordsByFilter(
          'service_orders',
          'status != {:c} && scheduled_date >= {:d}',
          'scheduled_date',
          2000,
          0,
          { c: 'canceled', d: hojeIso },
        )
      } catch (_) {
        ordens = []
      }

      for (let i = 0; i < ordens.length; i++) {
        const r = ordens[i]
        if (r.id && os.id && r.id === os.id) continue
        const dt = r.getString('scheduled_date')
        if (!dt) continue

        const dono = r.getString('technician_id')
        // A fila é POR TÉCNICO. OS sem técnico disputam a agenda da empresa
        // inteira — sem responsável não há fila própria para respeitar.
        const conta = tecnicoId ? dono === tecnicoId : true
        if (!conta) continue

        ocupados[dt] = true
        const ms = isoParaMs(dt)
        if (ms > fimFilaMs) fimFilaMs = ms

        // Instalação reserva o dia seguinte: ninguém mais entra nele.
        if (r.getString('service_type') === 'installation') {
          const reserva = proximoDiaUtil(ms + 86400000)
          ocupados[msParaIso(reserva)] = true
          if (reserva > fimFilaMs) fimFilaMs = reserva
        }
      }

      // ---- piso: hoje e a data pedida ----
      let inicioMs = isoParaMs(dataOriginal)
      const hojeMs = isoParaMs(hojeIso)
      if (inicioMs < hojeMs) inicioMs = hojeMs

      // ---- item 2: nunca na frente de quem já estava marcado ----
      if (fimFilaMs) {
        const depoisDaFila = fimFilaMs + 86400000
        if (inicioMs < depoisDaFila) inicioMs = depoisDaFila
      }

      // ---- anda até achar dia útil e vago ----
      let candidatoMs = proximoDiaUtil(inicioMs)
      for (let i = 0; i < 400; i++) {
        const iso = msParaIso(candidatoMs)
        let serve = !ocupados[iso]
        // Instalação exige o dia seguinte livre também: é a reserva por
        // precaução de atraso. Se já tem OS no dia seguinte, esta instalação
        // vai para depois — o que existe não se move.
        if (serve && tipoServico === 'installation') {
          const seguinte = proximoDiaUtil(candidatoMs + 86400000)
          if (ocupados[msParaIso(seguinte)]) serve = false
        }
        if (serve) break
        candidatoMs = proximoDiaUtil(candidatoMs + 86400000)
      }

      const dataFinal = msParaIso(candidatoMs)
      if (dataFinal !== dataOriginal) {
        os.set('scheduled_date', dataFinal)
        $app
          .logger()
          .info(
            'OS agendada no fim da fila',
            'os',
            os.getString('order_number'),
            'pedido',
            dataOriginal,
            'agendado',
            dataFinal,
            'tipo',
            tipoServico,
          )
      }

      // Sem horário definido, o primeiro período do dia (mesma regra da
      // agenda: manhã 08:00). Como agora é 1 OS por dia, a manhã é o padrão.
      if (!os.getString('scheduled_time')) os.set('scheduled_time', '08:00')
    }
  } catch (err) {
    $app.logger().warn('Fila de agendamento falhou; mantendo a data pedida', 'erro', String(err))
  }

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
       * "deixe liberado para adicionar mais de uma OS no mesmo dia, só mostre
       * a mensagem do conflito". Um 400 é recusa, e recusar é não salvar — por
       * isso a checagem virou a rota `GET /backend/v1/os/conflito`, que a tela
       * consulta antes. Aqui só fica o registro.
       *
       * Com a fila de 1 OS/dia (15/12/2026) isto ficou raro: a data já foi
       * movida antes de chegar aqui.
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

  /**
   * ⚠ e.next() É OBRIGATÓRIO — foi o erro que me custou uma rodada inteira.
   *
   * Em hook de REGISTRO o trabalho de verdade (a GRAVAÇÃO) acontece DENTRO do
   * `e.next()`. Terminar sem chamá-lo não "pula o hook": cancela a escrita, e a
   * API responde 200 (sucesso) com o banco vazio. O sintoma é cruel — a OS "é
   * criada", some na releitura e não aparece erro na tela.
   *
   * O log do servidor avisa, e é onde eu deveria ter olhado antes:
   *   "hook handler can finish without calling e.next(): os_regras
   *    (onRecordCreate) — PocketBase then skips the database write while the
   *    API still answers success, so the change is silently never saved"
   *
   * Antes da fila este hook já terminava em `e.next()`; na reescrita eu troquei
   * o hook de request pelo de modelo e perdi a chamada.
   */
  e.next()
}, 'service_orders')

/**
 * CONSULTA DA FILA — `GET /backend/v1/os/fila`
 *
 * Nasceu do pedido de 15/12/2026. Serve para a tela e para o assistente
 * RESPONDEREM ANTES de criar a OS: "a próxima vaga para preventiva do Adriano é
 * 17/12". Sem isso o único jeito de saber era criar a OS e ver no que deu.
 *
 * Parâmetros: `tipo`, `tecnico_id`, `data` (todos opcionais).
 * Devolve a data que a OS NOVA receberia e as próximas vagas, sem gravar nada.
 */
routerAdd(
  'GET',
  '/backend/v1/os/fila',
  (e) => {
    if (!e.auth?.id) return e.unauthorizedError('auth required')

    const papel = e.auth.getString('role')
    const pode =
      papel === 'admin' ||
      papel === 'sales' ||
      papel === 'technician' ||
      e.auth.getBool('permissions', 'service_orders', 'create') === true
    if (!pode) return e.forbiddenError('Sem acesso à agenda.')

    const q = e.request.url.query()
    const tipo = String(q.get('tipo') || '')
    const tecnicoId = String(q.get('tecnico_id') || '')
    const dataPedida = String(q.get('data') || '')

    const dois = function (n) {
      return String(n).padStart(2, '0')
    }
    const agoraMs = new Date().getTime()
    const brasilia = new Date(agoraMs - 3 * 3600 * 1000)
    const hojeIso =
      brasilia.getUTCFullYear() +
      '-' +
      dois(brasilia.getUTCMonth() + 1) +
      '-' +
      dois(brasilia.getUTCDate())

    const isoParaMs = function (iso) {
      return Date.UTC(
        parseInt(String(iso).slice(0, 4), 10),
        parseInt(String(iso).slice(5, 7), 10) - 1,
        parseInt(String(iso).slice(8, 10), 10),
      )
    }
    const msParaIso = function (ms) {
      const d = new Date(ms)
      return d.getUTCFullYear() + '-' + dois(d.getUTCMonth() + 1) + '-' + dois(d.getUTCDate())
    }

    const feriadoNacional = {}
    try {
      const fs = $app.findRecordsByFilter('feriados', 'tipo = {:t}', 'data', 500, 0, {
        t: 'nacional',
      })
      for (let i = 0; i < fs.length; i++) feriadoNacional[fs[i].getString('data')] = true
    } catch (_) {}

    const ehDiaUtil = function (ms) {
      const dow = new Date(ms).getUTCDay()
      if (dow === 0 || dow === 6) return false
      if (feriadoNacional[msParaIso(ms)]) return false
      return true
    }
    const proximoDiaUtil = function (ms) {
      let d = ms
      for (let i = 0; i < 400; i++) {
        if (ehDiaUtil(d)) return d
        d += 86400000
      }
      return d
    }

    const ocupados = {}
    let fimFilaMs = 0
    let ordens = []
    try {
      ordens = $app.findRecordsByFilter(
        'service_orders',
        'status != {:c} && scheduled_date >= {:d}',
        'scheduled_date',
        2000,
        0,
        { c: 'canceled', d: hojeIso },
      )
    } catch (_) {
      ordens = []
    }

    const agenda = []
    for (let i = 0; i < ordens.length; i++) {
      const r = ordens[i]
      const dt = r.getString('scheduled_date')
      if (!dt) continue
      const dono = r.getString('technician_id')
      const conta = tecnicoId ? dono === tecnicoId : true
      if (!conta) continue
      ocupados[dt] = true
      const ms = isoParaMs(dt)
      if (ms > fimFilaMs) fimFilaMs = ms
      agenda.push({
        numero: r.getString('order_number'),
        data: dt,
        tipo: r.getString('service_type'),
      })
      if (r.getString('service_type') === 'installation') {
        const reserva = proximoDiaUtil(ms + 86400000)
        ocupados[msParaIso(reserva)] = true
        if (reserva > fimFilaMs) fimFilaMs = reserva
      }
    }

    let inicioMs = dataPedida ? isoParaMs(dataPedida) : isoParaMs(hojeIso)
    const hojeMs = isoParaMs(hojeIso)
    if (inicioMs < hojeMs) inicioMs = hojeMs
    if (fimFilaMs) {
      const depois = fimFilaMs + 86400000
      if (inicioMs < depois) inicioMs = depois
    }

    const vagas = []
    let cursor = proximoDiaUtil(inicioMs)
    for (let i = 0; i < 400 && vagas.length < 5; i++) {
      const iso = msParaIso(cursor)
      let serve = !ocupados[iso]
      if (serve && tipo === 'installation') {
        const seguinte = proximoDiaUtil(cursor + 86400000)
        if (ocupados[msParaIso(seguinte)]) serve = false
      }
      if (serve) vagas.push(iso)
      cursor = proximoDiaUtil(cursor + 86400000)
    }

    return e.json(200, {
      hoje: hojeIso,
      tipo: tipo || '',
      tecnico_id: tecnicoId || '',
      proxima_vaga: vagas.length ? vagas[0] : '',
      vagas: vagas,
      fila_ate: fimFilaMs ? msParaIso(fimFilaMs) : '',
      os_na_fila: agenda.length,
      regra:
        '1 OS por dia por técnico, qualquer tipo. Instalação reserva o dia seguinte. ' +
        'OS nova entra depois da última já agendada.',
    })
  },
  $apis.requireAuth(),
)

/**
 * RELATÓRIO DA OS PARA QUEM É DONO DELA — `GET /backend/v1/os/relatorio?os=<id>`
 * (18/12/2026)
 *
 * POR QUE ESTA ROTA EXISTE
 *
 * Descoberto no teste do offline: o TÉCNICO recebia 403 ao ler a coleção de
 * relatórios, mesmo na OS em que é o responsável. Sem ler o relatório, o
 * download da OS ficava sem o `id` e sem as fotos — e o PDF offline saía sem
 * imagem, justamente a prova do serviço.
 *
 * Tentei resolver pela regra da coleção em DUAS migrations (0126 e 0127) e não
 * deu; a 0128 preencheu `technician_id` no próprio relatório e também seguiu
 * 403. Foram três tentativas no mesmo caminho — o certo era sair dele.
 *
 * Esta rota roda com privilégio de servidor e REPETE a checagem de forma
 * explícita, sem depender de regra nem de travessia de relação.
 *
 * QUEM PODE LER: admin; quem tem `service_orders.view`; o técnico responsável
 * pela OS. É exatamente quem já podia ver a OS — não abre nada além disso.
 */
routerAdd(
  'GET',
  '/backend/v1/os/relatorio',
  (e) => {
    if (!e.auth || !e.auth.id) return e.unauthorizedError('auth required')

    const osId = e.request.url.query().get('os') || ''
    if (!osId) return e.json(400, { error: 'Informe a ordem de servico.' })

    let ordem = null
    try {
      ordem = $app.findRecordById('service_orders', osId)
    } catch (_) {
      ordem = null
    }
    if (!ordem) return e.json(404, { error: 'Ordem de servico nao encontrada.' })

    const papel = e.auth.getString('role')
    let podeVer = papel === 'admin'
    if (!podeVer) {
      try {
        podeVer = e.auth.getBool('permissions.service_orders.view') === true
      } catch (_) {
        podeVer = false
      }
    }
    if (!podeVer && ordem.getString('technician_id') === e.auth.id) podeVer = true
    if (!podeVer) return e.forbiddenError('Sem acesso a esta ordem de servico.')

    let rel = null
    try {
      const achados = $app.findRecordsByFilter(
        'service_reports',
        'service_order_id = {:o}',
        '',
        1,
        0,
        { o: osId },
      )
      rel = achados.length > 0 ? achados[0] : null
    } catch (_) {
      rel = null
    }
    if (!rel) return e.json(200, { relatorio: null })

    let secoes = null
    try {
      const bruto = rel.getString('equipment_sections')
      secoes = bruto ? JSON.parse(bruto) : null
    } catch (_) {
      secoes = null
    }

    return e.json(200, {
      relatorio: {
        id: rel.id,
        service_order_id: rel.getString('service_order_id'),
        technician_id: rel.getString('technician_id'),
        started_at: rel.getString('started_at'),
        completed_at: rel.getString('completed_at'),
        technical_summary: rel.getString('technical_summary'),
        customer_name: rel.getString('customer_name'),
        customer_document: rel.getString('customer_document'),
        customer_signature: rel.getString('customer_signature'),
        photos: rel.getStringSlice('photos'),
        preparation_photos: rel.getStringSlice('preparation_photos'),
        equipment_sections: secoes,
      },
    })
  },
  $apis.requireAuth(),
)
