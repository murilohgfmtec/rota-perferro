/// <reference path="../pb_data/types.d.ts" />

/**
 * CONSERTO INTERNO — regras, lista e avisos.
 *
 * Regra que vale é regra no servidor: a etapa decide quem vê o cartão, e
 * `concerto_finalizado`/`sem_concerto` são invisíveis para quem não é admin.
 *
 * MUDANÇA DE 16/12/2026 — O TÉCNICO ENTROU NO FUNIL.
 * Pedido do dono: "A OS de concerto também precisa ficar disponível os técnicos
 * e admin." Antes a rota devolvia vazio para quem não fosse admin ou vendedor, e
 * o técnico — que é justamente quem avalia a peça — não conseguia abrir a ordem
 * dele. Ele agora vê SÓ as ordens em que é o responsável, e continua sem ver as
 * etapas de encerramento (decisão administrativa).
 */

onRecordCreateRequest((e) => {
  const r = e.record
  if (!r.getString('numero')) {
    let maior = 0
    try {
      const todos = $app.findRecordsByFilter('consertos', 'id != ""', '', 2000, 0)
      for (let i = 0; i < todos.length; i++) {
        const n = parseInt(String(todos[i].getString('numero')).replace(/\D/g, ''), 10)
        if (!isNaN(n) && n > maior) maior = n
      }
    } catch (_) {}
    r.set('numero', 'C-' + String(maior + 1).padStart(4, '0'))
  }
  if (!r.getString('status')) r.set('status', 'em_avaliacao')
  if (!r.getString('entrada_em')) r.set('entrada_em', new Date().toISOString().slice(0, 10))
  if (e.auth) {
    if (!r.getString('criado_por')) r.set('criado_por', e.auth.id)
    if (!r.getString('criado_por_nome')) {
      r.set('criado_por_nome', e.auth.getString('name') || e.auth.email())
    }
    /**
     * TÉCNICO QUE ABRE FICA RESPONSÁVEL (16/12/2026).
     *
     * Ele recebe o aparelho na mão e abre a ordem ali mesmo. Sem isso a ordem
     * nasceria sem responsável, não apareceria na lista dele (que filtra por
     * `tecnico_id`) e ele acabaria de criar algo que não consegue enxergar.
     */
    if (e.auth.getString('role') === 'technician' && !r.getString('tecnico_id')) {
      r.set('tecnico_id', e.auth.id)
      r.set('tecnico_nome', e.auth.getString('name') || '')
    }
  }
  e.next()
}, 'consertos')

onRecordUpdate((e) => {
  const novo = e.record
  let anterior = null
  try {
    anterior = $app.findRecordById('consertos', novo.id)
  } catch (_) {
    anterior = null
  }

  const de = anterior ? anterior.getString('status') : ''
  const para = novo.getString('status')
  const mudou = de && para && de !== para

  if (mudou) {
    if (para === 'avaliacao_finalizada') {
      if (!(Number(novo.get('valor')) > 0)) {
        throw new BadRequestError(
          'Para finalizar a avaliação, informe o valor do conserto. É esse número que o vendedor envia ao cliente.',
        )
      }
      if (!novo.getString('avaliado_em')) {
        novo.set('avaliado_em', new Date().toISOString().slice(0, 10))
      }
    }
    if (para === 'pronto_retirada') {
      const diag = novo.getString('diagnostico') + novo.getString('servicos_realizados')
      if (!diag.trim()) {
        throw new BadRequestError(
          'Antes de marcar como pronto, descreva o problema e o serviço realizado. É o que o vendedor explica ao cliente.',
        )
      }
    }
    if (para === 'concerto_finalizado' && !novo.getString('entregue_em')) {
      novo.set('entregue_em', new Date().toISOString().slice(0, 10))
    }
    if (para === 'sem_concerto' && !novo.getString('motivo_sem_concerto').trim()) {
      throw new BadRequestError(
        'Informe o motivo de não ter conserto (peça inexistente, custo maior que o aparelho etc.).',
      )
    }
    $app
      .logger()
      .info('conserto mudou de etapa', 'numero', novo.getString('numero'), 'de', de, 'para', para)
  }

  if (!novo.getString('entrada_em')) {
    novo.set('entrada_em', new Date().toISOString().slice(0, 10))
  }
  e.next()
}, 'consertos')

/**
 * LISTA DO FUNIL — `GET /backend/v1/consertos/lista`
 *
 * Devolve tudo numa chamada, com cliente e técnico já resolvidos (o vendedor e o
 * técnico não leem `users`, então `expand` voltaria nulo).
 *
 * QUEM VÊ O QUÊ (16/12/2026):
 *   - admin    → tudo;
 *   - vendedor → as três etapas do fluxo dele;
 *   - técnico  → SÓ as ordens em que é o responsável, e sem as etapas finais.
 *
 * O filtro do técnico é aplicado AQUI, e não só na regra da coleção: esta rota
 * roda com privilégio de servidor, então ela precisa repetir a restrição. Regra
 * que existe só na coleção não protege caminho que não passa por ela.
 */
routerAdd(
  'GET',
  '/backend/v1/consertos/lista',
  (e) => {
    if (!e.auth?.id) return e.unauthorizedError('auth required')

    const papel = e.auth.getString('role')
    const ehAdmin = papel === 'admin'
    const ehVendedor = papel === 'sales'
    const ehTecnico = papel === 'technician'
    if (!ehAdmin && !ehVendedor && !ehTecnico) {
      return e.json(200, { itens: [], por_etapa: {}, etapas: [], pode: false })
    }

    /**
     * FILTRO POR EMPRESA (dono, 18/12/2026): "aplique o filtro em todas as telas".
     *
     * Mesmo critério das OS e do funil de vendas: a lista recorta, o documento
     * não. Abrir o conserto por link direto continua funcionando — quem está
     * com o aparelho na bancada não escolheu empresa para consultar.
     */
    const empresaQ = e.request.url.query().get('empresa') || ''

    let registros = []
    try {
      registros = $app.findRecordsByFilter('consertos', 'id != ""', '-id', 500, 0)
    } catch (_) {
      registros = []
    }

    const nomesCliente = {}
    const nomesTecnico = {}
    const itens = []
    const ocultas = ['concerto_finalizado', 'sem_concerto']
    const contaEtapa = {}
    for (let i = 0; i < registros.length; i++) {
      const r = registros[i]
      const st = r.getString('status') || 'em_avaliacao'

      // FILTRO POR EMPRESA (dono, 18/12/2026): "aplique o filtro em todas as telas".
      // Mesmo critério das OS e do funil de vendas.
      if (empresaQ && r.getString('empresa_id') !== empresaQ) continue

      // Etapas de encerramento: só admin.
      if (!ehAdmin && ocultas.indexOf(st) >= 0) continue

      // O técnico só enxerga o que está na mão dele.
      if (ehTecnico && !ehAdmin && r.getString('tecnico_id') !== e.auth.id) continue

      const clId = r.getString('client_id')
      const tcId = r.getString('tecnico_id')

      let cliente = r.getString('cliente_nome')
      if (!cliente && clId) {
        if (nomesCliente[clId] === undefined) {
          try {
            nomesCliente[clId] = $app.findRecordById('clients', clId).getString('name')
          } catch (_) {
            nomesCliente[clId] = ''
          }
        }
        cliente = nomesCliente[clId]
      }

      let tecnico = r.getString('tecnico_nome')
      if (!tecnico && tcId) {
        if (nomesTecnico[tcId] === undefined) {
          try {
            nomesTecnico[tcId] = $app.findRecordById('users', tcId).getString('name')
          } catch (_) {
            nomesTecnico[tcId] = ''
          }
        }
        tecnico = nomesTecnico[tcId]
      }

      contaEtapa[st] = (contaEtapa[st] || 0) + 1

      itens.push({
        id: r.id,
        numero: r.getString('numero'),
        status: st,
        /**
         * EMPRESA DO CONSERTO (18/12/2026).
         *
         * A tela de relatório precisa saber QUAL empresa emite o papel. Sem
         * este campo, o PDF de um conserto da GF sairia com o CNPJ da Perferro
         * — documento errado na mão do cliente. A lista já devolve o registro
         * pronto, então é aqui que o campo tem de sair.
         */
        empresa_id: r.getString('empresa_id'),
        cliente: cliente,
        cliente_telefone: r.getString('cliente_telefone'),
        equipamento: r.getString('equipamento'),
        marca_modelo: r.getString('marca_modelo'),
        numero_serie: r.getString('numero_serie'),
        problema_cliente: r.getString('problema_cliente'),
        relato_recebimento: r.getString('relato_recebimento'),
        diagnostico: r.getString('diagnostico'),
        servicos_realizados: r.getString('servicos_realizados'),
        pecas_utilizadas: r.getString('pecas_utilizadas'),
        valor: r.get('valor') || 0,
        motivo_sem_concerto: r.getString('motivo_sem_concerto'),
        tecnico: tecnico,
        tecnico_id: tcId,
        criado_por_nome: r.getString('criado_por_nome'),
        entrada_em: r.getString('entrada_em'),
        avaliado_em: r.getString('avaliado_em'),
        aprovado_em: r.getString('aprovado_em'),
        entregue_em: r.getString('entregue_em'),
        fotos_antes: r.getStringSlice('fotos_antes'),
        fotos_depois: r.getStringSlice('fotos_depois'),
      })
    }

    return e.json(200, {
      itens: itens,
      por_etapa: contaEtapa,
      pode: true,
      total: itens.length,
    })
  },
  $apis.requireAuth(),
)

/**
 * AVISOS — `GET /backend/v1/consertos/avisos`
 *
 * "Novo" = está na etapa que interessa ao papel E esta pessoa ainda não abriu.
 * A ciência vive em `conserto_ciencia`, uma linha por (pessoa, conserto, etapa)
 * — se fosse um campo no conserto, o primeiro que abrisse apagaria o aviso dos
 * outros.
 *
 * ETAPA DE INTERESSE POR PAPEL:
 *   - admin    → `em_avaliacao` (chegou aparelho na bancada);
 *   - vendedor → `avaliacao_finalizada` (orçamento pronto para enviar);
 *   - técnico  → `em_avaliacao`, mas só das ordens dele (tem peça para avaliar
 *                na mão dele). É o mesmo aviso do admin, com alcance menor.
 *
 * QUEM CRIOU NÃO É AVISADO DA PRÓPRIA ORDEM: contar como novidade o que a pessoa
 * mesma digitou faz o número inflar e, em duas semanas, ninguém confiar nele.
 */
routerAdd(
  'GET',
  '/backend/v1/consertos/avisos',
  (e) => {
    if (!e.auth?.id) return e.unauthorizedError('auth required')

    const papel = e.auth.getString('role')
    const ehAdmin = papel === 'admin'
    const ehVendedor = papel === 'sales'
    const ehTecnico = papel === 'technician'
    if (!ehAdmin && !ehVendedor && !ehTecnico) {
      return e.json(200, { total: 0, itens: [], papel: papel })
    }

    const etapaDeInteresse = ehVendedor ? 'avaliacao_finalizada' : 'em_avaliacao'

    /**
     * FILTRO POR EMPRESA NOS AVISOS (dono, 18/12/2026).
     *
     * A lista do funil já filtrava, mas o painel "aparelhos para avaliar" não:
     * trabalhando na GF MT, o aviso mostrava os consertos da Perferro e das duas
     * GF juntos. Medido no preview em 18/12 com um conserto em cada empresa: a
     * aba mostrava 1 e o aviso mostrava 3.
     */
    const empresaAviso = e.request.url.query().get('empresa') || ''

    const vistos = {}
    try {
      const ciencias = $app.findRecordsByFilter(
        'conserto_ciencia',
        'usuario_id = {:u} && etapa = {:e}',
        '',
        2000,
        0,
        { u: e.auth.id, e: etapaDeInteresse },
      )
      for (let i = 0; i < ciencias.length; i++) {
        vistos[ciencias[i].getString('conserto_id')] = true
      }
    } catch (_) {}

    let naEtapa = []
    try {
      naEtapa = $app.findRecordsByFilter('consertos', 'status = {:s}', '-id', 500, 0, {
        s: etapaDeInteresse,
      })
    } catch (_) {
      naEtapa = []
    }
    const novos = []
    for (let i = 0; i < naEtapa.length; i++) {
      const r = naEtapa[i]
      if (vistos[r.id]) continue
      // O técnico só é avisado do que é dele.
      if (ehTecnico && !ehAdmin && r.getString('tecnico_id') !== e.auth.id) continue

      // FILTRO POR EMPRESA (dono, 18/12/2026).
      if (empresaAviso && r.getString('empresa_id') !== empresaAviso) continue

      // Ninguém é avisado da ordem que ele mesmo criou.
      if (r.getString('criado_por') === e.auth.id) continue

      let cliente = r.getString('cliente_nome')
      if (!cliente) {
        const clId = r.getString('client_id')
        if (clId) {
          try {
            cliente = $app.findRecordById('clients', clId).getString('name')
          } catch (_) {}
        }
      }

      novos.push({
        id: r.id,
        numero: r.getString('numero'),
        equipamento: r.getString('equipamento'),
        cliente: cliente,
        valor: r.get('valor') || 0,
        entrada_em: r.getString('entrada_em'),
        avaliado_em: r.getString('avaliado_em'),
        etapa: etapaDeInteresse,
      })
    }

    // O que espera há mais tempo aparece primeiro: é a ordem que faz agir.
    novos.sort(function (a, b) {
      const da = a.entrada_em || ''
      const db = b.entrada_em || ''
      if (da !== db) return da < db ? -1 : 1
      return 0
    })

    return e.json(200, {
      papel: papel,
      etapa: etapaDeInteresse,
      total: novos.length,
      itens: novos,
    })
  },
  $apis.requireAuth(),
)

/**
 * MARCAR COMO VISTO — `POST /backend/v1/consertos/visto`
 * Idempotente: abrir duas vezes não dá erro nem conta duas vezes.
 */
routerAdd(
  'POST',
  '/backend/v1/consertos/visto',
  (e) => {
    if (!e.auth?.id) return e.unauthorizedError('auth required')

    const body = e.requestInfo().body || {}
    const consertoId = String(body.conserto_id || '')
    if (!consertoId) return e.json(400, { error: 'Informe o conserto.' })

    let reg = null
    try {
      reg = $app.findRecordById('consertos', consertoId)
    } catch (_) {
      return e.json(404, { error: 'Conserto não encontrado.' })
    }

    const etapa = String(body.etapa || reg.getString('status') || '')
    if (!etapa) return e.json(400, { error: 'Conserto sem etapa.' })

    try {
      const ja = $app.findFirstRecordByFilter(
        'conserto_ciencia',
        'usuario_id = {:u} && conserto_id = {:c} && etapa = {:e}',
        { u: e.auth.id, c: consertoId, e: etapa },
      )
      if (ja) return e.json(200, { ok: true, ja_estava: true })
    } catch (_) {}

    try {
      const col = $app.findCollectionByNameOrId('conserto_ciencia')
      const novo = new Record(col)
      novo.set('usuario_id', e.auth.id)
      novo.set('conserto_id', consertoId)
      novo.set('etapa', etapa)
      novo.set('visto_em', new Date().toISOString())
      $app.save(novo)
    } catch (err) {
      // Corrida entre duas abas pode dar unique violation: o objetivo foi
      // cumprido, então não é erro para quem chamou.
      return e.json(200, { ok: true, corrida: true })
    }

    return e.json(200, { ok: true })
  },
  $apis.requireAuth(),
)
