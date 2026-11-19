/// <reference path="../pb_data/types.d.ts" />

/**
 * Tarefas do comercial.
 *
 * PEDIDO DO DONO (19/11/2026):
 *  1. a tarefa precisa mostrar QUEM criou, para admin, outros vendedores e
 *     técnicos saberem com quem falar;
 *  2. o ADMINISTRADOR pode criar tarefa para um vendedor (hoje só se criava
 *     para si mesmo, e o admin não tinha como distribuir trabalho).
 *
 * Por que uma rota, e não a coleção direta:
 *  - o `criado_por_nome` tem de vir do usuário logado, nunca do que o navegador
 *    manda. Se viesse do corpo da requisição, qualquer um "assinaria" a tarefa
 *    com o nome de outra pessoa;
 *  - o admin precisa criar em nome de terceiro, mas o vendedor NÃO, e essa
 *    distinção fica clara no servidor.
 *
 * Rotas:
 *   GET  /backend/v1/crm/tarefas?de=&ate=&responsavel=
 *   POST /backend/v1/crm/tarefas   { titulo, prazo, tipo, responsavel_id, ... }
 *   POST /backend/v1/crm/tarefas/{id}/concluir
 */

routerAdd(
  'GET',
  '/backend/v1/crm/tarefas',
  (e) => {
    const userId = e.auth?.id
    if (!userId) return e.unauthorizedError('auth required')

    const role = e.auth.getString('role')
    const q = e.request.url.query()
    const de = q.get('de') || ''
    const ate = q.get('ate') || ''
    const responsavelQ = q.get('responsavel') || ''

    const filtros = []
    const params = {}

    if (de) {
      filtros.push('prazo >= {:de}')
      params.de = de
    }
    if (ate) {
      filtros.push('prazo <= {:ate}')
      params.ate = ate + (ate.length === 10 ? ' 23:59' : '')
    }

    // QUEM VÊ O QUÊ — decisão do dono, 19/11/2026
    //
    // "as tarefas agendadas e as OS criadas precisam aparecer o vendedor que
    //  criou tanto para o administrador mas também para os outros vendedores e
    //  técnicos, para entrar em contato com o vendedor correto"
    //
    // Por isso a TAREFA é visível para toda a equipe comercial e técnica: ela
    // é o combinado de trabalho do dia, e esconder isso faz o time ligar para
    // a pessoa errada. O que continua restrito é a NEGOCIAÇÃO (valor, cliente,
    // proposta) — essa sim fica com o responsável.
    //
    // `responsavel` filtra por pessoa quando o usuário pede, mas não restringe
    // o direito de ver.
    const podeVerEquipe =
      role === 'admin' ||
      role === 'sales' ||
      role === 'technician' ||
      e.auth.getBool('permissions', 'crm', 'view') === true

    if (!podeVerEquipe) {
      filtros.push('responsavel_id = {:u}')
      params.u = userId
    } else if (responsavelQ) {
      filtros.push('responsavel_id = {:u}')
      params.u = responsavelQ
    }

    const filtro = filtros.length ? filtros.join(' && ') : ''

    let regs = []
    try {
      regs = $app.findRecordsByFilter('crm_tarefas', filtro, 'prazo', 300, 0, params)
    } catch (_) {
      regs = []
    }

    // Nomes de responsável resolvidos de uma vez.
    const nomes = {}
    const ids = []
    for (let i = 0; i < regs.length; i++) {
      const r = regs[i].getString('responsavel_id')
      if (r && nomes[r] === undefined) ids.push(r)
    }
    if (ids.length) {
      try {
        const f = ids
          .map(function (_, i) {
            return 'id = {:i' + i + '}'
          })
          .join(' || ')
        const p = {}
        for (let i = 0; i < ids.length; i++) p['i' + i] = ids[i]
        const us = $app.findRecordsByFilter('users', f, '', ids.length, 0, p)
        for (let i = 0; i < us.length; i++) nomes[us[i].id] = us[i].getString('name')
      } catch (_) {}
    }

    const lista = []
    for (let i = 0; i < regs.length; i++) {
      const t = regs[i]
      const rid = t.getString('responsavel_id')
      lista.push({
        id: t.id,
        titulo: t.getString('titulo'),
        tipo: t.getString('tipo'),
        prazo: t.getString('prazo'),
        concluida_em: t.getString('concluida_em'),
        concluida: !!t.getString('concluida_em'),
        negociacao_id: t.getString('negociacao_id'),
        client_id: t.getString('client_id'),
        observacoes: t.getString('observacoes'),
        responsavel_id: rid,
        responsavel: nomes[rid] || '',
        criado_por: t.getString('criado_por'),
        criado_por_nome: t.getString('criado_por_nome'),
      })
    }

    return e.json(200, { tarefas: lista, total: lista.length })
  },
  $apis.requireAuth(),
)

routerAdd(
  'POST',
  '/backend/v1/crm/tarefas',
  (e) => {
    const userId = e.auth?.id
    if (!userId) return e.unauthorizedError('auth required')

    const role = e.auth.getString('role')
    const body = e.requestInfo().body || {}

    const titulo = String(body.titulo || '').trim()
    const prazo = String(body.prazo || '').trim()
    if (!titulo) return e.json(400, { error: 'A tarefa precisa de um título.' })
    if (!prazo) return e.json(400, { error: 'A tarefa precisa de uma data.' })

    // Para quem é a tarefa.
    let responsavelId = String(body.responsavel_id || '').trim()

    const ehAdmin = role === 'admin'
    const podeCriarParaOutro = ehAdmin || e.auth.getBool('permissions', 'crm', 'edit') === true

    if (!responsavelId) {
      // Sem responsável informado: a tarefa é de quem criou.
      responsavelId = userId
    } else if (responsavelId !== userId && !podeCriarParaOutro) {
      return e.forbiddenError('Só o administrador pode criar tarefa para outra pessoa.')
    }

    // O responsável precisa existir e estar ativo.
    let alvo = null
    try {
      alvo = $app.findRecordById('users', responsavelId)
    } catch (_) {
      return e.json(400, { error: 'Responsável não encontrado.' })
    }
    if (!alvo.getBool('active')) {
      return e.json(400, { error: 'Esse usuário está desativado.' })
    }

    const col = $app.findCollectionByNameOrId('crm_tarefas')
    const reg = new Record(col)
    reg.set('titulo', titulo)
    reg.set('prazo', prazo)
    reg.set('responsavel_id', responsavelId)
    if (body.tipo) reg.set('tipo', String(body.tipo))
    if (body.negociacao_id) reg.set('negociacao_id', String(body.negociacao_id))
    if (body.client_id) reg.set('client_id', String(body.client_id))
    if (body.observacoes) reg.set('observacoes', String(body.observacoes))

    // Assinatura: SEMPRE do usuário logado, nunca do corpo da requisição.
    const nomeCriador = e.auth.getString('name') || e.auth.email()
    reg.set('criado_por', userId)
    reg.set('criado_por_nome', nomeCriador)

    try {
      $app.save(reg)
    } catch (err) {
      return e.json(400, { error: 'Não foi possível criar a tarefa: ' + String(err) })
    }

    return e.json(200, {
      ok: true,
      tarefa: {
        id: reg.id,
        titulo: titulo,
        prazo: prazo,
        responsavel_id: responsavelId,
        responsavel: alvo.getString('name'),
        criado_por_nome: nomeCriador,
      },
    })
  },
  $apis.requireAuth(),
)

routerAdd(
  'POST',
  '/backend/v1/crm/tarefas/{id}/concluir',
  (e) => {
    const userId = e.auth?.id
    if (!userId) return e.unauthorizedError('auth required')

    const id = e.request.pathValue('id')
    let tarefa = null
    try {
      tarefa = $app.findRecordById('crm_tarefas', id)
    } catch (_) {
      return e.json(404, { error: 'Tarefa não encontrada.' })
    }

    const role = e.auth.getString('role')
    const dono = tarefa.getString('responsavel_id') === userId
    const podeEditar =
      role === 'admin' || dono || e.auth.getBool('permissions', 'crm', 'edit') === true
    if (!podeEditar) return e.forbiddenError('Sem permissão para concluir esta tarefa.')

    // Concluir é idempotente: clicar duas vezes não muda o horário original.
    if (!tarefa.getString('concluida_em')) {
      tarefa.set('concluida_em', new Date().toISOString())
      try {
        $app.save(tarefa)
      } catch (err) {
        return e.json(400, { error: String(err) })
      }
    }

    return e.json(200, { ok: true, concluida_em: tarefa.getString('concluida_em') })
  },
  $apis.requireAuth(),
)
