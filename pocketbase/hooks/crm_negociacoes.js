/// <reference path="../pb_data/types.d.ts" />

/**
 * Negociações do funil. Rota, e não acesso direto à coleção, porque: resolve os
 * nomes numa consulta (sem N+1), mover etapa registra histórico, e ganhar/perder
 * amarra motivo + OS no servidor.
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

    // Toda lógica dentro do callback: o JSVM executa cada callback em outro VM.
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

    // Filtro vazio faz findRecordsByFilter falhar em silêncio: condição neutra.
    const filtro = filtros.length ? filtros.join(' && ') : 'id != ""'
    let regs = []
    let falhaListagem = ''
    try {
      // `-created`/`-updated` não são sort válido aqui; `ultima_interacao` é ISO.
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
     * REVENDEDOR VINDO DO ORÇAMENTO (dono, 07/12/2026).
     *
     * O parceiro sempre morou no ORÇAMENTO; o campo da negociação nasceu depois
     * e as antigas estão vazias. Aqui, sem parceiro próprio, o nome vem do
     * orçamento mais recente. Leitura, não gravação: se o orçamento mudar, o
     * cartão acompanha.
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
     * CLASSIFICA O ITEM PELO TEXTO, quando não há vínculo com o catálogo.
     *
     * O orçamento antigo gravou só a descrição — e é ali que está escrito o que
     * foi vendido: "CP1500", "EX-01 50.000", "Visita técnica".
     *
     * A ORDEM IMPORTA: serviço primeiro, porque "MÃO DE OBRA TROCA DE BOMBA" é
     * serviço e não peça, e "INSTALAÇÃO DE EXAUSTOR" é serviço e não
     * equipamento. Devolve vazio quando não reconhece — vazio vira "não
     * identificado" no cartão, nunca um chute silencioso.
     */
    function classificarPorTexto(item) {
      const texto = String(
        (item && (item.descricao || item.modelo || item.descricao_completa)) || '',
      )
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim()
      if (!texto) return ''
      // 1) SERVIÇO — mão de obra, visita, instalação, manutenção, laudo
      if (
        texto.indexOf('mao de obra') >= 0 ||
        texto.indexOf('servico') >= 0 ||
        texto.indexOf('visita') >= 0 ||
        texto.indexOf('instalacao') >= 0 ||
        texto.indexOf('manutencao') >= 0 ||
        texto.indexOf('laudo') >= 0 ||
        texto.indexOf('pmoc') >= 0 ||
        texto.indexOf('relocacao') >= 0 ||
        texto.indexOf('limpeza') >= 0
      ) {
        return 'service'
      }
      // 2) EQUIPAMENTO — modelo que a Perferro fabrica
      if (/^cp\s*-?\s*\d/.test(texto) || texto.indexOf('cp1500') >= 0) return 'product'
      if (texto.indexOf('exaustor') >= 0) return 'product'
      // Codigo interno do exaustor: o orcamento antigo gravou "EX-01 50.000"
      // como descricao livre. E equipamento fabricado, nao peca.
      if (/^ex\s*-?\s*\d/.test(texto)) return 'product'
      if (texto.indexOf('climatizador') >= 0) return 'product'
      if (texto.indexOf('rack') >= 0 && texto.indexOf('instalacao') < 0) return 'product'
      // 3) PEÇA / MATERIAL — o resto do catálogo da casa
      if (
        texto.indexOf('bomba') >= 0 ||
        texto.indexOf('inversor') >= 0 ||
        texto.indexOf('correia') >= 0 ||
        texto.indexOf('rolamento') >= 0 ||
        texto.indexOf('placa evaporativa') >= 0 ||
        texto.indexOf('motor') >= 0 ||
        texto.indexOf('helice') >= 0 ||
        texto.indexOf('cubo') >= 0 ||
        texto.indexOf('eixo') >= 0 ||
        texto.indexOf('cabo') >= 0 ||
        texto.indexOf('polia') >= 0 ||
        texto.indexOf('swing') >= 0
      ) {
        return 'part'
      }
      return ''
    }

    /**
     * DATA DO ORÇAMENTO E CONTATO NO CARTÃO (dono, 15/12/2026).
     *
     * A data e o contato moram em `crm_propostas`, não na negociação. Uma
     * consulta para o quadro inteiro, não uma por cartão — o funil é a tela
     * mais aberta do dia.
     */
    const orcamentoDaNeg = {}
    try {
      const todosIds = []
      // A LISTA PRECISA SER PREENCHIDA AQUI. Sem este laço o filtro sai vazio e
      // TODO cartão cai em "sem orçamento" — foi o que aconteceu quando um
      // patch comeu esta linha.
      for (let i = 0; i < regs.length; i++) todosIds.push(regs[i].id)
      const filtroOrc = todosIds
        .map(function (_, i) {
          return 'negociacao_id = {:o' + i + '}'
        })
        .join(' || ')
      const paramsOrc = {}
      for (let i = 0; i < todosIds.length; i++) paramsOrc['o' + i] = todosIds[i]
      const propostas = $app.findRecordsByFilter('crm_propostas', filtroOrc, '', 1000, 0, paramsOrc)
      // Cache do tipo de cada item de catálogo (uma busca por item, não por cartão).
      const tiposCatalogo = {}
      for (let i = 0; i < propostas.length; i++) {
        const pr = propostas[i]
        const negId = pr.getString('negociacao_id')
        if (!negId) continue
        // Vale o orçamento mais novo: `versao` maior (o JSVM recusa -created).
        const versao = Number(pr.get('versao')) || 0
        const atual = orcamentoDaNeg[negId]
        if (!atual || versao >= atual.versao) {
          /**
           * VALOR DO CARD = TOTAL DO ORÇAMENTO; TIPO VEM DOS ITENS.
           *
           * O `valor` da negociação deixou de ser dinheiro: manda o total do
           * orçamento mais novo. Sem orçamento, zero.
           *
           * CORREÇÃO (17/12/2026): "Alguns cards estão com revenda mas são
           * equipamentos fabricados. Um card está como não identificado."
           *  1. Eu deixei o PARCEIRO decidir o tipo, e CP1500/Exaustor saíam
           *     como revenda. Parceiro é QUEM compra, não O QUE se vende.
           *  2. Orçamento antigo sem `catalog_item_id` caía em "não
           *     identificado" em vez de ler a descrição do item.
           *
           * REGRA: catálogo manda; sem catálogo, classifica por texto; o que
           * sobrar é `nao_identificado`.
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
                      try {
                        const ci = $app.findRecordById('catalog_items', catId)
                        tp = ci.getString('type') || ''
                      } catch (_) {
                        tp = ''
                      }
                      tiposCatalogo[catId] = tp
                    }
                  }
                  // Sem catálogo (ou catálogo apagado): lê o texto do item.
                  if (!tp) tp = classificarPorTexto(it)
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
