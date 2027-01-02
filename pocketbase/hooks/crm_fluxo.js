/// <reference path="../pb_data/types.d.ts" />

/**
 * MOTOR DAS INTERLIGAÇÕES DO ROTA (08/12/2026 · v2 com feriados e OS de serviço).
 *
 * TRÊS LIGAÇÕES, cada uma numa rota:
 *
 *  1. POST /backend/v1/crm/orcamento-enviado
 *     "ao criar uma negociação, se um orçamento for criado, ele automaticamente
 *      deve ir para o campo de orçamento enviado"
 *
 *  2. POST /backend/v1/crm/venda-producao
 *     - INSTALAÇÃO: cria a OP de fabricação (4 dias úteis por equipamento, na
 *       fila de OP) e a OS de instalação na fila de OS, com o dia seguinte
 *       reservado.
 *     - SERVIÇO (preventiva / corretiva / laudo): cria SÓ a OS de serviço, com
 *       a capacidade do dia seguindo o tipo.
 *
 *  3. GET /backend/v1/crm/fluxo-estado — o que a tela da negociação mostra.
 *
 * ============================================================
 * AS REGRAS DE AGENDA DO DONO (08/12/2026)
 * ============================================================
 *  - "Precisa contar sim feriados" → feriado NACIONAL não é dia útil; ponto
 *    facultativo (Carnaval, Corpus Christi) É dia útil, porque a Perferro
 *    atende cliente aberto.
 *  - "OS de instalação precisa do dia seguinte como reserva" → a instalação
 *    ocupa o dia e reserva o seguinte: nada mais é agendado nele.
 *  - "OS de preventiva apenas o dia todo" → uma preventiva por dia.
 *  - "OS corretiva, meio dia, podendo ter duas corretivas em um mesmo dia" →
 *    duas corretivas por dia.
 *
 * A conta é em MEIOS-DIAS (dia = 2). Instalação não entra na conta: toma o dia
 * e bloqueia o próximo.
 *
 * POR QUE A CONTA É FEITA AQUI E NÃO NA TELA
 * Duas pessoas agendando ao mesmo tempo marcariam o mesmo meio-dia. E o
 * assistente comercial usa as ferramentas, não a tela: a regra precisa valer
 * para todo caminho.
 *
 * NADA DE ESPERA: o JSVM roda os hooks numa thread só; laço de espera congela
 * o sistema inteiro (foi o "o sistema parou" de 08/12). Aqui só há conta e
 * gravação.
 */

// ---------------------------------------------------------------------------
// CÓPIA DA REGRA (o JSVM não enxerga função de outro arquivo — ver o comentário
// no topo de fila_agenda.js). Se mudar, mudar lá e no crm_fluxo_gatilho.js.
// ---------------------------------------------------------------------------

routerAdd(
  'POST',
  '/backend/v1/crm/orcamento-enviado',
  (e) => {
    if (!e.auth?.id) return e.unauthorizedError('auth required')

    const body = e.requestInfo().body || {}
    const negociacaoId = String(body.negociacao_id || '')
    if (!negociacaoId) return e.json(400, { error: 'Informe a negociação.' })

    let prop = null
    try {
      prop = $app.findRecordById('crm_propostas', String(body.proposta_id || ''))
    } catch (_) {
      try {
        const achados = $app.findRecordsByFilter(
          'crm_propostas',
          'negociacao_id = {:n}',
          'versao',
          1,
          0,
          { n: negociacaoId },
        )
        if (achados.length) prop = achados[0]
      } catch (_) {}
    }
    if (!prop) {
      return e.json(400, { error: 'Orçamento não encontrado para esta negociação.' })
    }

    const numero = prop.getString('numero') || ''
    const statusAtual = prop.getString('status')
    if (statusAtual === 'rascunho' || statusAtual === '') {
      prop.set('status', 'enviada')
      prop.set('enviada_em', new Date().toISOString())
      try {
        $app.save(prop)
      } catch (_) {}
    }

    let neg = null
    try {
      neg = $app.findRecordById('crm_negociacoes', negociacaoId)
    } catch (_) {
      return e.json(404, { error: 'Negociação não encontrada.' })
    }

    neg.set('proposta_id', prop.id)
    neg.set('proposta_numero', numero)

    // Só AVANÇA a etapa, nunca retrocede.
    const etapaAtualId = neg.getString('etapa_id')
    let etapaAtualOrdem = 999
    let etapaAtualGanha = false
    let etapaAtualPerdida = false
    if (etapaAtualId) {
      try {
        const at = $app.findRecordById('crm_etapas', etapaAtualId)
        etapaAtualOrdem = Number(at.get('ordem') || 999)
        etapaAtualGanha = at.getBool('eh_ganho')
        etapaAtualPerdida = at.getBool('eh_perdido')
      } catch (_) {}
    }

    let destino = null
    try {
      const etapas = $app.findRecordsByFilter('crm_etapas', 'id != ""', 'ordem', 100, 0)
      for (let i = 0; i < etapas.length; i++) {
        if (etapas[i].getString('nome').toLowerCase() === 'orçamento enviado') {
          destino = etapas[i]
          break
        }
      }
    } catch (_) {}

    let moveu = false
    if (
      destino &&
      !etapaAtualGanha &&
      !etapaAtualPerdida &&
      etapaAtualOrdem < Number(destino.get('ordem') || 0)
    ) {
      neg.set('etapa_id', destino.id)
      moveu = true
      try {
        const colI = $app.findCollectionByNameOrId('crm_interacoes')
        const inter = new Record(colI)
        inter.set('negociacao_id', neg.id)
        inter.set('tipo', 'etapa')
        inter.set(
          'texto',
          'Orçamento ' +
            numero +
            ' enviado — etapa movida automaticamente para ' +
            destino.getString('nome'),
        )
        inter.set('autor_id', e.auth.id)
        inter.set('autor_nome', e.auth.getString('name') || e.auth.email())
        inter.set('quando', new Date().toISOString())
        $app.save(inter)
      } catch (_) {}
    }

    neg.set('ultima_interacao', new Date().toISOString())
    try {
      $app.save(neg)
    } catch (err) {
      return e.json(400, { error: 'Não foi possível atualizar a negociação: ' + String(err) })
    }

    return e.json(200, {
      ok: true,
      proposta_numero: numero,
      etapa_movida: moveu,
      etapa_nome: destino ? destino.getString('nome') : '',
    })
  },
  $apis.requireAuth(),
)

/** Reprocessa os vínculos locais da venda pelo mesmo gatilho do funil. */
routerAdd(
  'POST',
  '/backend/v1/crm/venda-producao',
  (e) => {
    if (!e.auth?.id) return e.unauthorizedError('auth required')
    const id = String(e.requestInfo().body?.negociacao_id || '')
    if (!id) return e.json(400, { error: 'Informe a negociação.' })

    let neg
    try {
      neg = e.app.findRecordById('crm_negociacoes', id)
    } catch (_) {
      return e.json(404, { error: 'Negociação não encontrada.' })
    }
    if (
      e.auth.getString('role') !== 'admin' &&
      neg.getString('responsavel_id') !== e.auth.id &&
      !e.auth.getBool('permissions', 'crm', 'edit')
    ) {
      return e.forbiddenError('Sem permissão para processar esta venda.')
    }
    const empresas = e.auth.getStringSlice('empresas')
    if (
      e.auth.getString('role') !== 'admin' &&
      empresas.length &&
      !empresas.includes(neg.getString('empresa_id'))
    ) {
      return e.forbiddenError('Sem permissão para processar esta empresa.')
    }
    if (neg.getString('status') !== 'ganha') {
      return e.json(400, { error: 'A negociação precisa estar em Venda Realizada.' })
    }

    const jaExistia = !!neg.getString('fluxo_em')
    if (!jaExistia) {
      try {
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
              faltas.push(
                item.nome + ' (necessário ' + item.quantidade + ', disponível ' + saldo + ')',
              )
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
            ? app.findRecordsByFilter('catalog_items', 'code = {:valor}', '', 2, 0, {
                valor: codigo,
              })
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
            /mao de obra|servico|visita|instalacao|manutencao|laudo|pmoc|relocacao|limpeza/.test(
              texto,
            )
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
        neg.set('ultima_interacao', new Date().toISOString())
        neg.set('fechamento_local', '{}')
        e.app.save(neg)
        neg = e.app.findRecordById('crm_negociacoes', id)
      } catch (erro) {
        return e.json(400, { error: erro.message || 'Não foi possível processar a venda.' })
      }
      if (!neg.getString('fluxo_em')) {
        return e.json(400, { error: 'Não foi possível gerar os vínculos da venda.' })
      }
    }

    const opId = neg.getString('producao_ordem_id')
    const osId = neg.getString('os_instalacao_id') || neg.getString('os_id')
    const op = opId ? e.app.findRecordById('producao_ordens', opId) : null
    const os = osId ? e.app.findRecordById('service_orders', osId) : null
    const instalacao = os && os.getString('service_type') === 'installation'
    return e.json(200, {
      ok: true,
      aplicavel: !!(op || os),
      ja_existia: jaExistia,
      tipo: instalacao ? 'instalacao' : os ? neg.getString('tipo_servico') : 'mercadoria',
      producao_ordem_id: opId,
      producao_numero: op?.getString('numero') || '',
      fabricacao_inicio: op?.getString('prev_inicio') || '',
      fabricacao_fim: op?.getString('prev_fim') || '',
      dias: Number(op?.get('dias') || 0),
      quantidade: Number(op?.get('qtd') || 0),
      os_id: osId,
      os_numero: os?.getString('order_number') || '',
      os_data: os?.getString('scheduled_date') || '',
      instalacao_em: instalacao ? os.getString('scheduled_date') : '',
    })
  },
  $apis.requireAuth(),
)

/** O que a tela da negociação precisa saber para mostrar o fluxo. */
routerAdd(
  'GET',
  '/backend/v1/crm/fluxo-estado',
  (e) => {
    if (!e.auth?.id) return e.unauthorizedError('auth required')
    const negociacaoId = e.request.url.query().get('negociacao_id') || ''
    if (!negociacaoId) return e.json(400, { error: 'Informe a negociação.' })

    let neg = null
    try {
      neg = $app.findRecordById('crm_negociacoes', negociacaoId)
    } catch (_) {
      return e.json(404, { error: 'Negociação não encontrada.' })
    }

    const saida = {
      orcamento: { numero: neg.getString('proposta_numero'), id: neg.getString('proposta_id') },
      producao: null,
      os: null,
    }

    const prodId = neg.getString('producao_ordem_id')
    if (prodId) {
      try {
        const p = $app.findRecordById('producao_ordens', prodId)
        saida.producao = {
          id: p.id,
          numero: p.getString('numero'),
          status: p.getString('status'),
          modelo: p.getString('modelo'),
          prev_inicio: p.getString('prev_inicio'),
          prev_fim: p.getString('prev_fim'),
          ini_real: p.getString('ini_real'),
          fim_real: p.getString('fim_real'),
          qtd: p.get('qtd') || 0,
          dias: p.get('dias') || 0,
        }
      } catch (_) {}
    }

    // A OS pode ser a de instalação (os_instalacao_id) ou a de serviço (os_id).
    const osId = neg.getString('os_instalacao_id') || neg.getString('os_id')
    if (osId) {
      try {
        const o = $app.findRecordById('service_orders', osId)
        saida.os = {
          id: o.id,
          numero: o.getString('order_number'),
          data: o.getString('scheduled_date'),
          hora: o.getString('scheduled_time'),
          status: o.getString('status'),
          tipo: o.getString('service_type'),
          aguarda_producao: o.getBool('aguarda_producao'),
        }
      } catch (_) {}
    }

    return e.json(200, saida)
  },
  $apis.requireAuth(),
)
