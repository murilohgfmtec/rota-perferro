function classificarPorTexto(item) {
  const texto = String(item.descricao || item.modelo || item.descricao_completa || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()

  if (/mao de obra|servico|visita|instalacao|manutencao|laudo|pmoc|relocacao|limpeza/.test(texto)) {
    return 'service'
  }
  if (/^cp\s*-?\s*\d|cp1500|exaustor|^ex\s*-?\s*\d|climatizador|rack/.test(texto)) {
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
    return {
      catalogo: catalogo?.id || '',
      nome: String(item.descricao || catalogo?.getString('name') || item.modelo || 'Item sem nome'),
      tipo: catalogo?.getString('type') || classificarPorTexto(item),
      quantidade: Number(item.quantidade),
    }
  })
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
    if (item.tipo !== 'part') continue
    if (!item.catalogo) {
      throw new BadRequestError(
        'Vincule a peça “' + item.nome + '” ao catálogo para conferir o estoque.',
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

module.exports = {
  classificarPorTexto,
  documentoValido,
  orcamentoAtual,
  lerOrcamento,
  validarVenda,
  garantirOp,
}
