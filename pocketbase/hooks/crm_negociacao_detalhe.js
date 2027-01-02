/// <reference path="../pb_data/types.d.ts" />

/**
 * Detalhe da negociação: o dossiê do negócio.
 *
 * É a tela onde o vendedor abre o cartão do funil e tem tudo em um lugar:
 * cliente, aparelhos envolvidos, histórico do que aconteceu, tarefas e o
 * botão que fecha o ciclo — criar a OS.
 *
 * Por que rota e não coleção direta: precisa resolver cliente, responsável,
 * etapa, motivo e equipamentos em uma consulta só, e as interações têm autor
 * gravado pelo servidor (nunca pelo corpo da requisição).
 *
 * Rotas:
 *   GET  /backend/v1/crm/negociacoes/{id}          — dossiê completo
 *   POST /backend/v1/crm/negociacoes/{id}/interacao — registra nota/ligação
 */

routerAdd(
  'GET',
  '/backend/v1/crm/negociacoes/{id}',
  (e) => {
    const userId = e.auth?.id
    if (!userId) return e.unauthorizedError('auth required')

    const id = e.request.pathValue('id')
    let neg = null
    try {
      neg = $app.findRecordById('crm_negociacoes', id)
    } catch (_) {
      return e.json(404, { error: 'Negociação não encontrada.' })
    }

    const role = e.auth.getString('role')
    const verTudo = role === 'admin' || e.auth.getBool('permissions', 'crm', 'view') === true
    const dono = neg.getString('responsavel_id') === userId
    if (!verTudo && !dono) {
      return e.forbiddenError('Você só vê as suas negociações.')
    }

    // ---------- nomes ----------
    function nome(colecao, rid, campo) {
      if (!rid) return ''
      try {
        return $app.findRecordById(colecao, rid).getString(campo)
      } catch (_) {
        return ''
      }
    }

    const clienteId = neg.getString('client_id')
    let cliente = { id: clienteId, nome: '', cidade: '', documento: '', telefone: '', email: '' }
    if (clienteId) {
      try {
        const c = $app.findRecordById('clients', clienteId)
        cliente = {
          id: c.id,
          nome: c.getString('name'),
          cidade: c.getString('city'),
          documento: c.getString('document'),
          telefone: c.getString('phone'),
          email: c.getString('email'),
        }
      } catch (_) {}
    }

    // ---------- equipamentos do cliente ----------
    // Mostra os aparelhos cadastrados para o vendedor escolher quais entram
    // no negócio. Não é relação obrigatória: muita venda é feita antes de
    // saber qual aparelho recebe o serviço.
    const equipamentos = []
    if (clienteId) {
      try {
        const lista = $app.findRecordsByFilter('equipments', 'client_id = {:c}', 'code', 60, 0, {
          c: clienteId,
        })
        for (let i = 0; i < lista.length; i++) {
          equipamentos.push({
            id: lista[i].id,
            code: lista[i].getString('code'),
            name: lista[i].getString('name'),
            type: lista[i].getString('type'),
            location_area: lista[i].getString('location_area'),
          })
        }
      } catch (_) {}
    }

    // ---------- histórico ----------
    // `-created` NÃO é aceito como sort nessas consultas do hook ("invalid
    // sort field") e o erro caía no catch: o histórico gravava mas a tela
    // mostrava vazio. Ordena em memória, que é barato para 100 linhas.
    const interacoes = []
    let falhaInteracoes = ''
    try {
      const regs = $app.findRecordsByFilter('crm_interacoes', 'negociacao_id = {:n}', '', 200, 0, {
        n: id,
      })
      for (let i = 0; i < regs.length; i++) {
        interacoes.push({
          id: regs[i].id,
          tipo: regs[i].getString('tipo'),
          texto: regs[i].getString('texto'),
          autor_nome: regs[i].getString('autor_nome'),
          // `created` é autodate e não sai legível aqui (getString vazio,
          // getDateTime também). Por isso a data é gravada num campo de texto
          // próprio no momento da criação — `quando`.
          when: regs[i].getString('quando'),
        })
      }
      // Mais recente primeiro.
      interacoes.sort(function (a, b) {
        return a.when < b.when ? 1 : a.when > b.when ? -1 : 0
      })
    } catch (err) {
      falhaInteracoes = String(err)
    }

    // ---------- tarefas da negociação ----------
    const tarefas = []
    try {
      const regs = $app.findRecordsByFilter('crm_tarefas', 'negociacao_id = {:n}', 'prazo', 50, 0, {
        n: id,
      })
      for (let i = 0; i < regs.length; i++) {
        tarefas.push({
          id: regs[i].id,
          titulo: regs[i].getString('titulo'),
          tipo: regs[i].getString('tipo'),
          prazo: regs[i].getString('prazo'),
          concluida: !!regs[i].getString('concluida_em'),
          criado_por_nome: regs[i].getString('criado_por_nome'),
        })
      }
    } catch (_) {}

    // ---------- OS e pedido ligados ----------
    let osLigada = null
    const osId = neg.getString('os_id')
    if (osId) {
      try {
        const o = $app.findRecordById('service_orders', osId)
        osLigada = {
          id: o.id,
          numero: o.getString('order_number'),
          data: o.getString('scheduled_date'),
          hora: o.getString('scheduled_time'),
          status: o.getString('status'),
        }
      } catch (_) {}
    }

    const etapaId = neg.getString('etapa_id')
    let etapa = {
      id: etapaId,
      nome: '',
      cor: '',
      dias_alerta: 0,
      eh_ganho: false,
      eh_perdido: false,
    }
    if (etapaId) {
      try {
        const et = $app.findRecordById('crm_etapas', etapaId)
        etapa = {
          id: et.id,
          nome: et.getString('nome'),
          cor: et.getString('cor'),
          dias_alerta: et.get('dias_alerta') || 0,
          eh_ganho: et.getBool('eh_ganho'),
          eh_perdido: et.getBool('eh_perdido'),
        }
      } catch (_) {}
    }

    const respId = neg.getString('responsavel_id')
    const motivoId = neg.getString('motivo_perda_id')

    // CRM inline: estadoPedidoBling
    function estadoPedidoBling(app, neg) {
      const numero = neg.getString('pedido_bling')
      const erro = neg.getString('pedido_bling_erro')
      if (numero) return { numero, erro: '', status: 'criado' }
      try {
        const envio = consultarEnvioBling(app, neg.id)
        if (envio) {
          const confirmado = envio.getString('bling_numero')
          if (confirmado) return { numero: confirmado, erro: '', status: 'criado' }
          const status = envio.getString('status')
          if (status === 'enviando' && Date.now() - Date.parse(envio.getString('criado_em')) < 120000) {
            return { numero: '', erro: '', status: 'envio' }
          }
          const indefinido = 'Confira a conta original do Bling pela referência ' + envio.getString('referencia') + ' antes de reenviar.'
          return { numero: '', erro: envio.getString('erro') || indefinido, status: status === 'erro' ? 'erro' : 'indeterminado' }
        }
      } catch (_) {}
      return { numero: '', erro, status: erro ? 'erro' : 'aguardando' }
    }

    function consultarEnvioBling(app, negociacaoId) {
      const [registro] = app.findRecordsByFilter(
        'bling_escritas', 'chave_envio_crm = {:chave}', '', 1, 0, { chave: chaveEnvioBling(negociacaoId) },
      )
      return registro || null
    }

    function chaveEnvioBling(negociacaoId) {
      return 'crm:venda:' + negociacaoId
    }
    // Fim CRM inline
    const pedido = estadoPedidoBling(e.app, neg)
    return e.json(200, {
      negociacao: {
        id: neg.id,
        titulo: neg.getString('titulo'),
        valor: neg.get('valor') || 0,
        status: neg.getString('status') || 'aberta',
        tipo_servico: neg.getString('tipo_servico'),
        contato_nome: neg.getString('contato_nome'),
        contato_telefone: neg.getString('contato_telefone'),
        descricao: neg.getString('descricao'),
        previsao_fechamento: neg.getString('previsao_fechamento'),
        ultima_interacao: neg.getString('ultima_interacao'),
        pedido_bling: pedido.numero,
        pedido_bling_erro: pedido.erro,
        pedido_bling_status: pedido.status,
        motivo_perda: motivoId ? nome('crm_motivos_perda', motivoId, 'nome') : '',
        motivo_perda_texto: neg.getString('motivo_perda_texto'),
        responsavel_id: respId,
        responsavel: nome('users', respId, 'name'),
        criado_por_nome: neg.getString('criado_por_nome'),
        created: neg.getString('created'),
        updated: neg.getString('updated'),
      },
      etapa: etapa,
      cliente: cliente,
      equipamentos: equipamentos,
      interacoes: interacoes,
      tarefas: tarefas,
      os: osLigada,
      aviso: falhaInteracoes ? 'Não foi possível carregar o histórico: ' + falhaInteracoes : '',
    })
  },
  $apis.requireAuth(),
)

routerAdd(
  'POST',
  '/backend/v1/crm/negociacoes/{id}/interacao',
  (e) => {
    const userId = e.auth?.id
    if (!userId) return e.unauthorizedError('auth required')

    const id = e.request.pathValue('id')
    const body = e.requestInfo().body || {}
    const texto = String(body.texto || '').trim()
    const tipo = String(body.tipo || 'nota')
    if (!texto) return e.json(400, { error: 'Escreva o que aconteceu.' })

    let neg = null
    try {
      neg = $app.findRecordById('crm_negociacoes', id)
    } catch (_) {
      return e.json(404, { error: 'Negociação não encontrada.' })
    }

    const role = e.auth.getString('role')
    const dono = neg.getString('responsavel_id') === userId
    const pode = role === 'admin' || dono || e.auth.getBool('permissions', 'crm', 'edit') === true
    if (!pode) return e.forbiddenError('Sem permissão nesta negociação.')

    // Autor SEMPRE do token, nunca do corpo: senão qualquer um assina no nome
    // de outro.
    const nomeAutor = e.auth.getString('name') || e.auth.email()

    const agora = new Date().toISOString()
    try {
      const col = $app.findCollectionByNameOrId('crm_interacoes')
      const reg = new Record(col)
      reg.set('negociacao_id', id)
      reg.set('tipo', tipo)
      reg.set('texto', texto)
      reg.set('autor_id', userId)
      reg.set('autor_nome', nomeAutor)
      // Data explícita: `created` é autodate e não sai legível no hook.
      reg.set('quando', agora)
      $app.save(reg)
    } catch (err) {
      return e.json(400, { error: 'Não foi possível registrar: ' + String(err) })
    }

    // Registrar interação renova o relógio do "esfriando".
    neg.set('ultima_interacao', agora)
    try {
      $app.save(neg)
    } catch (_) {}

    return e.json(200, { ok: true, autor: nomeAutor })
  },
  $apis.requireAuth(),
)
