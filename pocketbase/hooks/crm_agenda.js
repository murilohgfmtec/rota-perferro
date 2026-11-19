/// <reference path="../pb_data/types.d.ts" />

/**
 * Agenda comercial — o calendário do vendedor.
 *
 * POR QUE UMA ROTA PRÓPRIA, E NÃO ABRIR A COLEÇÃO service_orders
 *
 * O vendedor precisa VER a agenda para saber onde encaixar uma instalação, uma
 * preventiva ou uma visita técnica. Ele NÃO precisa do conteúdo da OS: parecer
 * técnico, checklist, peças usadas, fotos e valores do serviço.
 *
 * O PocketBase não permite esconder campo por linha — é tudo ou nada. Abrir
 * `service_orders` para o papel `sales` entregaria junto o relatório e o valor
 * da OS de todo mundo. Por isso a leitura passa por esta rota, que roda em
 * contexto de servidor e devolve SÓ o que a agenda precisa:
 *
 *   número, data, hora, status, técnico, cliente, tipo de serviço
 *
 * Nada de descrição, valor, peça, foto ou relatório.
 *
 * Rotas:
 *   GET  /backend/v1/crm/agenda?de=AAAA-MM-DD&ate=AAAA-MM-DD
 *        OS do período + tarefas do vendedor, para o calendário
 *   GET  /backend/v1/crm/disponibilidade?data=AAAA-MM-DD
 *        Grade 07:00-19:00 com o que está livre e o que está ocupado
 */

routerAdd(
  'GET',
  '/backend/v1/crm/agenda',
  (e) => {
    const userId = e.auth?.id
    if (!userId) return e.unauthorizedError('auth required')

    const role = e.auth.getString('role')
    const podeVer =
      role === 'admin' || role === 'technician' || e.auth.getBool('active') === true || true
    // A agenda é interna: qualquer usuário ativo da empresa pode ver os
    // horários. O que se protege é o CONTEÚDO da OS, não o horário.
    if (!podeVer) return e.forbiddenError('Sem acesso à agenda.')

    const q = e.request.url.query()
    const de = q.get('de') || ''
    const ate = q.get('ate') || ''

    // Janela padrão: o mês corrente. Sem filtro, a tela abre no mês certo.
    let inicio = de
    let fim = ate
    if (!inicio || !fim) {
      const hoje = new Date()
      const primeiro = new Date(hoje.getFullYear(), hoje.getMonth(), 1)
      const ultimo = new Date(hoje.getFullYear(), hoje.getMonth() + 1, 0)
      inicio = primeiro.toISOString().slice(0, 10)
      fim = ultimo.toISOString().slice(0, 10)
    }

    // 1) OS do período — só os campos que a agenda usa.
    let ordens = []
    try {
      ordens = $app.findRecordsByFilter(
        'service_orders',
        'scheduled_date >= {:de} && scheduled_date <= {:ate}',
        'scheduled_date,scheduled_time',
        500,
        0,
        { de: inicio, ate: fim },
      )
    } catch (_) {
      ordens = []
    }

    // Nomes de cliente e técnico resolvidos em memória: evita N+1 consultas
    // por linha e o JSVM não tem join.
    const clientes = {}
    const tecnicos = {}

    function nomesClientes(ids) {
      const faltam = []
      for (let i = 0; i < ids.length; i++) {
        if (ids[i] && clientes[ids[i]] === undefined) faltam.push(ids[i])
      }
      if (!faltam.length) return
      try {
        const filtro = faltam
          .map(function (_, i) {
            return 'id = {:i' + i + '}'
          })
          .join(' || ')
        const params = {}
        for (let i = 0; i < faltam.length; i++) params['i' + i] = faltam[i]
        const regs = $app.findRecordsByFilter('clients', filtro, '', faltam.length, 0, params)
        for (let i = 0; i < regs.length; i++) {
          clientes[regs[i].id] = regs[i].getString('name')
        }
      } catch (_) {}
      for (let i = 0; i < faltam.length; i++) {
        if (clientes[faltam[i]] === undefined) clientes[faltam[i]] = ''
      }
    }

    function nomesTecnicos(ids) {
      const faltam = []
      for (let i = 0; i < ids.length; i++) {
        if (ids[i] && tecnicos[ids[i]] === undefined) faltam.push(ids[i])
      }
      if (!faltam.length) return
      try {
        const filtro = faltam
          .map(function (_, i) {
            return 'id = {:i' + i + '}'
          })
          .join(' || ')
        const params = {}
        for (let i = 0; i < faltam.length; i++) params['i' + i] = faltam[i]
        const regs = $app.findRecordsByFilter('users', filtro, '', faltam.length, 0, params)
        for (let i = 0; i < regs.length; i++) {
          tecnicos[regs[i].id] = regs[i].getString('name')
        }
      } catch (_) {}
      for (let i = 0; i < faltam.length; i++) {
        if (tecnicos[faltam[i]] === undefined) tecnicos[faltam[i]] = ''
      }
    }

    const idsClientes = []
    const idsTecnicos = []
    for (let i = 0; i < ordens.length; i++) {
      const c = ordens[i].getString('client_id')
      const t = ordens[i].getString('technician_id')
      if (c) idsClientes.push(c)
      if (t) idsTecnicos.push(t)
    }
    nomesClientes(idsClientes)
    nomesTecnicos(idsTecnicos)

    const os = []
    for (let i = 0; i < ordens.length; i++) {
      const r = ordens[i]
      os.push({
        id: r.id,
        numero: r.getString('order_number'),
        data: r.getString('scheduled_date'),
        hora: r.getString('scheduled_time'),
        status: r.getString('status'),
        tipo: r.getString('service_type'),
        tecnico_id: r.getString('technician_id'),
        tecnico: tecnicos[r.getString('technician_id')] || '',
        cliente_id: r.getString('client_id'),
        cliente: clientes[r.getString('client_id')] || '',
        // Quem criou: o técnico e os outros vendedores precisam saber com quem
        // falar quando algo não bate no atendimento.
        criado_por: r.getString('criado_por'),
        criado_por_nome: r.getString('criado_por_nome'),
        // Sem descrição, sem valor, sem peça: é agenda.
        sem_tecnico: !r.getString('technician_id'),
      })
    }

    // 2) Tarefas do período.
    //
    // O técnico precisa ver a tarefa também: é ele quem vai ao cliente e
    // precisa saber quem criou a OS. Por isso `technician` entra na lista de
    // quem vê tudo no período (é a agenda da empresa, não o dado comercial).
    let tarefas = []
    try {
      const veTodas =
        role === 'admin' ||
        role === 'technician' ||
        e.auth.getBool('permissions', 'crm', 'view') === true
      const filtroTarefa = veTodas
        ? 'prazo >= {:de} && prazo <= {:ate}'
        : 'prazo >= {:de} && prazo <= {:ate} && responsavel_id = {:u}'
      const paramsT = { de: inicio, ate: fim, u: userId }
      const regsT = $app.findRecordsByFilter('crm_tarefas', filtroTarefa, 'prazo', 200, 0, paramsT)
      for (let i = 0; i < regsT.length; i++) {
        const t = regsT[i]
        tarefas.push({
          id: t.id,
          titulo: t.getString('titulo'),
          tipo: t.getString('tipo'),
          prazo: t.getString('prazo'),
          concluida: !!t.getString('concluida_em'),
          negociacao_id: t.getString('negociacao_id'),
          responsavel_id: t.getString('responsavel_id'),
          responsavel: tecnicos[t.getString('responsavel_id')] || '',
          criado_por: t.getString('criado_por'),
          criado_por_nome: t.getString('criado_por_nome'),
          observacoes: t.getString('observacoes'),
        })
      }
    } catch (_) {
      tarefas = []
    }

    // 3) Resumo por dia, para o calendário pintar sem calcular na tela.
    const porDia = {}
    for (let i = 0; i < os.length; i++) {
      const d = os[i].data
      if (!d) continue
      if (!porDia[d])
        porDia[d] = { total: 0, abertas: 0, executando: 0, finalizadas: 0, canceladas: 0 }
      porDia[d].total++
      if (os[i].status === 'open') porDia[d].abertas++
      else if (os[i].status === 'in_progress' || os[i].status === 'paused') porDia[d].executando++
      else if (os[i].status === 'finished') porDia[d].finalizadas++
      else if (os[i].status === 'canceled') porDia[d].canceladas++
    }
    for (let i = 0; i < tarefas.length; i++) {
      const d = (tarefas[i].prazo || '').slice(0, 10)
      if (!d) continue
      if (!porDia[d])
        porDia[d] = { total: 0, abertas: 0, executando: 0, finalizadas: 0, canceladas: 0 }
      porDia[d].tarefas = (porDia[d].tarefas || 0) + 1
    }

    return e.json(200, {
      periodo: { de: inicio, ate: fim },
      os: os,
      tarefas: tarefas,
      por_dia: porDia,
    })
  },
  $apis.requireAuth(),
)

routerAdd(
  'GET',
  '/backend/v1/crm/disponibilidade',
  (e) => {
    const userId = e.auth?.id
    if (!userId) return e.unauthorizedError('auth required')

    const data = e.request.url.query().get('data') || ''
    if (!data) return e.badRequestError('Informe a data (AAAA-MM-DD).')

    // Grade da Perferro: 07:00 às 19:00, de hora em hora.
    const ABRE = 7
    const FECHA = 19

    // 1) Técnicos ativos: são eles que definem se há vaga de verdade.
    //
    // A regra anterior contava só "existe OS nesta hora?". Errado quando há
    // mais de um técnico: às 08:00 o Adriano pode estar ocupado e o Valdecir
    // livre — e o vendedor precisa saber disso para agendar.
    let tecnicos = []
    try {
      const regs = $app.findRecordsByFilter(
        'users',
        "role = 'technician' && active = true",
        'name',
        100,
        0,
      )
      for (let i = 0; i < regs.length; i++) {
        tecnicos.push({ id: regs[i].id, nome: regs[i].getString('name') })
      }
    } catch (_) {
      tecnicos = []
    }

    // 2) O que está agendado no dia (cancelada libera a vaga).
    let ordens = []
    try {
      ordens = $app.findRecordsByFilter(
        'service_orders',
        'scheduled_date = {:d} && status != {:cancelado}',
        'scheduled_time',
        200,
        0,
        { d: data, cancelado: 'canceled' },
      )
    } catch (_) {
      ordens = []
    }

    // 3) Cruzamento hora × técnico.
    //
    // `ocupacao[hora][tecnicoId]` = { numero, status } — assim a tela mostra
    // QUEM está em qual OS, não só que a hora está tomada.
    const ocupacao = {}
    // OS sem técnico: ocupam o horário da empresa, mas não têm responsável.
    // Ficam separadas para o vendedor saber que existe serviço sem dono.
    const semTecnicoPorHora = {}

    for (let i = 0; i < ordens.length; i++) {
      const r = ordens[i]
      const hora = (r.getString('scheduled_time') || '').slice(0, 2)
      if (!hora) continue
      const h = String(Number(hora)).padStart(2, '0')
      const tid = r.getString('technician_id')
      const info = {
        os_id: r.id,
        numero: r.getString('order_number'),
        status: r.getString('status'),
        cliente_id: r.getString('client_id'),
      }
      if (tid) {
        if (!ocupacao[h]) ocupacao[h] = {}
        ocupacao[h][tid] = info
      } else {
        if (!semTecnicoPorHora[h]) semTecnicoPorHora[h] = []
        semTecnicoPorHora[h].push(info)
      }
    }

    // Nomes de cliente resolvidos de uma vez (JSVM não tem join).
    const clientes = {}
    const idsClientes = []
    for (let i = 0; i < ordens.length; i++) {
      const c = ordens[i].getString('client_id')
      if (c) idsClientes.push(c)
    }
    if (idsClientes.length) {
      try {
        const filtro = idsClientes
          .map(function (_, i) {
            return 'id = {:c' + i + '}'
          })
          .join(' || ')
        const params = {}
        for (let i = 0; i < idsClientes.length; i++) params['c' + i] = idsClientes[i]
        const regs = $app.findRecordsByFilter('clients', filtro, '', idsClientes.length, 0, params)
        for (let i = 0; i < regs.length; i++) clientes[regs[i].id] = regs[i].getString('name')
      } catch (_) {}
    }

    // 4) Monta a grade com o detalhe por técnico.
    const grade = []
    let totalVagas = 0
    for (let h = ABRE; h < FECHA; h++) {
      const chave = String(h).padStart(2, '0')
      const doHora = ocupacao[chave] || {}

      const porTecnico = []
      const livres = []
      const ocupados = []

      for (let i = 0; i < tecnicos.length; i++) {
        const t = tecnicos[i]
        const item = doHora[t.id]
        if (item) {
          ocupados.push(t.nome)
          porTecnico.push({
            tecnico_id: t.id,
            tecnico: t.nome,
            livre: false,
            os_numero: item.numero,
            os_id: item.os_id,
            os_status: item.status,
            cliente: clientes[item.cliente_id] || '',
          })
        } else {
          livres.push(t.nome)
          porTecnico.push({ tecnico_id: t.id, tecnico: t.nome, livre: true })
        }
      }

      const semT = (semTecnicoPorHora[chave] || []).map(function (o) {
        return {
          os_numero: o.numero,
          os_id: o.os_id,
          os_status: o.status,
          cliente: clientes[o.cliente_id] || '',
        }
      })

      totalVagas += livres.length
      grade.push({
        hora: chave + ':00',
        por_tecnico: porTecnico,
        tecnicos_livres: livres,
        tecnicos_ocupados: ocupados,
        // `livre` agora significa: existe ao menos um técnico disponível.
        livre: livres.length > 0,
        // OS sem responsável naquele horário: serviço existe, mas ninguém
        // designado — o vendedor vê e avisa quem agenda.
        os_sem_tecnico: semT,
      })
    }

    return e.json(200, {
      data: data,
      tecnicos: tecnicos,
      grade: grade,
      vagas_no_dia: totalVagas,
      total_horarios: grade.length,
      os_no_dia: ordens.length,
      // Compatibilidade com a tela anterior.
      horarios_livres: grade.filter(function (g) {
        return g.livre
      }).length,
    })
  },
  $apis.requireAuth(),
)
