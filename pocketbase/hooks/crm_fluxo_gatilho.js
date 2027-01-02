/// <reference path="../pb_data/types.d.ts" />

// Equipamentos, OP, agenda e fechamento local são gravados na mesma transação.
// As integrações existentes com o Bling ainda rodam após a confirmação da venda.
// fluxo_em preserva a idempotência e evita recriar OS que foram apagadas.

onRecordUpdate((e) => {
  const neg = e.record
  const original = neg.original()
  const etapaMudou = neg.getString('etapa_id') !== original.getString('etapa_id')
  const etapaId = neg.getString('etapa_id')
  const etapaGanha =
    etapaMudou && etapaId && e.app.findRecordById('crm_etapas', etapaId).getBool('eh_ganho')
  if (etapaGanha) neg.set('status', 'ganha')
  if (neg.getString('status') !== 'ganha' || original.getString('fluxo_em')) return e.next()
  const decisao = JSON.parse(neg.getString('fechamento_local') || 'null')
  if (original.getString('status') === 'ganha' && !decisao) return e.next()
  const gerar = (app) => {
    const persistida = app.findRecordById('crm_negociacoes', neg.id)
    if (persistida.getString('updated') !== original.getString('updated')) {
      throw new ApiError(409, 'A negociação mudou. Abra a confirmação de venda novamente.')
    }

    // CRM inline: lerOrcamento, garantirOp, validarVenda, prepararFechamento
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

    function garantirOp(app, negociacao, itens, datas) {
      const [existente] = app.findRecordsByFilter(
        'producao_ordens',
        'origem != "bling" && (negociacao_id = {:neg} || origem_ref = {:ref} || (id = {:id} && negociacao_id = ""))',
        '',
        1,
        0,
        {
          id: negociacao.getString('producao_ordem_id'),
          neg: negociacao.id,
          ref: 'negociacao:' + negociacao.id,
        },
      )
      if (existente) {
        const empresa = existente.getString('empresa_id')
        if (empresa && empresa !== negociacao.getString('empresa_id')) {
          throw new Error('A OP vinculada pertence a outra empresa.')
        }
        if (!empresa) {
          existente.set('empresa_id', negociacao.getString('empresa_id'))
          app.save(existente)
        }
        return existente
      }

      const prefixo = 'OP-' + new Date().getFullYear() + '-'
      const base = Date.now() % 1000000
      let numero = ''
      for (let tentativa = 0; tentativa < 20; tentativa++) {
        const candidato = prefixo + String((base + tentativa) % 1000000).padStart(6, '0')
        if (
          !app.findRecordsByFilter('producao_ordens', 'numero = {:n}', '', 1, 0, { n: candidato })
            .length
        ) {
          numero = candidato
          break
        }
      }
      if (!numero) throw new Error('Não foi possível atribuir um número à OP da venda.')

      const ordem = new Record(app.findCollectionByNameOrId('producao_ordens'))
      ordem.set('numero', numero)
      ordem.set('origem', 'rota')
      ordem.set('status', 'aberta')
      ordem.set('modelo', itens[0].nome)
      ordem.set('descricao', negociacao.getString('titulo'))
      ordem.set('observacoes', itens.map((item) => item.quantidade + ' × ' + item.nome).join('\n'))
      ordem.set(
        'qtd',
        itens.reduce((soma, item) => soma + item.quantidade, 0),
      )
      ordem.set('empresa_id', negociacao.getString('empresa_id'))
      ordem.set('client_id', negociacao.getString('client_id'))
      ordem.set('negociacao_id', negociacao.id)
      ordem.set('origem_ref', 'negociacao:' + negociacao.id)
      if (datas) {
        ordem.set('prev_inicio', datas.inicio)
        ordem.set('prev_fim', datas.fim)
      }
      app.save(ordem)
      return ordem
    }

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

    function prepararFechamento(app, negociacao, itens, decisao) {
      const contexto = contextoFechamento(app, negociacao, itens)
      const { produtos, tem_servico, equipamentos } = contexto
      const opcoes = decisao || {}
      if (
        opcoes.referencia_orcamento !== undefined &&
        opcoes.referencia_orcamento !== contexto.referencia_orcamento
      ) {
        throw new BadRequestError('O orçamento mudou. Abra a confirmação de venda novamente.')
      }
      if (produtos.length && typeof opcoes.criar_equipamentos !== 'boolean') {
        throw new BadRequestError(
          'Informe se os equipamentos vendidos devem ser cadastrados e instalados.',
        )
      }
      const criar = produtos.length > 0 && opcoes.criar_equipamentos === true
      const usarNovos = opcoes.usar_equipamentos_da_venda === true
      const ids = opcoes.equipamentos_ids ?? []
      const novo = opcoes.novo_equipamento
      if (
        !Array.isArray(ids) ||
        ids.some((id) => typeof id !== 'string') ||
        ids.length !== new Set(ids).size ||
        ids.length > 99
      ) {
        throw new BadRequestError('Selecione até 99 equipamentos distintos.')
      }
      const disponiveis = new Set(equipamentos.map((equipamento) => equipamento.id))
      if (ids.some((id) => !disponiveis.has(id))) {
        throw new BadRequestError(
          'Os equipamentos selecionados devem pertencer ao cliente da negociação.',
        )
      }
      if (tem_servico) {
        if (usarNovos && (!criar || novo || ids.length)) {
          throw new BadRequestError(
            'Para usar os equipamentos da venda, confirme o cadastro e escolha somente essa opção.',
          )
        }
        if (!usarNovos && (equipamentos.length ? !ids.length || novo : !novo || ids.length)) {
          throw new BadRequestError(
            equipamentos.length
              ? 'Selecione os equipamentos do cliente que vão receber o serviço.'
              : 'Cadastre um equipamento para executar o serviço.',
          )
        }
      } else if (usarNovos || novo || ids.length) {
        throw new BadRequestError('Só selecione equipamentos para um serviço no orçamento.')
      }
      if (
        criar &&
        (produtos.some((item) => !Number.isInteger(item.quantidade)) ||
          produtos.reduce((total, item) => total + item.quantidade, 0) > 99)
      ) {
        throw new BadRequestError(
          'Informe quantidades inteiras para cadastrar até 99 equipamentos nesta venda.',
        )
      }
      const cadastro = {}
      if (novo) {
        for (const chave of ['nome', 'tipo', 'marca', 'modelo', 'serie', 'local']) {
          if (novo[chave] !== undefined && typeof novo[chave] !== 'string') {
            throw new BadRequestError('Informe dados válidos para o novo equipamento.')
          }
          cadastro[chave] = String(novo[chave] || '').trim()
          if (cadastro[chave].length > 250)
            throw new BadRequestError('Limite de 250 caracteres por campo do equipamento.')
        }
        if (!cadastro.nome) throw new BadRequestError('Informe o nome do novo equipamento.')
      }
      function criarEquipamento(dados, ordem) {
        const reg = new Record(app.findCollectionByNameOrId('equipments'))
        reg.set('code', 'VENDA-' + negociacao.id + '-' + ordem)
        reg.set('client_id', negociacao.getString('client_id'))
        const empresa = negociacao.getString('empresa_id')
        if (reg.collection().fields.getByName('empresa_id')) reg.set('empresa_id', empresa)
        reg.set('name', dados.nome)
        reg.set('type', dados.tipo || '')
        reg.set('brand', dados.marca || '')
        reg.set('model', dados.modelo || '')
        reg.set('serial_number', dados.serie || '')
        reg.set('location_area', dados.local || '')
        app.save(reg)
        return reg.id
      }
      const novos = []
      if (criar) {
        for (const item of produtos) {
          for (let unidade = 0; unidade < item.quantidade; unidade++) {
            novos.push(criarEquipamento({ nome: item.nome, modelo: item.nome }, novos.length + 1))
          }
        }
      }
      const servico = usarNovos ? novos : novo ? [criarEquipamento(cadastro, 'S')] : ids
      const existentes = new Set(contexto.selecionados)
      for (const id of new Set([...novos, ...servico])) {
        if (existentes.has(id)) continue
        const vinculo = new Record(app.findCollectionByNameOrId('crm_negociacao_equipamentos'))
        vinculo.set('negociacao_id', negociacao.id)
        vinculo.set('equipment_id', id)
        vinculo.set('quantidade', 1)
        app.save(vinculo)
      }
      return { novos, servico }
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
    // Fim CRM inline
    validarVenda(app, neg)
    const itens = lerOrcamento(app, neg)
    const { novos, servico } = prepararFechamento(app, neg, itens, decisao)
    const mercadorias = itens.filter((item) => item.tipo === 'part' || item.tipo === 'product')
    const ehServico = itens.some((item) => item.tipo === 'service')
    const tipoCru = neg.getString('tipo_servico').toLowerCase()
    const ehInstalacao = ehServico && (tipoCru === 'instalacao' || tipoCru === 'instalação')
    const instalacaoComOp = novos.length > 0 || (ehInstalacao && mercadorias.length > 0)
    const servicoSeparado =
      ehServico &&
      (!instalacaoComOp ||
        (novos.length > 0 &&
          (!ehInstalacao ||
            servico.length !== novos.length ||
            servico.some((id) => !novos.includes(id)))))
    if (!ehServico && !mercadorias.length) return

    if (mercadorias.length && !instalacaoComOp) {
      const ordem = garantirOp(app, neg, mercadorias)
      neg.set('producao_ordem_id', ordem.id)
    }
    if (!ehServico && !instalacaoComOp) {
      neg.set('fluxo_em', new Date().toISOString())
      return
    }

    // ---------- datas ----------
    const isoDe = function (ms) {
      const d = new Date(ms)
      return (
        d.getUTCFullYear() +
        '-' +
        String(d.getUTCMonth() + 1).padStart(2, '0') +
        '-' +
        String(d.getUTCDate()).padStart(2, '0')
      )
    }
    const msDe = function (iso) {
      const p = String(iso || '')
        .slice(0, 10)
        .split('-')
      if (p.length !== 3) return NaN
      return Date.UTC(Number(p[0]), Number(p[1]) - 1, Number(p[2]))
    }

    // ---------- feriados nacionais ----------
    const feriados = {}
    try {
      const regs = app.findRecordsByFilter('feriados', 'id != ""', 'data', 2000, 0)
      for (let i = 0; i < regs.length; i++) {
        if (regs[i].getString('tipo') !== 'nacional') continue
        feriados[regs[i].getString('data')] = true
      }
    } catch (_) {}

    const ehUtil = function (ms) {
      const d = new Date(ms)
      const dow = d.getUTCDay()
      if (dow === 0 || dow === 6) return false
      return !feriados[isoDe(ms)]
    }
    const proximoUtil = function (iso) {
      let ms = msDe(iso)
      if (isNaN(ms)) ms = msDe(isoDe(Date.now()))
      while (!ehUtil(ms)) ms = ms + 86400000
      return isoDe(ms)
    }
    const somarUteis = function (iso, dias) {
      let ms = msDe(iso)
      if (isNaN(ms)) ms = msDe(isoDe(Date.now()))
      let restantes = dias
      while (restantes > 0) {
        ms = ms + 86400000
        if (ehUtil(ms)) restantes--
      }
      return isoDe(ms)
    }
    const hojeIso = isoDe(Date.now())

    // ---------- tipo ----------
    let tipoFila = ehInstalacao
      ? 'instalacao'
      : tipoCru === 'preventiva'
        ? 'preventiva'
        : tipoCru === 'corretiva'
          ? 'corretiva'
          : tipoCru === 'laudo'
            ? 'inspecao'
            : 'peca'
    const tipoOs = ehInstalacao
      ? 'installation'
      : tipoCru === 'preventiva'
        ? 'preventive'
        : tipoCru === 'corretiva'
          ? 'corrective'
          : tipoCru === 'laudo'
            ? 'inspection'
            : 'corrective'

    // ---------- ocupação da agenda ----------
    const ocupacao = {}
    const bloqueados = {}
    try {
      const todas = app.findRecordsByFilter(
        'service_orders',
        'scheduled_date != "" && status != {:c}',
        '',
        3000,
        0,
        { c: 'canceled' },
      )
      for (let i = 0; i < todas.length; i++) {
        const o = todas[i]
        const dia = String(o.getString('scheduled_date')).slice(0, 10)
        if (!dia) continue
        const tec = o.getString('technician_id') || ''
        const k = tec + '|' + dia
        const t = String(o.getString('service_type') || '').toLowerCase()
        let consome = 1
        if (t === 'installation' || t === 'instalacao' || t === 'instalação') consome = 2
        else if (t === 'preventiva' || t === 'preventive') consome = 2
        ocupacao[k] = Number(ocupacao[k] || 0) + consome
        if (consome === 2 && (t === 'installation' || t === 'instalacao' || t === 'instalação')) {
          bloqueados[tec + '|' + somarUteis(dia, 1)] = true
        }
      }
    } catch (_) {}

    /**
     * TÉCNICO DAS VENDAS (dono, 16/12/2026).
     *
     * PEDIDO: "O único técnico efetivo é o ADRIANO GOMES FERREIRA, logo se uma
     * negociação o vendedor não colocar [técnico], pode colocar o adriano como
     * técnico e abrir a OS."
     *
     * ANTES: a OS nascia com `technician_id` vazio porque o `responsavel_id` da
     * negociação é o VENDEDOR, que fecha mas não executa. O dono respondeu:
     * quem executa é o técnico padrão.
     *
     * POR QUE RESOLVO AQUI, ANTES DA AGENDA: o cálculo de ocupação é POR TÉCNICO
     * e por dia. Usando o vendedor, a conta era feita no calendário de quem não
     * vai ao cliente — e a vaga do técnico real não era considerada, então duas
     * vendas podiam cair no mesmo dia dele.
     *
     * SE O PADRÃO ESTIVER VAZIO OU INATIVO: cai no `responsavel_id` (comporta-
     * mento antigo) e a OS nasce sem técnico com aviso no texto. A venda NUNCA
     * falha por causa disso — venda perdida é pior que OS sem técnico.
     *
     * O TÉCNICO PADRÃO VEM DA COLEÇÃO `empresa` (migration 0118), não do código:
     * o técnico efetivo muda, e id fixo no hook mandaria visita para quem já
     * saiu da empresa sem ninguém ligar o defeito ao código.
     */
    let tecnicoPadrao = ''
    let nomeTecnicoPadrao = ''
    try {
      const empresa = app.findRecordById('empresa', neg.getString('empresa_id'))
      tecnicoPadrao = String(empresa.getString('tecnico_padrao_id') || '')
      // Confiro se a pessoa ainda existe e está ativa: id órfão faria a criação
      // da OS falhar por relação inexistente.
      if (tecnicoPadrao) {
        const pessoa = app.findRecordById('users', tecnicoPadrao)
        if (pessoa.getBool('active')) nomeTecnicoPadrao = pessoa.getString('name')
        else tecnicoPadrao = ''
      }
    } catch (_) {
      tecnicoPadrao = ''
      nomeTecnicoPadrao = ''
    }

    const tecnicoId = tecnicoPadrao || neg.getString('responsavel_id') || ''

    const acharDia = function (aPartirDe) {
      let meioDias = 1
      let reserva = false
      if (tipoFila === 'instalacao') {
        meioDias = 2
        reserva = true
      } else if (tipoFila === 'preventiva') {
        meioDias = 2
      } else if (tipoFila === 'corretiva' || tipoFila === 'inspecao') {
        meioDias = 1
      } else {
        meioDias = 0.5
      }

      let ms = msDe(aPartirDe)
      if (isNaN(ms)) ms = msDe(hojeIso)

      for (let tentativa = 0; tentativa < 400; tentativa++) {
        const dia = isoDe(ms)
        if (ehUtil(ms)) {
          const k = tecnicoId + '|' + dia
          const usado = Number(ocupacao[k] || 0)
          if (!bloqueados[k] && usado + meioDias <= 2) {
            if (reserva) {
              let proxMs = ms + 86400000
              while (!ehUtil(proxMs)) proxMs = proxMs + 86400000
              const kp = tecnicoId + '|' + isoDe(proxMs)
              if (bloqueados[kp] || Number(ocupacao[kp] || 0) > 0) {
                ms = ms + 86400000
                continue
              }
              ocupacao[k] = usado + meioDias
              bloqueados[kp] = true
              return { data: dia, diaReserva: isoDe(proxMs), meioDias: meioDias }
            }
            ocupacao[k] = usado + meioDias
            return { data: dia, diaReserva: '', meioDias: meioDias }
          }
        }
        ms = ms + 86400000
      }
      return { data: isoDe(ms), diaReserva: '', meioDias: meioDias }
    }

    // ---------- quantidade e modelo ----------
    const modelo = itens[0]?.nome || ''
    const descricaoNeg = neg.getString('titulo')

    function conferirOsVinculada(id, equipamentos) {
      if (!id) return null
      const os = app.findRecordById('service_orders', id)
      if (
        os.getString('client_id') !== neg.getString('client_id') ||
        os.getString('empresa_id') !== neg.getString('empresa_id')
      ) {
        throw new BadRequestError(
          'A OS vinculada não pertence ao cliente e à empresa desta negociação.',
        )
      }
      const atuais = os.getStringSlice('equipment_ids')
      if (
        atuais.length === equipamentos.length &&
        atuais.every((item) => equipamentos.includes(item))
      )
        return os
      const temRelatorio = app.findRecordsByFilter(
        'service_reports',
        'service_order_id = {:id}',
        '',
        1,
        0,
        { id },
      ).length
      if (temRelatorio || !['open', 'delayed'].includes(os.getString('status'))) {
        throw new BadRequestError(
          'A OS vinculada já tem execução. Confira os equipamentos no atendimento antes de fechar.',
        )
      }
      os.set('equipment_id', equipamentos[0])
      os.set('equipment_ids', equipamentos)
      app.save(os)
      return os
    }

    // gerador de número da OS (ver comentário do topo)
    const novoNumeroOs = function () {
      try {
        const prefixoOs = 'OS-' + new Date().getFullYear() + '-'
        let maiorOs = 0
        const doAno = app.findRecordsByFilter(
          'service_orders',
          'order_number ~ {:p}',
          '',
          2000,
          0,
          { p: prefixoOs },
        )
        for (let i2 = 0; i2 < doAno.length; i2++) {
          const nOs = parseInt(
            String(doAno[i2].getString('order_number')).slice(prefixoOs.length),
            10,
          )
          if (!isNaN(nOs) && nOs > maiorOs) maiorOs = nOs
        }
        return prefixoOs + String(maiorOs + 1).padStart(4, '0')
      } catch (_) {
        return 'OS-' + new Date().getFullYear() + '-' + String(Date.now()).slice(-4)
      }
    }

    // =====================================================================
    // INSTALAÇÃO (OP + OS de instalação)
    // =====================================================================
    if (instalacaoComOp) {
      const diasFabrica = 20
      const inicioFabrica = proximoUtil(hojeIso)
      const fimFabrica = somarUteis(inicioFabrica, diasFabrica)

      const ordem = garantirOp(app, neg, mercadorias, {
        inicio: inicioFabrica,
        fim: fimFabrica,
      })

      const equipamentos = novos.length ? novos : servico
      let os = conferirOsVinculada(neg.getString('os_instalacao_id'), equipamentos)
      let dataInstalacao = ''
      let diaReserva = ''
      if (!os) {
        const filaServico = tipoFila
        tipoFila = 'instalacao'
        const escolhido = acharDia(proximoUtil(fimFabrica))
        tipoFila = filaServico
        dataInstalacao = escolhido.data
        diaReserva = escolhido.diaReserva

        const colOs = app.findCollectionByNameOrId('service_orders')
        os = new Record(colOs)
        os.set('order_number', novoNumeroOs())
        os.set('title', 'Instalação — ' + (modelo || descricaoNeg))
        os.set('client_id', neg.getString('client_id'))
        os.set('scheduled_date', dataInstalacao)
        os.set('scheduled_time', '09:00')
        os.set('service_type', 'installation')
        os.set('status', 'open')
        os.set('priority', 'medium')
        os.set(
          'description',
          'Instalação do equipamento da OP ' +
            ordem.getString('numero') +
            '. Venda: ' +
            descricaoNeg +
            '.',
        )
        os.set('notes', neg.getString('descricao'))
        os.set('criado_por_nome', 'Venda ' + descricaoNeg)
        // EMPRESA DA OS = empresa da NEGOCIAÇÃO (18/12/2026).
        // Sem isto a OS nascia SEM EMPRESA e desaparecia das listas filtradas:
        // foi o que aconteceu na venda de teste da GF em 18/12.
        const empresaOsInstalacao = neg.getString('empresa_id')
        if (empresaOsInstalacao) os.set('empresa_id', empresaOsInstalacao)
        // Técnico padrão também na instalação (dono, 16/12/2026): sem isso a
        // instalação nasce sem responsável e não aparece na agenda de ninguém.
        if (tecnicoPadrao) os.set('technician_id', tecnicoPadrao)
        os.set('equipment_id', equipamentos[0])
        os.set('equipment_ids', equipamentos)
        os.set('aguarda_producao', true)
        app.save(os)
      }
      if (ordem.getString('os_id') !== os.id) {
        ordem.set('os_id', os.id)
        app.save(ordem)
      }

      neg.set('producao_ordem_id', ordem.id)
      if (os) neg.set('os_instalacao_id', os.id)
      neg.set('fluxo_em', new Date().toISOString())

      try {
        const colI = app.findCollectionByNameOrId('crm_interacoes')
        const inter = new Record(colI)
        inter.set('negociacao_id', neg.id)
        inter.set('tipo', 'sistema')
        inter.set(
          'texto',
          'Instalação: OP ' +
            ordem.getString('numero') +
            ' na fila (' +
            inicioFabrica +
            ' a ' +
            fimFabrica +
            ')' +
            (dataInstalacao ? ' · OS de instalação em ' : ' · OS de instalação já existente') +
            (dataInstalacao || '') +
            (diaReserva ? ' (dia ' + diaReserva + ' reservado)' : '') +
            '.' +
            (tecnicoPadrao
              ? ' Técnico: ' + (nomeTecnicoPadrao || 'padrão da empresa') + '.'
              : ' Sem técnico atribuído.'),
        )
        inter.set('autor_nome', 'Rota')
        inter.set('quando', new Date().toISOString())
        app.save(inter)
      } catch (_) {}

      app
        .logger()
        .info(
          'fluxo: venda de instalacao gerou producao',
          'negociacao',
          neg.id,
          'op',
          ordem.getString('numero'),
        )
    }

    // =====================================================================
    // SERVIÇO (só OS)
    // =====================================================================
    if (servicoSeparado) {
      const vinculo = ehInstalacao && !instalacaoComOp ? 'os_instalacao_id' : 'os_id'
      const existente = conferirOsVinculada(neg.getString(vinculo), servico)
      if (existente) {
        neg.set('fluxo_em', new Date().toISOString())
        return
      }
      const escolhido = acharDia(hojeIso)
      const colOs = app.findCollectionByNameOrId('service_orders')
      const os = new Record(colOs)

      const rotulo = {
        instalacao: 'Instalação',
        preventiva: 'Manutenção preventiva',
        corretiva: 'Manutenção corretiva',
        inspecao: 'Visita técnica',
        peca: 'Serviço',
      }
      // HORÁRIO: a corretiva ocupa meio dia. Duas no mesmo dia precisam pegar
      // horários diferentes. Aqui o horário é o primeiro período LIVRE do dia
      // (manhã 08:00, tarde 13:00).
      let hora = '08:00'
      if (tipoFila === 'corretiva' || tipoFila === 'inspecao') {
        let manhaOcupada = false
        let tardeOcupada = false
        try {
          const noDia = app.findRecordsByFilter(
            'service_orders',
            'scheduled_date = {:d} && status != {:c}',
            '',
            50,
            0,
            { d: escolhido.data, c: 'canceled' },
          )
          for (let i3 = 0; i3 < noDia.length; i3++) {
            const hh = String(noDia[i3].getString('scheduled_time') || '')
            if (hh && hh < '12:00') manhaOcupada = true
            if (hh && hh >= '12:00') tardeOcupada = true
          }
        } catch (_) {}
        hora = !manhaOcupada ? '08:00' : !tardeOcupada ? '13:00' : '08:00'
      } else if (tipoFila === 'preventiva') {
        hora = '08:00'
      } else {
        hora = '09:00'
      }

      os.set('order_number', novoNumeroOs())
      os.set('title', (rotulo[tipoFila] || 'Serviço') + ' — ' + descricaoNeg)
      os.set('client_id', neg.getString('client_id'))
      os.set('scheduled_date', escolhido.data)
      os.set('scheduled_time', hora)
      os.set('service_type', tipoOs)
      os.set('status', 'open')
      os.set('priority', tipoFila === 'corretiva' ? 'high' : 'medium')
      /**
       * TÉCNICO na OS: o padrão da empresa (hoje o Adriano).
       *
       * O aviso "definir técnico" no texto só aparece quando NÃO existe padrão
       * configurado — avisar isso numa OS que já tem técnico confundiria quem lê.
       */
      if (tecnicoPadrao) os.set('technician_id', tecnicoPadrao)
      os.set(
        'description',
        'Venda: ' +
          descricaoNeg +
          (modelo ? ' — ' + modelo : '') +
          (tecnicoPadrao
            ? '.'
            : '. ATENÇÃO: definir o técnico responsável — esta OS veio de uma venda ' +
              'e não tem técnico atribuído.'),
      )
      os.set('notes', neg.getString('descricao'))
      os.set('criado_por_nome', 'Venda ' + descricaoNeg)
      // EMPRESA DA OS = empresa da NEGOCIAÇÃO (18/12/2026).
      // Este é o caminho da OS de SERVIÇO. A instalação tem o seu, acima.
      // Sem empresa a OS some das listas filtradas — medido em 18/12.
      const empresaOsServico = neg.getString('empresa_id')
      if (empresaOsServico) os.set('empresa_id', empresaOsServico)
      os.set('equipment_id', servico[0])
      os.set('equipment_ids', servico)
      app.save(os)

      neg.set(vinculo, os.id)
      neg.set('fluxo_em', new Date().toISOString())

      try {
        const colI = app.findCollectionByNameOrId('crm_interacoes')
        const inter = new Record(colI)
        inter.set('negociacao_id', neg.id)
        inter.set('tipo', 'os')
        inter.set(
          'texto',
          'Venda de serviço: OS ' +
            os.getString('order_number') +
            ' (' +
            (rotulo[tipoFila] || tipoFila) +
            ') em ' +
            escolhido.data +
            '.' +
            (tecnicoPadrao
              ? ' Técnico: ' + (nomeTecnicoPadrao || 'padrão da empresa') + '.'
              : ' Falta definir o técnico responsável.'),
        )
        inter.set('autor_nome', 'Rota')
        inter.set('quando', new Date().toISOString())
        app.save(inter)
      } catch (_) {}

      app
        .logger()
        .info(
          'fluxo: venda de servico gerou OS',
          'negociacao',
          neg.id,
          'os',
          os.getString('order_number'),
        )
    }
  }
  const app = e.app
  return app.runInTransaction((tx) => {
    gerar(tx)
    e.app = tx
    try {
      return e.next()
    } finally {
      e.app = app
    }
  })
}, 'crm_negociacoes')

// A decisão via JSON é aceita somente na rota autenticada de fechamento.
onRecordUpdateRequest((e) => {
  const original = e.record.original()
  e.record.set('fechamento_local', '')
  e.record.set('fluxo_em', original.getString('fluxo_em'))
  if (original.getString('status') !== 'ganha' && !e.hasSuperuserAuth()) {
    const etapa = e.record.getString('etapa_id')
    const etapaGanha =
      etapa &&
      etapa !== original.getString('etapa_id') &&
      e.app.findRecordById('crm_etapas', etapa).getBool('eh_ganho')
    if (etapaGanha || e.record.getString('status') === 'ganha') {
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
      if (!e.auth || !podeFecharCrm(e.auth, original) || !podeFecharCrm(e.auth, e.record)) {
        throw new ForbiddenError('Sem permissão para fechar esta negociação.')
      }
    }
  }
  return e.next()
}, 'crm_negociacoes')

onRecordCreateRequest((e) => {
  e.record.set('fluxo_em', '')
  const etapa = e.record.getString('etapa_id')
  if (
    e.record.getString('status') === 'ganha' ||
    (etapa && e.app.findRecordById('crm_etapas', etapa).getBool('eh_ganho'))
  ) {
    throw new BadRequestError('Crie a negociação em uma etapa aberta e use o fechamento da venda.')
  }
  return e.next()
}, 'crm_negociacoes')
