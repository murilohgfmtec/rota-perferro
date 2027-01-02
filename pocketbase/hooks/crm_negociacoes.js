/// <reference path="../pb_data/types.d.ts" />

/**
 * Negociações do funil (GET lista, POST cria, POST mover).
 *
 * Rotas em vez de acesso direto à coleção porque: resolve os nomes numa
 * consulta (sem N+1), mover etapa registra histórico, e ganhar/perder amarra
 * motivo + OS no servidor.
 *
 * TIPO DO NEGÓCIO (17/12/2026): o dono apontou "Alguns cards estão com revenda
 * mas são equipamentos fabricados. Um card está como não identificado."
 *  1. Eu deixei o PARCEIRO decidir o tipo — CP1500 e Exaustor, fabricados aqui,
 *     apareciam como revenda. Parceiro é QUEM compra, não O QUE se vende.
 *  2. Orçamento antigo sem `catalog_item_id` caía em "não identificado" em vez
 *     de ler a descrição do item.
 * REGRA: o catálogo manda; sem catálogo, classificaPorTexto lê a descrição;
 * o que sobra é `nao_identificado` — nunca um chute silencioso.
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

    const verTudo = role === 'admin' || e.auth.getBool('permissions', 'crm', 'view') === true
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
    /**
     * FILTRO POR EMPRESA (dono, 18/12/2026).
     *
     * Pedido: "mostrando apenas as OS, OP, negociações e vendas daquela empresa
     * sem mostrar das outras" e depois "aplique o filtro em todas as telas".
     *
     * Vem por parâmetro (`?empresa=`), e não do usuário logado, porque um
     * admin pode escolher a empresa no seletor — a escolha é da sessão, não do
     * cadastro. Sem o parâmetro, devolve tudo (compatível com o assistente e
     * com chamadas antigas).
     */
    const empresaQ = q.get('empresa') || ''
    if (empresaQ) {
      filtros.push('empresa_id = {:emp}')
      params.emp = empresaQ
    }
    const filtro = filtros.length ? filtros.join(' && ') : 'id != ""'
    let regs = []
    let falhaListagem = ''
    try {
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

    // Parceiro: o da negociação; sem ele, o do orçamento mais recente (leitura).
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
      const idsFaltando = []
      for (const k in revDoOrcamento) {
        const id = revDoOrcamento[k].id
        if (revendedores[id] === undefined) idsFaltando.push(id)
      }
      if (idsFaltando.length) resolver('crm_revendedores', idsFaltando, revendedores, 'nome')
    }

    /**
     * Classifica o item pelo texto quando não há vínculo com o catálogo.
     *
     * O orçamento antigo gravou só a descrição — e é ali que está escrito o que
     * foi vendido: "CP1500", "EX-01 50.000", "Visita técnica".
     *
     * A ORDEM IMPORTA: serviço primeiro, porque "MÃO DE OBRA TROCA DE BOMBA" é
     * serviço e não peça, e "INSTALAÇÃO DE EXAUSTOR" é serviço e não
     * equipamento. Devolve vazio quando não reconhece, e vazio vira "não
     * identificado" no cartão — nunca um chute silencioso.
     */
    // CRM inline: classificarPorTexto
    function classificarPorTexto(item) {
      const texto = String(item.descricao || item.modelo || item.descricao_completa || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim()

      if (
        /mao de obra|servico|visita|instalacao|manutencao|laudo|pmoc|relocacao|limpeza/.test(texto)
      ) {
        return 'service'
      }
      if (
        /^cp\s*-?\s*\d|cp1500|exaustor|^ex\s*-?\s*\d|climatizador|rack|\bequipamentos?\b/.test(
          texto,
        )
      ) {
        return 'product'
      }
      if (
        /bomba|inversor|correia|rolamento|placa evaporativa|motor|helice|cubo|eixo|cabo|polia|swing/.test(
          texto,
        )
      ) {
        return 'part'
      }
      return ''
    }
    // Fim CRM inline

    /**
     * Orçamento mais novo de cada negociação: total e contagem por natureza.
     * Uma consulta para o quadro inteiro, não uma por cartão.
     */
    const orcamentoDaNeg = {}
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
      const tiposCatalogo = {}
      for (let i = 0; i < propostas.length; i++) {
        const pr = propostas[i]
        const negId = pr.getString('negociacao_id')
        if (!negId) continue
        const versao = Number(pr.get('versao')) || 0
        const atual = orcamentoDaNeg[negId]
        if (!atual || versao >= atual.versao) {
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
                      try {
                        const ci = $app.findRecordById('catalog_items', catId)
                        tp = ci.getString('type') || ''
                      } catch (_) {
                        tp = ''
                      }
                      tiposCatalogo[catId] = tp
                    }
                  }
                  if (!tp) tp = classificarPorTexto(it)
                  if (tp === 'service') contaServ++
                  else if (tp === 'product') contaProd++
                  else if (tp === 'part') contaPeca++
                  else contaSemTipo++
                }
              }
            } catch (_) {}
          }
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
        /**
         * EMPRESA DA NEGOCIAÇÃO (18/12/2026).
         *
         * A tela do funil não tinha como filtrar porque a rota não devolvia
         * este campo — era o que faltava para "só as negociações da empresa
         * selecionada". Sem ele, o recorte teria de ser adivinhado pelo
         * cliente, e cliente não decide de quem é o negócio.
         */
        empresa_id: r.getString('empresa_id'),
        cliente: clientes[cid] || '',
        etapa_id: etd,
        etapa: etapas[etd] || '',
        responsavel_id: rid,
        responsavel: usuarios[rid] || '',
        valor: orcamentoDaNeg[r.id] ? orcamentoDaNeg[r.id].valor_total : 0,
        /**
         * TIPO DO NEGOCIO — O ITEM MANDA (17/12/2026).
         *
         * O parceiro NÃO decide o tipo: ele diz quem compra, não o que se
         * vende. "Revenda" só quando há apenas peças de terceiros e existe
         * parceiro no negócio.
         */
        tipo_negocio: (function () {
          const o = orcamentoDaNeg[r.id]
          const temParceiro = !!(
            r.getString('revendedor_id') ||
            (revDoOrcamento[r.id] && revDoOrcamento[r.id].id)
          )
          if (!o) return 'sem_orcamento'
          const s = o.conta_serv
          const p = o.conta_prod
          const pc = o.conta_peca
          if (s && p) return 'servico_equipamento'
          if (s && pc) return 'servico_peca'
          if (p && pc) return 'equipamento_peca'
          if (p) return 'equipamento'
          if (s) return 'servico'
          if (pc) return temParceiro ? 'revenda' : 'peca'
          return 'nao_identificado'
        })(),
        itens_servico: orcamentoDaNeg[r.id] ? orcamentoDaNeg[r.id].conta_serv : 0,
        itens_produto: orcamentoDaNeg[r.id] ? orcamentoDaNeg[r.id].conta_prod : 0,
        itens_peca: orcamentoDaNeg[r.id] ? orcamentoDaNeg[r.id].conta_peca : 0,
        proposta_numero: orcamentoDaNeg[r.id] ? orcamentoDaNeg[r.id].numero : '',
        status: r.getString('status') || 'aberta',
        tipo_servico: r.getString('tipo_servico'),
        descricao: r.getString('descricao'),
        previsao_fechamento: r.getString('previsao_fechamento'),
        ultima_interacao: r.getString('ultima_interacao'),
        os_id: r.getString('os_id'),
        pedido_bling: r.getString('pedido_bling'),
        motivo_perda_id: mid,
        motivo_perda: motivos[mid] || '',
        motivo_perda_texto: r.getString('motivo_perda_texto'),
        revendedor_id:
          r.getString('revendedor_id') || (revDoOrcamento[r.id] ? revDoOrcamento[r.id].id : ''),
        revendedor:
          revendedores[r.getString('revendedor_id')] ||
          (revDoOrcamento[r.id] ? revendedores[revDoOrcamento[r.id].id] || '' : ''),
        revendedor_do_orcamento: !r.getString('revendedor_id') && !!revDoOrcamento[r.id],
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
    let etapaId = String(body.etapa_id || '')
    if (etapaId && e.app.findRecordById('crm_etapas', etapaId).getBool('eh_ganho')) {
      return e.json(400, {
        error: 'Crie a negociação em uma etapa aberta e use o fechamento da venda.',
      })
    }
    if (!etapaId) {
      let primeira = null
      try {
        const achadas = $app.findRecordsByFilter(
          'crm_etapas',
          'ativo = true && eh_perdido = false && eh_ganho = false',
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
    /**
     * R-03 (19/12/2026): EMPRESA DA NEGOCIACAO.
     *
     * Este hook montava o registro sem `empresa_id`: a negociação criada pelo
     * funil nascia órfã e sumia da própria lista, que filtra por `?empresa=`.
     * O `beforeSend` do SDK não salva, porque ele só age em URL `/api/` e esta
     * rota é `/backend/v1/`.
     *
     * Ordem: `empresa_id` do corpo (a tela manda a empresa ativa); a empresa da
     * sessão quando o usuário só tem uma; e, sem nenhuma das duas, RECUSA —
     * gravar órfão é pior que pedir para escolher a empresa no seletor.
     */
    let empresaDaNeg = String(body.empresa_id || body.empresa || '').trim()
    if (!empresaDaNeg) {
      try {
        const quemCria = $app.findRecordById('users', userId)
        const listaEmp = quemCria.getStringSlice('empresas')
        if (listaEmp && listaEmp.length === 1) empresaDaNeg = String(listaEmp[0])
      } catch (_) {}
    }
    if (!empresaDaNeg) {
      return e.json(400, {
        error:
          'Escolha a empresa no seletor do topo antes de criar a negociação: sem empresa ela não aparece no funil.',
      })
    }
    try {
      $app.findRecordById('empresa', empresaDaNeg)
    } catch (_) {
      return e.json(400, { error: 'Empresa ' + empresaDaNeg + ' não encontrada.' })
    }
    reg.set('empresa_id', empresaDaNeg)

    const nomeCriador = e.auth.getString('name') || e.auth.email()
    reg.set('criado_por', userId)
    reg.set('criado_por_nome', nomeCriador)
    reg.set('ultima_interacao', new Date().toISOString())
    try {
      $app.save(reg)
    } catch (err) {
      return e.json(400, { error: 'Não foi possível criar: ' + String(err) })
    }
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
  'GET',
  '/backend/v1/crm/negociacoes/{id}/fechamento',
  (e) => {
    if (!e.auth?.id) return e.unauthorizedError('auth required')
    // CRM inline: podeFecharCrm, contextoFechamento, lerOrcamento
    function podeFecharCrm(auth, negociacao) {
      if (auth.getString('role') === 'admin') return true
      const empresas = auth.getStringSlice('empresas')
      const permissoes = JSON.parse(auth.getString('permissions') || 'null')
      return (
        (!empresas.length || empresas.includes(negociacao.getString('empresa_id'))) &&
        (negociacao.getString('responsavel_id') === auth.id || permissoes?.crm?.edit === true)
      )
    }

    function contextoFechamento(app, negociacao, itens) {
      const proposta = orcamentoAtual(app, negociacao)
      const equipamentoId = (vinculo) => vinculo.getString('equipment_id')
      const cliente = negociacao.getString('client_id')
      const equipamentos = cliente
        ? app
            .findRecordsByFilter('equipments', 'client_id = {:id}', 'name,id', 0, 0, {
              id: cliente,
            })
            .map((reg) => ({
              id: reg.id,
              nome: reg.getString('name'),
              codigo: reg.getString('code'),
            }))
        : []
      const disponiveis = new Set(equipamentos.map((equipamento) => equipamento.id))
      const selecionados = app
        .findRecordsByFilter('crm_negociacao_equipamentos', 'negociacao_id = {:id}', '', 0, 0, {
          id: negociacao.id,
        })
        .map(equipamentoId)
        .filter((id) => disponiveis.has(id))
      return {
        referencia_orcamento: proposta
          ? $security.sha256(
              JSON.stringify([
                proposta.id,
                proposta.getString('versao'),
                proposta.getString('updated') || proposta.getString('criado_em'),
                proposta.getString('itens'),
              ]),
            )
          : '',
        produtos: itens.flatMap((item, indice) =>
          item.instalavel ? [{ indice, nome: item.nome, quantidade: item.quantidade }] : [],
        ),
        tem_servico: itens.some((item) => item.tipo === 'service'),
        equipamentos,
        selecionados: [...new Set(selecionados)],
      }
    }

    function orcamentoAtual(app, negociacao) {
      const [proposta] = app.findRecordsByFilter(
        'crm_propostas',
        'negociacao_id = {:id}',
        '-versao,-criado_em',
        1,
        0,
        { id: negociacao.id },
      )
      return proposta
    }

    function lerOrcamento(app, negociacao) {
      const proposta = orcamentoAtual(app, negociacao)
      const bruto = proposta?.getString('itens')
      const itens = bruto ? JSON.parse(bruto) : []
      return (Array.isArray(itens) ? itens : []).map((linha) => {
        const item = linha || {}
        const catalogo = catalogoDoItem(app, item)
        const tipo = catalogo?.getString('type') || classificarPorTexto(item)
        return {
          catalogo: catalogo?.id || '',
          nome: String(
            item.descricao || catalogo?.getString('name') || item.modelo || 'Item sem nome',
          ),
          tipo,
          instalavel: tipo === 'product' && equipamentoInstalavel(catalogo, item),
          quantidade: Number(item.quantidade),
        }
      })
    }

    function catalogoDoItem(app, item) {
      if (item.catalog_item_id) {
        const regs = app.findRecordsByFilter('catalog_items', 'id = {:id}', '', 1, 0, {
          id: String(item.catalog_item_id),
        })
        if (regs.length) return regs[0]
      }
      const codigo = String(item.produto_codigo || item.codigo || '').trim()
      const nome = String(item.descricao || item.modelo || '').trim()
      if (!codigo && !nome) return null
      const regs = codigo
        ? app.findRecordsByFilter('catalog_items', 'code = {:valor}', '', 2, 0, { valor: codigo })
        : app.findRecordsByFilter('catalog_items', 'name = {:valor}', '', 2, 0, { valor: nome })
      return regs.length === 1 ? regs[0] : null
    }

    function classificarPorTexto(item) {
      const texto = String(item.descricao || item.modelo || item.descricao_completa || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim()

      if (
        /mao de obra|servico|visita|instalacao|manutencao|laudo|pmoc|relocacao|limpeza/.test(texto)
      ) {
        return 'service'
      }
      if (
        /^cp\s*-?\s*\d|cp1500|exaustor|^ex\s*-?\s*\d|climatizador|rack|\bequipamentos?\b/.test(
          texto,
        )
      ) {
        return 'product'
      }
      if (
        /bomba|inversor|correia|rolamento|placa evaporativa|motor|helice|cubo|eixo|cabo|polia|swing/.test(
          texto,
        )
      ) {
        return 'part'
      }
      return ''
    }

    function equipamentoInstalavel(catalogo, item) {
      const nome = catalogo?.getString('name') || item.descricao || item.modelo || ''
      const modelo = catalogo?.getString('model') || item.modelo || ''
      const codigo = catalogo?.getString('code') || item.produto_codigo || item.codigo || ''
      const normalizar = (valor) =>
        String(valor)
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .trim()
      const componente =
        /\b(?:filtro|motor|peca|kit|refil|placa|bomba|suporte|tampa|correia|acessorio|componente)\b/
      const nomeNormalizado = normalizar(nome)
      const descreveEquipamentoCompleto = /^(?:climatizador|exaustor|equipamento)\b/.test(
        nomeNormalizado,
      )
      if (
        componente.test(normalizar(codigo)) ||
        (componente.test(nomeNormalizado) && !descreveEquipamentoCompleto)
      ) {
        return false
      }
      const identificaModelo = (valor) => /(?:^|\b)(?:cp|ex)\s*-?\s*\d/i.test(String(valor))
      if (identificaModelo(codigo) || identificaModelo(modelo)) return true
      return (
        classificarPorTexto({ descricao: nome }) === 'product' ||
        classificarPorTexto({ descricao: modelo }) === 'product'
      )
    }
    // Fim CRM inline
    const id = e.request.pathValue('id')
    const [neg] = e.app.findRecordsByFilter('crm_negociacoes', 'id = {:id}', '', 1, 0, { id })
    if (!neg) return e.notFoundError('Negociação não encontrada.')
    if (!podeFecharCrm(e.auth, neg))
      return e.forbiddenError('Sem permissão para fechar esta negociação.')
    return e.json(200, contextoFechamento(e.app, neg, lerOrcamento(e.app, neg)))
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
    // CRM inline: podeFecharCrm
    function podeFecharCrm(auth, negociacao) {
      if (auth.getString('role') === 'admin') return true
      const empresas = auth.getStringSlice('empresas')
      const permissoes = JSON.parse(auth.getString('permissions') || 'null')
      return (
        (!empresas.length || empresas.includes(negociacao.getString('empresa_id'))) &&
        (negociacao.getString('responsavel_id') === auth.id || permissoes?.crm?.edit === true)
      )
    }
    // Fim CRM inline
    if (!podeFecharCrm(e.auth, neg))
      return e.forbiddenError('Sem permissão para mover esta negociação.')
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
      if (
        body.fechamento !== undefined &&
        (!body.fechamento || typeof body.fechamento !== 'object' || Array.isArray(body.fechamento))
      ) {
        return e.json(400, { error: 'Informe as decisões de fechamento em formato válido.' })
      }
      if (
        neg.getString('status') === 'ganha' &&
        neg.getString('fluxo_em') &&
        etapaAnteriorId === novaEtapaId
      ) {
        return e.json(200, {
          ok: true,
          etapa: { id: novaEtapaId, nome: etapa.getString('nome') },
          status: 'ganha',
        })
      }
      const fechamento = { ...body.fechamento }
      if (body.referencia_orcamento !== undefined)
        fechamento.referencia_orcamento = body.referencia_orcamento
      neg.set('fechamento_local', JSON.stringify(fechamento))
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
      return e.json(400, { error: err.message || 'Não foi possível mover: ' + String(err) })
    }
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

// A decisão vale tanto para o funil quanto para gravações feitas pelo assistente.
onRecordUpdate((e) => {
  const neg = e.record
  const anterior = neg.original()
  const etapaId = neg.getString('etapa_id')
  const entrouNaEtapaDeVenda =
    etapaId &&
    etapaId !== anterior.getString('etapa_id') &&
    e.app.findRecordById('crm_etapas', etapaId).getBool('eh_ganho')
  const virouVenda =
    anterior.getString('status') !== 'ganha' &&
    (neg.getString('status') === 'ganha' || entrouNaEtapaDeVenda)
  if (virouVenda) {
    // CRM inline: validarVenda
    function validarVenda(app, negociacao) {
      if (!negociacao.getString('empresa_id')) {
        throw new BadRequestError('Defina a empresa da negociação antes de concluir a venda.')
      }
      const [cliente] = app.findRecordsByFilter('clients', 'id = {:id}', '', 1, 0, {
        id: negociacao.getString('client_id'),
      })
      if (!cliente || !documentoValido(cliente.getString('document'))) {
        throw new BadRequestError(
          'Preencha um CPF ou CNPJ válido no cadastro do cliente antes de concluir a venda.',
        )
      }

      const itens = lerOrcamento(app, negociacao)
      if (!itens.length)
        throw new BadRequestError('Inclua os itens no orçamento antes de concluir a venda.')
      const demanda = new Map()
      for (const item of itens) {
        if (!['part', 'product', 'service'].includes(item.tipo)) {
          throw new BadRequestError(
            'Vincule o item “' +
              item.nome +
              '” ao catálogo para identificar se é produto, peça ou serviço.',
          )
        }
        if (!(item.quantidade > 0) || !Number.isFinite(item.quantidade)) {
          throw new BadRequestError(
            'Informe uma quantidade válida no orçamento para “' + item.nome + '”.',
          )
        }
        if (item.tipo === 'service' || item.instalavel) continue
        if (!item.catalogo) {
          throw new BadRequestError(
            'Vincule o item “' + item.nome + '” ao catálogo para conferir o estoque.',
          )
        }
        const atual = demanda.get(item.catalogo)
        if (atual) atual.quantidade += item.quantidade
        else demanda.set(item.catalogo, { ...item })
      }

      const faltas = []
      for (const [id, item] of demanda) {
        const estoque = app.findRecordsByFilter(
          'stock_items',
          'catalog_item_id = {:id} && stock_type = "team"',
          '',
          0,
          0,
          { id },
        )
        const saldo = estoque.reduce(
          (total, registro) => total + Number(registro.get('quantity') || 0),
          0,
        )
        if (saldo + 1e-9 < item.quantidade) {
          faltas.push(item.nome + ' (necessário ' + item.quantidade + ', disponível ' + saldo + ')')
        }
      }
      if (faltas.length)
        throw new BadRequestError('Estoque geral insuficiente: ' + faltas.join('; ') + '.')
    }

    function lerOrcamento(app, negociacao) {
      const proposta = orcamentoAtual(app, negociacao)
      const bruto = proposta?.getString('itens')
      const itens = bruto ? JSON.parse(bruto) : []
      return (Array.isArray(itens) ? itens : []).map((linha) => {
        const item = linha || {}
        const catalogo = catalogoDoItem(app, item)
        const tipo = catalogo?.getString('type') || classificarPorTexto(item)
        return {
          catalogo: catalogo?.id || '',
          nome: String(
            item.descricao || catalogo?.getString('name') || item.modelo || 'Item sem nome',
          ),
          tipo,
          instalavel: tipo === 'product' && equipamentoInstalavel(catalogo, item),
          quantidade: Number(item.quantidade),
        }
      })
    }

    function orcamentoAtual(app, negociacao) {
      const [proposta] = app.findRecordsByFilter(
        'crm_propostas',
        'negociacao_id = {:id}',
        '-versao,-criado_em',
        1,
        0,
        { id: negociacao.id },
      )
      return proposta
    }

    function catalogoDoItem(app, item) {
      if (item.catalog_item_id) {
        const regs = app.findRecordsByFilter('catalog_items', 'id = {:id}', '', 1, 0, {
          id: String(item.catalog_item_id),
        })
        if (regs.length) return regs[0]
      }
      const codigo = String(item.produto_codigo || item.codigo || '').trim()
      const nome = String(item.descricao || item.modelo || '').trim()
      if (!codigo && !nome) return null
      const regs = codigo
        ? app.findRecordsByFilter('catalog_items', 'code = {:valor}', '', 2, 0, { valor: codigo })
        : app.findRecordsByFilter('catalog_items', 'name = {:valor}', '', 2, 0, { valor: nome })
      return regs.length === 1 ? regs[0] : null
    }

    function classificarPorTexto(item) {
      const texto = String(item.descricao || item.modelo || item.descricao_completa || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim()

      if (
        /mao de obra|servico|visita|instalacao|manutencao|laudo|pmoc|relocacao|limpeza/.test(texto)
      ) {
        return 'service'
      }
      if (
        /^cp\s*-?\s*\d|cp1500|exaustor|^ex\s*-?\s*\d|climatizador|rack|\bequipamentos?\b/.test(
          texto,
        )
      ) {
        return 'product'
      }
      if (
        /bomba|inversor|correia|rolamento|placa evaporativa|motor|helice|cubo|eixo|cabo|polia|swing/.test(
          texto,
        )
      ) {
        return 'part'
      }
      return ''
    }

    function equipamentoInstalavel(catalogo, item) {
      const nome = catalogo?.getString('name') || item.descricao || item.modelo || ''
      const modelo = catalogo?.getString('model') || item.modelo || ''
      const codigo = catalogo?.getString('code') || item.produto_codigo || item.codigo || ''
      const normalizar = (valor) =>
        String(valor)
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .trim()
      const componente =
        /\b(?:filtro|motor|peca|kit|refil|placa|bomba|suporte|tampa|correia|acessorio|componente)\b/
      const nomeNormalizado = normalizar(nome)
      const descreveEquipamentoCompleto = /^(?:climatizador|exaustor|equipamento)\b/.test(
        nomeNormalizado,
      )
      if (
        componente.test(normalizar(codigo)) ||
        (componente.test(nomeNormalizado) && !descreveEquipamentoCompleto)
      ) {
        return false
      }
      const identificaModelo = (valor) => /(?:^|\b)(?:cp|ex)\s*-?\s*\d/i.test(String(valor))
      if (identificaModelo(codigo) || identificaModelo(modelo)) return true
      return (
        classificarPorTexto({ descricao: nome }) === 'product' ||
        classificarPorTexto({ descricao: modelo }) === 'product'
      )
    }

    function documentoValido(valor) {
      const documento = String(valor || '').replace(/\D/g, '')
      if (![11, 14].includes(documento.length) || /^(\d)\1+$/.test(documento)) return false

      function digito(base, pesos) {
        const resto = pesos.reduce((soma, peso, i) => soma + Number(base[i]) * peso, 0) % 11
        return resto < 2 ? 0 : 11 - resto
      }

      const cpf = documento.length === 11
      const base = documento.slice(0, -2)
      const pesos = cpf ? [10, 9, 8, 7, 6, 5, 4, 3, 2] : [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
      const primeiro = digito(base, pesos)
      const segundo = digito(base + primeiro, [cpf ? 11 : 6, ...pesos])
      return documento === base + primeiro + segundo
    }
    // Fim CRM inline
    validarVenda(e.app, neg)
    neg.set('status', 'ganha')
  }
  e.next()
}, 'crm_negociacoes')

onRecordCreate((e) => {
  const etapaId = e.record.getString('etapa_id')
  if (
    e.record.getString('status') === 'ganha' ||
    (etapaId && e.app.findRecordById('crm_etapas', etapaId).getBool('eh_ganho'))
  ) {
    throw new BadRequestError(
      'Crie a negociação em aberto e conclua a venda depois de cadastrar o orçamento.',
    )
  }
  e.next()
}, 'crm_negociacoes')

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
