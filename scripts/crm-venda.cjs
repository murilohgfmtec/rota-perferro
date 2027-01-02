function classificarPorTexto(item) {
  const texto = String(item.descricao || item.modelo || item.descricao_completa || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()

  if (/mao de obra|servico|visita|instalacao|manutencao|laudo|pmoc|relocacao|limpeza/.test(texto)) {
    return 'service'
  }
  if (/^cp\s*-?\s*\d|cp1500|exaustor|^ex\s*-?\s*\d|climatizador|rack|\bequipamentos?\b/.test(texto)) {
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

function equipamentoInstalavel(catalogo, item) {
  const nome = catalogo?.getString('name') || item.descricao || item.modelo || ''
  const modelo = catalogo?.getString('model') || item.modelo || ''
  const codigo = catalogo?.getString('code') || item.produto_codigo || item.codigo || ''
  const normalizar = (valor) => String(valor).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim()
  const componente = /\b(?:filtro|motor|peca|kit|refil|placa|bomba|suporte|tampa|correia|acessorio|componente)\b/
  const nomeNormalizado = normalizar(nome)
  const descreveEquipamentoCompleto = /^(?:climatizador|exaustor|equipamento)\b/.test(nomeNormalizado)
  if (componente.test(normalizar(codigo)) || (componente.test(nomeNormalizado) && !descreveEquipamentoCompleto)) {
    return false
  }
  const identificaModelo = (valor) => /(?:^|\b)(?:cp|ex)\s*-?\s*\d/i.test(String(valor))
  if (identificaModelo(codigo) || identificaModelo(modelo)) return true
  return classificarPorTexto({ descricao: nome }) === 'product' ||
    classificarPorTexto({ descricao: modelo }) === 'product'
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
      nome: String(item.descricao || catalogo?.getString('name') || item.modelo || 'Item sem nome'),
      tipo,
      instalavel: tipo === 'product' && equipamentoInstalavel(catalogo, item),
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

function podeFecharCrm(auth, negociacao) {
  if (auth.getString('role') === 'admin') return true
  const empresas = auth.getStringSlice('empresas')
  const permissoes = JSON.parse(auth.getString('permissions') || 'null')
  return (!empresas.length || empresas.includes(negociacao.getString('empresa_id'))) &&
    (negociacao.getString('responsavel_id') === auth.id || permissoes?.crm?.edit === true)
}

function contextoFechamento(app, negociacao, itens) {
  const proposta = orcamentoAtual(app, negociacao)
  const equipamentoId = (vinculo) => vinculo.getString('equipment_id')
  const cliente = negociacao.getString('client_id')
  const equipamentos = cliente ? app.findRecordsByFilter('equipments', 'client_id = {:id}', 'name,id', 0, 0, { id: cliente })
    .map((reg) => ({ id: reg.id, nome: reg.getString('name'), codigo: reg.getString('code') })) : []
  const disponiveis = new Set(equipamentos.map((equipamento) => equipamento.id))
  const selecionados = app.findRecordsByFilter('crm_negociacao_equipamentos', 'negociacao_id = {:id}', '', 0, 0, { id: negociacao.id })
    .map(equipamentoId).filter((id) => disponiveis.has(id))
  return {
    referencia_orcamento: proposta ? $security.sha256(JSON.stringify([
      proposta.id,
      proposta.getString('versao'),
      proposta.getString('updated') || proposta.getString('criado_em'),
      proposta.getString('itens'),
    ])) : '',
    produtos: itens.flatMap((item, indice) => item.instalavel ? [{ indice, nome: item.nome, quantidade: item.quantidade }] : []),
    tem_servico: itens.some((item) => item.tipo === 'service'),
    equipamentos,
    selecionados: [...new Set(selecionados)],
  }
}

function prepararFechamento(app, negociacao, itens, decisao) {
  const contexto = contextoFechamento(app, negociacao, itens)
  const { produtos, tem_servico, equipamentos } = contexto
  const opcoes = decisao || {}
  if (opcoes.referencia_orcamento !== undefined && opcoes.referencia_orcamento !== contexto.referencia_orcamento) {
    throw new BadRequestError('O orçamento mudou. Abra a confirmação de venda novamente.')
  }
  if (produtos.length && typeof opcoes.criar_equipamentos !== 'boolean') {
    throw new BadRequestError('Informe se os equipamentos vendidos devem ser cadastrados e instalados.')
  }
  const criar = produtos.length > 0 && opcoes.criar_equipamentos === true
  const usarNovos = opcoes.usar_equipamentos_da_venda === true
  const ids = opcoes.equipamentos_ids ?? []
  const novo = opcoes.novo_equipamento
  if (!Array.isArray(ids) || ids.some((id) => typeof id !== 'string') ||
      ids.length !== new Set(ids).size || ids.length > 99) {
    throw new BadRequestError('Selecione até 99 equipamentos distintos.')
  }
  const disponiveis = new Set(equipamentos.map((equipamento) => equipamento.id))
  if (ids.some((id) => !disponiveis.has(id))) {
    throw new BadRequestError('Os equipamentos selecionados devem pertencer ao cliente da negociação.')
  }
  if (tem_servico) {
    if (usarNovos && (!criar || novo || ids.length)) {
      throw new BadRequestError('Para usar os equipamentos da venda, confirme o cadastro e escolha somente essa opção.')
    }
    if (!usarNovos && (equipamentos.length ? !ids.length || novo : !novo || ids.length)) {
      throw new BadRequestError(equipamentos.length
        ? 'Selecione os equipamentos do cliente que vão receber o serviço.'
        : 'Cadastre um equipamento para executar o serviço.')
    }
  } else if (usarNovos || novo || ids.length) {
    throw new BadRequestError('Só selecione equipamentos para um serviço no orçamento.')
  }
  if (criar && (produtos.some((item) => !Number.isInteger(item.quantidade)) ||
      produtos.reduce((total, item) => total + item.quantidade, 0) > 99)) {
    throw new BadRequestError('Informe quantidades inteiras para cadastrar até 99 equipamentos nesta venda.')
  }
  const cadastro = {}
  if (novo) {
    for (const chave of ['nome', 'tipo', 'marca', 'modelo', 'serie', 'local']) {
      if (novo[chave] !== undefined && typeof novo[chave] !== 'string') {
        throw new BadRequestError('Informe dados válidos para o novo equipamento.')
      }
      cadastro[chave] = String(novo[chave] || '').trim()
      if (cadastro[chave].length > 250) throw new BadRequestError('Limite de 250 caracteres por campo do equipamento.')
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

function chaveEnvioBling(negociacaoId) {
  return 'crm:venda:' + negociacaoId
}

function consultarEnvioBling(app, negociacaoId) {
  const [registro] = app.findRecordsByFilter(
    'bling_escritas', 'chave_envio_crm = {:chave}', '', 1, 0, { chave: chaveEnvioBling(negociacaoId) },
  )
  return registro || null
}

function registrarErroEnvioBling(app, negociacaoId, mensagem, numero) {
  app.runInTransaction((tx) => {
    const neg = tx.findRecordById('crm_negociacoes', negociacaoId)
    if (neg.getString('pedido_bling')) return
    if (!numero && neg.getString('pedido_bling_erro') === mensagem) return
    if (numero) neg.set('pedido_bling', numero)
    neg.set('pedido_bling_erro', mensagem)
    tx.save(neg)
  })
}

function podeEnviarBling(app, negociacaoId) {
  try {
    return !consultarEnvioBling(app, negociacaoId)
  } catch (erro) {
    const mensagem = 'A proteção contra pedidos duplicados do Bling precisa ser verificada antes do envio.'
    app.logger().error('CRM: trava de envio Bling indisponível', 'negociacao', negociacaoId, 'erro', String(erro))
    try { registrarErroEnvioBling(app, negociacaoId, mensagem, '') } catch (_) {}
    return false
  }
}

function reservarEnvioBling(app, neg, tipo, payload, referencia) {
  let id = ''
  app.runInTransaction((tx) => {
    const atual = tx.findRecordById('crm_negociacoes', neg.id)
    if (atual.getString('status') !== 'ganha' || atual.getString('pedido_bling') ||
        atual.getString('empresa_id') !== neg.getString('empresa_id') ||
        consultarEnvioBling(tx, neg.id)) return
    const col = tx.findCollectionByNameOrId('bling_escritas')
    if (!col.fields.getByName('chave_envio_crm')) throw new Error('Trava de envio Bling não instalada.')
    const reg = new Record(col)
    reg.set('chave_envio_crm', chaveEnvioBling(neg.id))
    reg.set('tipo', tipo)
    reg.set('referencia', referencia)
    reg.set('status', 'enviando')
    reg.set('criado_em', new Date().toISOString())
    reg.set('usuario_nome', 'Automático (Venda Realizada)')
    reg.set('confirmado_pelo_usuario', true)
    reg.set('payload', payload)
    tx.save(reg)
    id = reg.id
  })
  return id
}

function enviarPedidoBlingProtegido(app, neg, tipo, payload, enviar) {
  const referencia = 'Venda Rota ' + neg.id
  payload.observacoesInternas = (referencia + ' · ' + (payload.observacoesInternas || '')).slice(0, 1000)
  const corpoDoEnvio = JSON.stringify(payload)
  const id = reservarEnvioBling(app, neg, tipo, payload, referencia)
  if (!id) return null

  let resposta
  let erroTransporte = false
  try {
    resposta = enviar(corpoDoEnvio)
  } catch (_) {
    erroTransporte = true
  }
  let corpo = {}
  try { corpo = resposta?.json || {} } catch (_) {}
  const codigo = Number(resposta?.statusCode || 0)
  const ok = codigo >= 200 && codigo < 300
  const criado = ok ? corpo.data || {} : {}
  const numero = String(criado.numero || '').trim()
  const erroBling = corpo.error || {}
  const validacao = [400, 422].includes(codigo) && erroBling.type === 'VALIDATION_ERROR'
  const rejeitado = validacao || codigo === 401 || codigo === 403
  const mensagem = numero ? '' : rejeitado
    ? ('Bling recusou o pedido (' + codigo + '): ' + (erroBling.message || erroBling.description || 'confira os dados e a autorização.')).slice(0, 900)
    : 'Pedido sem confirmação do Bling' + (erroTransporte ? ' por falha de comunicação' : codigo ? ' (HTTP ' + codigo + ')' : '') +
      '. Confira a conta original do Bling pela referência ' + referencia + ' antes de reenviar.'
  const reg = app.findRecordById('bling_escritas', id)
  reg.set('status', numero ? 'criado' : rejeitado ? 'erro' : 'indeterminado')
  reg.set('bling_id', String(criado.id || ''))
  reg.set('bling_numero', numero)
  reg.set('erro', mensagem)
  app.save(reg)
  // Mantém a chave ao salvar a negociação, pois esse salvamento chama os hooks
  // de venda novamente. Só uma rejeição anterior à criação permite liberar.
  registrarErroEnvioBling(app, neg.id, mensagem, numero)
  if (rejeitado) {
    reg.set('chave_envio_crm', '')
    app.save(reg)
  }
  return { ok: !!numero, numero, mensagem }
}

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

module.exports = {
  classificarPorTexto,
  documentoValido,
  orcamentoAtual,
  lerOrcamento,
  validarVenda,
  garantirOp,
}
