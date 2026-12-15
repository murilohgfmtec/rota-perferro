/// <reference path="../pb_data/types.d.ts" />

/**
 * Agendamento pelo vendedor.
 *
 * POR QUE UMA ROTA, E NÃO O FRONTEND CRIANDO DIRETO NA COLEÇÃO
 *
 * O vendedor tem `permissions.service_orders.create`, mas NÃO tem
 * `service_orders.view` (ele não deve ler parecer técnico, foto nem valor de OS
 * de campo). Se o navegador criasse o registro direto, o PocketBase devolveria
 * 403 na leitura de volta e o vendedor criaria a OS às cegas, sem saber o
 * número. Pela rota, o servidor cria e devolve o essencial.
 *
 * E, mais importante: a validação de conflito precisa viver no SERVIDOR. Regra
 * que só existe na tela não é regra — quem chamar a API direto fura.
 *
 * CONFLITO DE AGENDA
 * O sistema não tinha nenhuma checagem: dava para marcar dois serviços na mesma
 * hora do mesmo técnico. Aqui isso é bloqueado, com a opção explícita de
 * forçar (o vendedor pode confirmar quando for o caso real, e fica registrado
 * no histórico da negociação).
 *
 * FILA DE UM SERVIÇO POR DIA (15/12/2026)
 * Esta rota chama `$app.save()` direto, que NÃO dispara hook de requisição. A
 * fila mora em `os_regras.js` no hook de MODELO (`onRecordCreate`), justamente
 * para pegar este caminho também. Aqui a única obrigação é LER DE VOLTA o
 * registro salvo: o hook pode ter movido a data, e devolver a data pedida
 * faria a tela mostrar um dia que não é o que ficou gravado.
 *
 * Rotas:
 *   POST /backend/v1/crm/agendar   — cria a OS validando técnico e horário
 *   GET  /backend/v1/crm/tecnicos  — lista técnicos ativos (para o seletor)
 */

routerAdd(
  'GET',
  '/backend/v1/crm/tecnicos',
  (e) => {
    const userId = e.auth?.id
    if (!userId) return e.unauthorizedError('auth required')

    const role = e.auth.getString('role')
    const podeVer = role === 'admin' || role === 'sales' || role === 'technician'
    if (!podeVer) return e.forbiddenError('Sem acesso.')

    let lista = []
    try {
      const regs = $app.findRecordsByFilter(
        'users',
        "role = 'technician' && active = true",
        'name',
        100,
        0,
      )
      for (let i = 0; i < regs.length; i++) {
        lista.push({
          id: regs[i].id,
          nome: regs[i].getString('name'),
          telefone: regs[i].getString('phone'),
        })
      }
    } catch (_) {
      lista = []
    }
    return e.json(200, { tecnicos: lista })
  },
  $apis.requireAuth(),
)

routerAdd(
  'POST',
  '/backend/v1/crm/agendar',
  (e) => {
    const userId = e.auth?.id
    if (!userId) return e.unauthorizedError('auth required')

    const role = e.auth.getString('role')
    const podeCriar =
      role === 'admin' ||
      role === 'sales' ||
      e.auth.getBool('permissions', 'service_orders', 'create') === true
    if (!podeCriar) {
      return e.forbiddenError('Seu perfil não pode criar ordem de serviço.')
    }

    const body = e.requestInfo().body || {}
    const clienteId = String(body.client_id || '')
    const equipamentos = Array.isArray(body.equipment_ids) ? body.equipment_ids : []
    const data = String(body.scheduled_date || '')
    const hora = String(body.scheduled_time || '')
    const tecnicoId = String(body.technician_id || '')
    const tipo = String(body.service_type || 'preventive')
    const titulo = String(body.title || '').trim()
    const observacoes = String(body.description || '').trim()

    // ---------- validação ----------
    const faltando = []
    if (!clienteId) faltando.push('cliente')
    if (!equipamentos.length) faltando.push('pelo menos 1 equipamento')
    if (!data) faltando.push('data')
    if (!tipo) faltando.push('tipo de serviço')
    if (faltando.length) {
      return e.json(400, { error: 'Faltou informar: ' + faltando.join(', ') + '.' })
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) {
      return e.json(400, { error: 'Data inválida. Use o formato AAAA-MM-DD.' })
    }

    // Cliente precisa existir.
    let cliente = null
    try {
      cliente = $app.findRecordById('clients', clienteId)
    } catch (_) {
      return e.json(400, { error: 'Cliente não encontrado.' })
    }

    // Equipamentos precisam existir E ser do cliente: evita agendar serviço no
    // aparelho de outra pessoa por engano de seleção.
    const nomesEquip = []
    for (let i = 0; i < equipamentos.length; i++) {
      let eq = null
      try {
        eq = $app.findRecordById('equipments', equipamentos[i])
      } catch (_) {
        return e.json(400, { error: 'Equipamento não encontrado: ' + equipamentos[i] })
      }
      if (eq.getString('client_id') !== clienteId) {
        return e.json(400, {
          error: 'O equipamento ' + eq.getString('code') + ' não pertence ao cliente selecionado.',
        })
      }
      nomesEquip.push(eq.getString('code'))
    }

    // Técnico, quando informado, precisa existir e estar ativo.
    if (tecnicoId) {
      let tec = null
      try {
        tec = $app.findRecordById('users', tecnicoId)
      } catch (_) {
        return e.json(400, { error: 'Técnico não encontrado.' })
      }
      if (tec.getString('active') !== 'true' && !tec.getBool('active')) {
        return e.json(400, { error: 'Esse técnico está desativado.' })
      }
    }

    /**
     * CONFLITO DE AGENDA — mantido só como AVISO no retorno.
     *
     * Com a fila de 1 OS por dia, a data é recalculada pelo hook de modelo
     * (`os_regras.js`) antes de gravar, então este conflito quase não acontece
     * mais. Ele continua aqui porque a resposta serve de recado ao vendedor
     * quando ele pediu um dia que já tinha serviço do mesmo técnico: o sistema
     * levou a OS para o fim da fila, e é justo dizer para onde.
     *
     * NÃO BLOQUEIA. O dono liberou mais de uma OS no mesmo horário em
     * 02/12/2026; a fila agora é que organiza, e recusar criar seria pior.
     */
    let avisoConflito = ''
    if (tecnicoId && data) {
      let conflitos = []
      try {
        conflitos = $app.findRecordsByFilter(
          'service_orders',
          'technician_id = {:t} && scheduled_date = {:d} && status != {:c}',
          '',
          3,
          0,
          { t: tecnicoId, d: data, c: 'canceled' },
        )
      } catch (_) {
        conflitos = []
      }
      if (conflitos.length) {
        avisoConflito =
          'O técnico já tinha a OS ' +
          conflitos[0].getString('order_number') +
          ' em ' +
          data +
          '. Esta entrou no fim da fila.'
      }
    }

    // ---------- cria a OS ----------
    const col = $app.findCollectionByNameOrId('service_orders')

    // Número único OS-AAAA-XXXX, tentando até achar livre.
    const ano = new Date().getFullYear()
    let numero = ''
    for (let tentativa = 0; tentativa < 12; tentativa++) {
      const candidato = 'OS-' + ano + '-' + Math.floor(1000 + Math.random() * 9000)
      let existe = null
      try {
        existe = $app.findFirstRecordByFilter('service_orders', 'order_number = {:n}', {
          n: candidato,
        })
      } catch (_) {
        existe = null
      }
      if (!existe) {
        numero = candidato
        break
      }
    }
    if (!numero) {
      numero = 'OS-' + ano + '-' + String(Date.now()).slice(-4)
    }

    const reg = new Record(col)
    reg.set('order_number', numero)
    reg.set('title', titulo || 'Serviço agendado pelo comercial')
    reg.set('client_id', clienteId)
    reg.set('equipment_ids', equipamentos)
    if (equipamentos.length === 1) reg.set('equipment_id', equipamentos[0])
    reg.set('scheduled_date', data)
    reg.set('scheduled_time', hora)
    reg.set('service_type', tipo)
    // Sempre aberta: o técnico é que inicia pelo questionário de Preparação.
    reg.set('status', 'open')
    if (tecnicoId) reg.set('technician_id', tecnicoId)
    if (body.valor !== undefined && body.valor !== null && body.valor !== '') {
      reg.set('total_value', Number(body.valor) || 0)
    }
    if (observacoes) reg.set('description', observacoes)

    // Quem criou: nome do vendedor que agendou. Fica gravado no registro para
    // que admin, outros vendedores e técnicos saibam com quem falar.
    const nomeCriador = e.auth.getString('name') || e.auth.email()
    reg.set('criado_por', userId)
    reg.set('criado_por_nome', nomeCriador)

    try {
      $app.save(reg)
    } catch (err) {
      return e.json(400, { error: 'Não foi possível criar a OS: ' + String(err) })
    }

    /**
     * A DATA QUE VALE É A DO BANCO, NÃO A PEDIDA.
     *
     * `$app.save()` passa pelo hook de modelo, que pode ter empurrado a OS para
     * o fim da fila. Devolver `data` (a pretendida) faria a tela dizer "agendada
     * para 16/12" quando o registro ficou em 22/12 — e o vendedor avisaria o
     * cliente do dia errado. Leio de volta o que ficou gravado.
     */
    let dataFinal = data
    let horaFinal = hora
    try {
      const salvo = $app.findRecordById('service_orders', reg.id)
      dataFinal = salvo.getString('scheduled_date') || data
      horaFinal = salvo.getString('scheduled_time') || hora
    } catch (_) {
      // sem leitura: fica a data pedida, que é o melhor palpite disponível
    }

    // Registra na negociação, quando veio de uma.
    if (body.negociacao_id) {
      try {
        const neg = $app.findRecordById('crm_negociacoes', String(body.negociacao_id))
        neg.set('os_id', reg.id)
        $app.save(neg)

        const colInter = $app.findCollectionByNameOrId('crm_interacoes')
        const inter = new Record(colInter)
        inter.set('negociacao_id', neg.id)
        inter.set('tipo', 'os')
        inter.set(
          'texto',
          'OS ' +
            numero +
            ' criada para ' +
            dataFinal +
            (horaFinal ? ' às ' + horaFinal : '') +
            '.',
        )
        inter.set('autor_id', userId)
        inter.set('autor_nome', e.auth.getString('name'))
        $app.save(inter)
      } catch (_) {
        // A OS já existe; falhar em marcar a negociação não desfaz o serviço.
      }
    }

    let aviso = ''
    if (dataFinal !== data) {
      aviso =
        'A data pedida (' + data + ') não estava livre na fila. A OS ficou em ' + dataFinal + '.'
    }
    if (avisoConflito) aviso = aviso ? aviso + ' ' + avisoConflito : avisoConflito

    return e.json(200, {
      ok: true,
      os: {
        id: reg.id,
        numero: numero,
        data: dataFinal,
        hora: horaFinal,
        data_pedida: data,
        status: 'open',
        cliente: cliente.getString('name'),
        equipamentos: nomesEquip,
        criado_por: nomeCriador,
        link: '/servicos/' + reg.id,
      },
      aviso_data: aviso,
      aviso_tecnico: tecnicoId
        ? ''
        : 'OS criada sem técnico: ela não aparece na lista de ninguém e não baixa estoque até alguém atribuir.',
    })
  },
  $apis.requireAuth(),
)
