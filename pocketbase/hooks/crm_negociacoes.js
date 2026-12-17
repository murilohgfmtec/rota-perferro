/// <reference path="../pb_data/types.d.ts" />

/**
 * Negociações do funil.
 *
 * Por que uma rota, em vez de o frontend falar direto com a coleção:
 *  1. o Kanban precisa de cliente, responsável e etapa resolvidos (nome) em
 *     uma consulta só — a coleção devolve IDs e o navegador faria N+1;
 *  2. mover de etapa precisa REGISTRAR no histórico da negociação. Se a tela
 *     atualizasse o campo direto, a mudança aconteceria sem rastro e ninguém
 *     saberia quando o negócio avançou — que é justamente o dado que o
 *     relatório usa;
 *  3. ganhar/perder precisa amarrar motivo (perda) e criar a OS (ganho) no
 *     mesmo lugar, no servidor.
 *
 * Rotas:
 *   GET  /backend/v1/crm/negociacoes?status=&etapa=&responsavel=&q=
 *   POST /backend/v1/crm/negociacoes            — cria
 *   POST /backend/v1/crm/negociacoes/{id}/mover — muda de etapa, com histórico
 */

routerAdd(
  'GET',
  '/backend/v1/crm/negociacoes',
  (e) => {
    const userId = e.auth?.id
    if (!userId) return e.unauthorizedError('auth required')

    const role = e.auth.getString('role')
    const q = e.request.url.query()
    const statusQ = q.get('status') || ''
    const etapaQ = q.get('etapa') || ''
    const responsavelQ = q.get('responsavel') || ''
    const busca = (q.get('q') || '').trim()

    // Toda lógica dentro do callback: o JSVM do PocketBase executa cada
    // callback em outro VM, então função declarada no topo do arquivo não é
    // visível aqui (ReferenceError em tempo de execução).
    const verTudo = role === 'admin' || e.auth.getBool('permissions', 'crm', 'view') === true
    // Vendedor vê as dele; quem não é do comercial não vê negociação.
    if (!verTudo && role !== 'sales' && role !== 'technician') {
      return e.forbiddenError('Sem acesso ao comercial.')
    }

    const filtros = []
    const params = {}
    if (statusQ) {
      filtros.push('status = {:st}')
      params.st = statusQ
    }
    if (etapaQ) {
      filtros.push('etapa_id = {:et}')
      params.et = etapaQ
    }
    if (responsavelQ) {
      filtros.push('responsavel_id = {:r}')
      params.r = responsavelQ
    }
    // Técnico não vê negociação (valor, proposta é do comercial). Só o nome
    // da OS interessa a ele, e isso vem pela agenda.
    if (role === 'technician' && !verTudo) {
      return e.json(200, { negociacoes: [], total: 0 })
    }
    if (!verTudo) {
      filtros.push('responsavel_id = {:u}')
      params.u = userId
    }
    if (busca) {
      filtros.push('titulo ~ {:q}')
      params.q = busca
    }

    // Filtro vazio NÃO é aceito: findRecordsByFilter falha e, com o erro
    // engolido, a lista voltava vazia mesmo com negociação criada. Por isso a
    // condição neutra `id != ""`.
    const filtro = filtros.length ? filtros.join(' && ') : 'id != ""'
    let regs = []
    let falhaListagem = ''
    try {
      // Nem `-created` nem `-updated` são aceitos como sort aqui ("invalid
      // sort field"): os campos de data automática ficam fora dessa resolução.
      // A ordenação usa `ultima_interacao`, que é texto ISO e sempre preenchido
      // na criação — ISO ordena alfabeticamente na ordem certa.
      regs = $app.findRecordsByFilter(
        'crm_negociacoes',
        filtro,
        '-ultima_interacao',
        300,
        0,
        params,
      )
    } catch (err) {
      falhaListagem = String(err)
      regs = []
    }
    if (falhaListagem) {
      return e.json(400, { error: 'Falha ao listar negociações: ' + falhaListagem })
    }

    // ---------- resolve nomes em bloco ----------
    const clientes = {}
    const usuarios = {}
    const etapas = {}
    const motivos = {}

    const idsCli = []
    const idsUsr = []
    const idsEt = []
    const idsMot = []
    const idsRev = []
    const revendedores = {}
    for (let i = 0; i < regs.length; i++) {
      const c = regs[i].getString('client_id')
      const u = regs[i].getString('responsavel_id')
      const et = regs[i].getString('etapa_id')
      const m = regs[i].getString('motivo_perda_id')
      const rv = regs[i].getString('revendedor_id')
      if (c && clientes[c] === undefined) idsCli.push(c)
      if (u && usuarios[u] === undefined) idsUsr.push(u)
      if (et && etapas[et] === undefined) idsEt.push(et)
      if (m && motivos[m] === undefined) idsMot.push(m)
      if (rv && revendedores[rv] === undefined) idsRev.push(rv)
    }

    function resolver(colecao, ids, destino, campo) {
      if (!ids.length) return
      try {
        const f = ids
          .map(function (_, i) {
            return 'id = {:i' + i + '}'
          })
          .join(' || ')
        const p = {}
        for (let i = 0; i < ids.length; i++) p['i' + i] = ids[i]
        const rs = $app.findRecordsByFilter(colecao, f, '', ids.length, 0, p)
        for (let i = 0; i < rs.length; i++) {
          destino[rs[i].id] = rs[i].getString(campo)
        }
      } catch (_) {}
      for (let i = 0; i < ids.length; i++) {
        if (destino[ids[i]] === undefined) destino[ids[i]] = ''
      }
    }
    resolver('clients', idsCli, clientes, 'name')
    resolver('users', idsUsr, usuarios, 'name')
    resolver('crm_etapas', idsEt, etapas, 'nome')
    resolver('crm_motivos_perda', idsMot, motivos, 'nome')
    resolver('crm_revendedores', idsRev, revendedores, 'nome')

    /**
     * REVENDEDOR VINDO DO ORÇAMENTO (pedido do dono, 07/12/2026).
     *
     * "Precisa mostrar o nome do revendedor quando tiver também junto com o
     * usuário que criou a negociação, para ajudar na visualização sem precisar
     * abrir o orçamento."
     *
     * O PROBLEMA REAL: o parceiro sempre foi guardado no ORÇAMENTO
     * (`crm_propostas.revendedor_id`). O campo da negociação nasceu hoje e as
     * negociações antigas estão com ele vazio — 6 delas têm parceiro no
     * orçamento e nenhuma no cartão. Registrar tudo de novo não é solução.
     *
     * AQUI: quando a negociação não tem parceiro próprio, o nome vem do
     * orçamento MAIS RECENTE dela. É leitura, não gravação — nada é reescrito,
     * e se o orçamento mudar o cartão acompanha.
     *
     * Prioridade: o campo da negociação manda (é a decisão atual). O orçamento
     * é o fallback para o histórico.
     */
    const revDoOrcamento = {}
    const negSemRev = []
    for (let i = 0; i < regs.length; i++) {
      if (!regs[i].getString('revendedor_id')) negSemRev.push(regs[i].id)
    }
    if (negSemRev.length) {
      try {
        const f = negSemRev
          .map(function (_, i) {
            return 'negociacao_id = {:n' + i + '}'
          })
          .join(' || ')
        const p = {}
        for (let i = 0; i < negSemRev.length; i++) p['n' + i] = negSemRev[i]
        // Sem sort por data automática (o JSVM recusa -created): ordena em
        // memória pela maior `versao`, que é o número do orçamento.
        const props = $app.findRecordsByFilter('crm_propostas', f, '', 500, 0, p)
        for (let i = 0; i < props.length; i++) {
          const negId = props[i].getString('negociacao_id')
          const revId = props[i].getString('revendedor_id')
          if (!negId || !revId) continue
          const versao = Number(props[i].get('versao')) || 0
          const atual = revDoOrcamento[negId]
          if (!atual || versao >= atual.versao) {
            revDoOrcamento[negId] = { id: revId, versao: versao }
          }
        }
      } catch (_) {}
      // Nomes dos parceiros que só apareceram por aqui.
      const idsFaltando = []
      for (const k in revDoOrcamento) {
        const id = revDoOrcamento[k].id
        if (revendedores[id] === undefined) idsFaltando.push(id)
      }
      if (idsFaltando.length) resolver('crm_revendedores', idsFaltando, revendedores, 'nome')
    }

    /**
     * DATA DO ORÇAMENTO E CONTATO — PARA O CARTÃO DO FUNIL (dono, 15/12/2026).
     *
     * O dono pediu que o cartão mostre "quantos dias passados depois de gerado
     * o orçamento". A data do orçamento mora em `crm_propostas`, não na
     * negociação (a negociação pode existir semanas antes de haver orçamento).
     * Sem trazer de cá, o cartão só teria a última interação — e um negócio de
     * 40 dias com interação de ontem apareceria como "1 dia".
     *
     * Aproveito a mesma leitura para o CONTATO (item 4 do pedido): o telefone
     * digitado no orçamento aparece no cartão sem abrir nada.
     *
     * Custou uma consulta extra para o quadro inteiro, não uma por cartão — o
     * funil é a tela mais aberta do dia e não pode ficar lenta.
     */
    const orcamentoDaNeg = {}
    /**
     * Tipo de cada item de catálogo, buscado em LOTE.
     *
     * O `type` mora em `catalog_items` (product/part/service) e é ele que diz
     * se o orçamento é venda de equipamento, serviço ou peça. Buscar por cartão
     * seria uma consulta por item; aqui é uma só para o quadro inteiro.
     */
    const tiposCatalogo = {}
    try {
      const todosIds = []
      for (let i = 0; i < regs.length; i++) todosIds.push(regs[i].id)
      const filtroOrc = todosIds
        .map(function (_, i) {
          return 'negociacao_id = {:o' + i + '}'
        })
        .join(' || ')
      const paramsOrc = {}
      for (let i = 0; i < todosIds.length; i++) paramsOrc['o' + i] = todosIds[i]
      const propostas = $app.findRecordsByFilter('crm_propostas', filtroOrc, '', 1000, 0, paramsOrc)
      for (let i = 0; i < propostas.length; i++) {
        const pr = propostas[i]
        const negId = pr.getString('negociacao_id')
        if (!negId) continue
        // Vale o orçamento mais novo: `versao` maior (o JSVM recusa -created).
        const versao = Number(pr.get('versao')) || 0
        const atual = orcamentoDaNeg[negId]
        if (!atual || versao >= atual.versao) {
          /**
           * VALOR DO CARD = TOTAL DO ORÇAMENTO, E TIPO VEM DOS ITENS
           * (dono, 17/12/2026).
           *
           * PEDIDO: "tire o campo de valor estimado, deixe os valores apenas no
           * orçamento e o valor mostrado no card deve ser o valor total do
           * orçamento junto com serviços, produtos e peças que foram adicionados.
           * Também mostrar no card qual tipo de negociação que é: só serviços,
           * revendas ou vendas de equipamentos (instalações)".
           *
           * O `valor` da negociação deixa de ser fonte de dinheiro — quem manda
           * agora é o total do ORÇAMENTO MAIS NOVO (`valor_total`, que já soma
           * todos os itens: produtos, serviços e peças). Negociação sem
           * orçamento fica com valor zero, porque ainda não há preço em lugar
           * nenhum. É exatamente o que o dono pediu: "valores apenas no
           * orçamento".
           *
           * O TIPO também sai dos ITENS, não de `tipo_servico`: aquele campo é
           * "preventiva/corretiva/laudo/peca", que é serviço de campo e não
           * distingue venda de equipamento nem revenda. O que descreve o negócio
           * é a mistura do que foi orçado:
           *   - só `service`            -> Serviços
           *   - só `product`            -> Venda de equipamentos
           *   - tem parceiro/revendedor -> Revenda (é o que o dono chama de
           *                                revenda: negócio que passa por parceiro)
           *   - tem `part` junto        -> Serviços + peças
           *   - mistura de serviço e produto -> Serviços + equipamentos
           * Os itens antigos não têm `catalog_item_id`, então o tipo do catálogo
           * não existe para eles: cai em "Não identificado", e não invento.
           */
          let totalOrc = Number(pr.get('valor_total')) || 0
          let contaServ = 0
          let contaProd = 0
          let contaPeca = 0
          let contaSemTipo = 0
          const itensCrus = pr.getString('itens')
          if (itensCrus) {
            try {
              const arr = JSON.parse(itensCrus)
              if (Array.isArray(arr)) {
                for (let k = 0; k < arr.length; k++) {
                  const it = arr[k] || {}
                  const catId = it.catalog_item_id || ''
                  let tp = ''
                  if (catId) {
                    const achou = tiposCatalogo[catId]
                    if (achou !== undefined) tp = achou
                    else {
                      // Não estava no lote: busca só este e guarda para os
                      // próximos cartões não repetirem a consulta.
                      try {
                        const ci = $app.findRecordById('catalog_items', catId)
                        tp = ci.getString('type') || ''
                      } catch (_) {
                        tp = ''
                      }
                      tiposCatalogo[catId] = tp
                    }
                  }
                  if (tp === 'service') contaServ++
                  else if (tp === 'product') contaProd++
                  else if (tp === 'part') contaPeca++
                  else contaSemTipo++
                }
              }
            } catch (_) {}
          }
          // O total pode vir zerado em orçamento antigo: recalcula dos itens
          // para o card não mostrar R$ 0,00 num negócio de R$ 26.000.
          if (!totalOrc && itensCrus) {
            try {
              const arr = JSON.parse(itensCrus)
              if (Array.isArray(arr)) {
                for (let k = 0; k < arr.length; k++) {
                  const it = arr[k] || {}
                  const q = Number(it.quantidade || 1)
                  const vu = Number(it.valor_unitario || it.valor || 0)
                  totalOrc += q * vu
                }
              }
            } catch (_) {}
          }

          orcamentoDaNeg[negId] = {
            versao: versao,
            criado_em: pr.getString('criado_em'),
            contato_nome: pr.getString('contato_nome'),
            contato_telefone: pr.getString('contato_telefone'),
            numero: pr.getString('numero'),
            valor_total: totalOrc,
            conta_serv: contaServ,
            conta_prod: contaProd,
            conta_peca: contaPeca,
            conta_sem_tipo: contaSemTipo,
          }
        }
      }
    } catch (_) {}

    const lista = []
    for (let i = 0; i < regs.length; i++) {
      const r = regs[i]
      const cid = r.getString('client_id')
      const rid = r.getString('responsavel_id')
      const etd = r.getString('etapa_id')
      const mid = r.getString('motivo_perda_id')
      lista.push({
        id: r.id,
        titulo: r.getString('titulo'),
        client_id: cid,
        cliente: clientes[cid] || '',
        etapa_id: etd,
        etapa: etapas[etd] || '',
        responsavel_id: rid,
        responsavel: usuarios[rid] || '',
        /**
         * VALOR DO CARD = TOTAL DO ORÇAMENTO (dono, 17/12/2026).
         *
         * Antes era `valor` da negociação, que agora nem existe mais no
         * formulário. Quem manda é o total do orçamento mais novo, que já soma
         * produtos, serviços e peças. Sem orçamento não há preço: zero.
         */
        valor: orcamentoDaNeg[r.id] ? orcamentoDaNeg[r.id].valor_total : 0,
        /** Qual negócio é este: serviços, venda de equipamentos ou revenda. */
        tipo_negocio: (function () {
          const o = orcamentoDaNeg[r.id]
          const temParceiro = !!(
            r.getString('revendedor_id') ||
            (revDoOrcamento[r.id] && revDoOrcamento[r.id].id)
          )
          if (!o) return temParceiro ? 'revenda' : 'sem_orcamento'
          const s = o.conta_serv
          const p = o.conta_prod
          const pc = o.conta_peca
          /**
           * REVENDA MANDA: se há parceiro no negócio, ele é revenda mesmo que
           * o item seja serviço — é assim que o dono fala ("revendas").
           */
          if (temParceiro) return 'revenda'
          if (s && p) return 'servico_equipamento'
          if (s && pc) return 'servico_peca'
          if (p && pc) return 'equipamento_peca'
          if (p) return 'equipamento'
          if (pc) return 'peca'
          if (s) return 'servico'
          // Itens sem catálogo (orçamento antigo): não invento o tipo.
          return 'nao_identificado'
        })(),
        /** Quantos itens de cada natureza, para o card detalhar se quiser. */
        itens_servico: orcamentoDaNeg[r.id] ? orcamentoDaNeg[r.id].conta_serv : 0,
        itens_produto: orcamentoDaNeg[r.id] ? orcamentoDaNeg[r.id].conta_prod : 0,
        itens_peca: orcamentoDaNeg[r.id] ? orcamentoDaNeg[r.id].conta_peca : 0,
        proposta_numero: orcamentoDaNeg[r.id] ? orcamentoDaNeg[r.id].numero : '',
        status: r.getString('status') || 'aberta',
        tipo_servico: r.getString('tipo_servico'),
        contato_nome: r.getString('contato_nome'),
        contato_telefone: r.getString('contato_telefone'),
        descricao: r.getString('descricao'),
        previsao_fechamento: r.getString('previsao_fechamento'),
        ultima_interacao: r.getString('ultima_interacao'),
        os_id: r.getString('os_id'),
        pedido_bling: r.getString('pedido_bling'),
        motivo_perda_id: mid,
        motivo_perda: motivos[mid] || '',
        motivo_perda_texto: r.getString('motivo_perda_texto'),
        // Parceiro: o da negociação manda; sem ele, o do orçamento mais
        // recente (histórico anterior a 07/12/2026).
        revendedor_id:
          r.getString('revendedor_id') || (revDoOrcamento[r.id] ? revDoOrcamento[r.id].id : ''),
        revendedor:
          revendedores[r.getString('revendedor_id')] ||
          (revDoOrcamento[r.id] ? revendedores[revDoOrcamento[r.id].id] || '' : ''),
        /** true quando o nome veio do orçamento, não da negociação. */
        revendedor_do_orcamento: !r.getString('revendedor_id') && !!revDoOrcamento[r.id],
        // Data de criação do orçamento e contato digitado nele (15/12/2026).
        proposta_criada_em: orcamentoDaNeg[r.id] ? orcamentoDaNeg[r.id].criado_em : '',
        contato_nome:
          r.getString('contato_nome') ||
          (orcamentoDaNeg[r.id] ? orcamentoDaNeg[r.id].contato_nome : ''),
        contato_telefone:
          r.getString('contato_telefone') ||
          (orcamentoDaNeg[r.id] ? orcamentoDaNeg[r.id].contato_telefone : ''),
        criado_por_nome: r.getString('criado_por_nome'),
        created: r.getString('created'),
        updated: r.getString('updated'),
      })
    }

    return e.json(200, { negociacoes: lista, total: lista.length })
  },
  $apis.requireAuth(),
)

routerAdd(
  'POST',
  '/backend/v1/crm/negociacoes',
  (e) => {
    const userId = e.auth?.id
    if (!userId) return e.unauthorizedError('auth required')

    const role = e.auth.getString('role')
    const podeCriar =
      role === 'admin' ||
      role === 'sales' ||
      e.auth.getBool('permissions', 'crm', 'create') === true
    if (!podeCriar) return e.forbiddenError('Seu perfil não cria negociação.')

    const body = e.requestInfo().body || {}
    const titulo = String(body.titulo || '').trim()
    const clienteId = String(body.client_id || '')
    if (!titulo) return e.json(400, { error: 'A negociação precisa de um título.' })
    if (!clienteId) return e.json(400, { error: 'Escolha o cliente.' })

    try {
      $app.findRecordById('clients', clienteId)
    } catch (_) {
      return e.json(400, { error: 'Cliente não encontrado.' })
    }

    // Etapa inicial: a primeira do funil, se não vier informada.
    //
    // Usa findRecordsByFilter com sort+limit em vez de findFirstRecordByFilter:
    // a assinatura do "first" com parâmetros não aceita a ordenação do jeito
    // esperado e a consulta voltava vazia (o erro era engolido pelo catch e
    // aparecia como "funil sem etapas", escondendo a causa).
    let etapaId = String(body.etapa_id || '')
    if (!etapaId) {
      let primeira = null
      try {
        const achadas = $app.findRecordsByFilter(
          'crm_etapas',
          'ativo = true && eh_perdido = false',
          'ordem',
          1,
          0,
        )
        if (achadas.length) primeira = achadas[0]
      } catch (_) {
        primeira = null
      }
      if (!primeira) {
        return e.json(400, {
          error:
            'O funil não tem etapas configuradas. Cadastre as etapas em Configurações do comercial.',
        })
      }
      etapaId = primeira.id
    }

    // Responsável: quem cria, salvo se admin indicar outro.
    let responsavelId = String(body.responsavel_id || '') || userId
    const podeAtribuir = role === 'admin' || e.auth.getBool('permissions', 'crm', 'edit') === true
    if (responsavelId !== userId && !podeAtribuir) {
      return e.forbiddenError('Só o administrador atribui negociação a outra pessoa.')
    }
    try {
      $app.findRecordById('users', responsavelId)
    } catch (_) {
      return e.json(400, { error: 'Responsável não encontrado.' })
    }

    const col = $app.findCollectionByNameOrId('crm_negociacoes')
    const reg = new Record(col)
    reg.set('titulo', titulo)
    reg.set('client_id', clienteId)
    reg.set('etapa_id', etapaId)
    reg.set('status', 'aberta')
    reg.set('responsavel_id', responsavelId)
    // Valor: número, nunca negativo.
    //
    // ACHADO PELO TESTE ADVERSÁRIO (19/11/2026): valor -500 era aceito e
    // gravado como null (o `Number(x) || 0` engolia o negativo), então a
    // negociação aparecia com valor vazio sem ninguém entender por quê.
    // Negociação com valor negativo derruba qualquer relatório de previsão.
    if (body.valor !== undefined && body.valor !== '' && body.valor !== null) {
      const v = Number(body.valor)
      if (isNaN(v) || v < 0) {
        return e.json(400, {
          error: 'O valor estimado não pode ser negativo. Recebi: ' + body.valor,
        })
      }
      if (v > 100000000) {
        return e.json(400, {
          error: 'Valor acima de R$ 100 milhões. Confira o número digitado.',
        })
      }
      reg.set('valor', v)
    }
    /**
     * REVENDEDOR (07/12/2026): pedido do dono, escolher o parceiro já no funil.
     *
     * Valida se existe e está ativo: negociação apontando para registro
     * apagado apareceria vazia no cartão e o relatório perderia o parceiro.
     * Vazio é permitido e significa venda direta.
     */
    if (body.revendedor_id !== undefined) {
      const revId = String(body.revendedor_id || '').trim()
      if (revId) {
        let rev = null
        try {
          rev = $app.findRecordById('crm_revendedores', revId)
        } catch (_) {
          return e.json(400, { error: 'Revendedor não encontrado.' })
        }
        if (rev && rev.getBool('ativo') === false) {
          return e.json(400, { error: 'Este revendedor está inativo no cadastro.' })
        }
        reg.set('revendedor_id', revId)
      }
    }

    if (body.tipo_servico) reg.set('tipo_servico', String(body.tipo_servico))
    if (body.origem_id) reg.set('origem_id', String(body.origem_id))
    if (body.contato_nome) reg.set('contato_nome', String(body.contato_nome))
    if (body.contato_telefone) reg.set('contato_telefone', String(body.contato_telefone))
    if (body.descricao) reg.set('descricao', String(body.descricao))
    if (body.previsao_fechamento) {
      reg.set('previsao_fechamento', String(body.previsao_fechamento))
    }
    const nomeCriador = e.auth.getString('name') || e.auth.email()
    reg.set('criado_por', userId)
    reg.set('criado_por_nome', nomeCriador)
    reg.set('ultima_interacao', new Date().toISOString())

    try {
      $app.save(reg)
    } catch (err) {
      return e.json(400, { error: 'Não foi possível criar: ' + String(err) })
    }

    // Histórico: a criação também é um fato que precisa ficar registrado.
    try {
      const colI = $app.findCollectionByNameOrId('crm_interacoes')
      const inter = new Record(colI)
      inter.set('negociacao_id', reg.id)
      inter.set('tipo', 'nota')
      inter.set('texto', 'Negociação criada por ' + nomeCriador + '.')
      inter.set('autor_id', userId)
      inter.set('autor_nome', nomeCriador)
      inter.set('quando', new Date().toISOString())
      $app.save(inter)
    } catch (_) {}

    return e.json(200, {
      ok: true,
      negociacao: { id: reg.id, titulo: titulo, etapa_id: etapaId },
    })
  },
  $apis.requireAuth(),
)

routerAdd(
  'POST',
  '/backend/v1/crm/negociacoes/{id}/mover',
  (e) => {
    const userId = e.auth?.id
    if (!userId) return e.unauthorizedError('auth required')

    const id = e.request.pathValue('id')
    const body = e.requestInfo().body || {}
    const novaEtapaId = String(body.etapa_id || '')
    if (!novaEtapaId) return e.json(400, { error: 'Informe a etapa de destino.' })

    let neg = null
    try {
      neg = $app.findRecordById('crm_negociacoes', id)
    } catch (_) {
      return e.json(404, { error: 'Negociação não encontrada.' })
    }

    const role = e.auth.getString('role')
    const dono = neg.getString('responsavel_id') === userId
    const podeMover =
      role === 'admin' || dono || e.auth.getBool('permissions', 'crm', 'edit') === true
    if (!podeMover) return e.forbiddenError('Sem permissão para mover esta negociação.')

    let etapa = null
    try {
      etapa = $app.findRecordById('crm_etapas', novaEtapaId)
    } catch (_) {
      return e.json(400, { error: 'Etapa não encontrada.' })
    }

    const etapaAnteriorId = neg.getString('etapa_id')
    let etapaAnterior = ''
    if (etapaAnteriorId) {
      try {
        etapaAnterior = $app.findRecordById('crm_etapas', etapaAnteriorId).getString('nome')
      } catch (_) {}
    }

    const ehPerdido = etapa.getBool('eh_perdido')
    const ehGanho = etapa.getBool('eh_ganho')

    // Perder EXIGE motivo. Sem isso o relatório de motivos de perda não
    // funciona, e é justamente ele que mostra por que a empresa perde venda.
    if (
      ehPerdido &&
      !String(body.motivo_perda_id || '').trim() &&
      !String(body.motivo_perda_texto || '').trim()
    ) {
      return e.json(400, {
        error: 'Para marcar como perdida, informe o motivo.',
        exige_motivo: true,
      })
    }

    neg.set('etapa_id', novaEtapaId)
    neg.set('ultima_interacao', new Date().toISOString())
    if (ehGanho) {
      neg.set('status', 'ganha')
    } else if (ehPerdido) {
      neg.set('status', 'perdida')
      if (body.motivo_perda_id) neg.set('motivo_perda_id', String(body.motivo_perda_id))
      if (body.motivo_perda_texto) {
        neg.set('motivo_perda_texto', String(body.motivo_perda_texto))
      }
    } else {
      neg.set('status', 'aberta')
    }

    try {
      $app.save(neg)
    } catch (err) {
      return e.json(400, { error: 'Não foi possível mover: ' + String(err) })
    }

    // Histórico da mudança de etapa.
    const nomeAutor = e.auth.getString('name') || e.auth.email()
    try {
      const colI = $app.findCollectionByNameOrId('crm_interacoes')
      const inter = new Record(colI)
      inter.set('negociacao_id', neg.id)
      inter.set('tipo', 'etapa')
      inter.set('texto', 'Etapa: ' + (etapaAnterior || '—') + ' → ' + etapa.getString('nome'))
      inter.set('autor_id', userId)
      inter.set('autor_nome', nomeAutor)
      inter.set('quando', new Date().toISOString())
      $app.save(inter)
    } catch (_) {}

    return e.json(200, {
      ok: true,
      etapa: { id: novaEtapaId, nome: etapa.getString('nome') },
      status: neg.getString('status'),
    })
  },
  $apis.requireAuth(),
)

routerAdd(
  'GET',
  '/backend/v1/crm/etapas',
  (e) => {
    const userId = e.auth?.id
    if (!userId) return e.unauthorizedError('auth required')

    let regs = []
    try {
      regs = $app.findRecordsByFilter('crm_etapas', 'ativo = true', 'ordem', 50, 0)
    } catch (_) {
      regs = []
    }
    const lista = []
    for (let i = 0; i < regs.length; i++) {
      const r = regs[i]
      lista.push({
        id: r.id,
        nome: r.getString('nome'),
        ordem: r.get('ordem') || 0,
        cor: r.getString('cor'),
        probabilidade: r.get('probabilidade') || 0,
        dias_alerta: r.get('dias_alerta') || 0,
        eh_ganho: r.getBool('eh_ganho'),
        eh_perdido: r.getBool('eh_perdido'),
        descricao: r.getString('descricao'),
      })
    }
    return e.json(200, { etapas: lista })
  },
  $apis.requireAuth(),
)

routerAdd(
  'GET',
  '/backend/v1/crm/motivos-perda',
  (e) => {
    const userId = e.auth?.id
    if (!userId) return e.unauthorizedError('auth required')
    let regs = []
    try {
      regs = $app.findRecordsByFilter('crm_motivos_perda', 'ativo = true', 'nome', 50, 0)
    } catch (_) {
      regs = []
    }
    const lista = []
    for (let i = 0; i < regs.length; i++) {
      lista.push({ id: regs[i].id, nome: regs[i].getString('nome') })
    }
    return e.json(200, { motivos: lista })
  },
  $apis.requireAuth(),
)
