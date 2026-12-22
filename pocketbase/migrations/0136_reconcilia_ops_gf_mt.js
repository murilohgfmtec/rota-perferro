/// <reference path="../pb_data/types.d.ts" />

migrate((app) => {
  const matriz = '08grye8guls62sa'
  const filial = 'si1dityvn35fz2i'
  const empresas = app.findRecordsByFilter('empresa', 'id = {:pr} || id = {:mt}', '', 2, 0, {
    pr: matriz,
    mt: filial,
  })
  if (!empresas.length) return // Instância nova sem estes dados históricos.
  if (empresas.length !== 2) throw new Error('Não consegui identificar a matriz e a filial da GF.')
  const documento = (registro) => registro.getString('cnpj').replace(/\D/g, '')
  if (
    documento(empresas.find((empresa) => empresa.id === matriz)) !== '48059076000119' ||
    documento(empresas.find((empresa) => empresa.id === filial)) !== '48059076000208'
  ) {
    throw new Error('Os CNPJs das empresas GF não conferem.')
  }

  function nomeCliente(op) {
    const direto = op.getString('cliente')
    if (direto) return direto
    let cliente = op.getString('client_id')
    if (!cliente && op.getString('negociacao_id')) {
      cliente = app
        .findRecordById('crm_negociacoes', op.getString('negociacao_id'))
        .getString('client_id')
    }
    return cliente ? app.findRecordById('clients', cliente).getString('name') : ''
  }

  const transferencias = [
    ['OP-0007', 'BRITO PNEUS'],
    ['OP-0009', 'TERRA RICA SUPERMERCADO'],
    ['OP-0010', 'VILSON EMILIANO TOSETTO'],
  ]
  for (const [numero, cliente] of transferencias) {
    const candidatas = app.findRecordsByFilter('producao_ordens', 'numero = {:numero}', '', 2, 0, {
      numero,
    })
    const op = candidatas[0]
    if (
      candidatas.length !== 1 ||
      op.getString('origem') === 'bling' ||
      ![matriz, filial].includes(op.getString('empresa_id')) ||
      !nomeCliente(op).trim().toUpperCase().startsWith(cliente)
    ) {
      throw new Error('A OP ' + numero + ' não corresponde ao registro conferido.')
    }
    if (op.getString('empresa_id') !== filial) {
      op.set('empresa_id', filial)
      app.save(op)
    }
  }

  const canaa = app.findRecordById('crm_negociacoes', '4p7jf6cyp3w7xwq')
  const clienteCanaa = app.findRecordById('clients', canaa.getString('client_id'))
  if (
    canaa.getString('empresa_id') !== filial ||
    canaa.getString('status') !== 'ganha' ||
    !clienteCanaa.getString('name').toUpperCase().includes('CANAA COMERCIO')
  ) {
    throw new Error('O registro conferido da Canaã não corresponde a uma venda da GF MT.')
  }
  const existente = app.findRecordsByFilter(
    'producao_ordens',
    'negociacao_id = {:neg} || (client_id = {:cliente} && empresa_id = {:empresa} && modelo ~ {:modelo})',
    '',
    2,
    0,
    { neg: canaa.id, cliente: clienteCanaa.id, empresa: filial, modelo: 'CP1500' },
  )
  if (existente.length) {
    if (existente.length !== 1 || existente[0].getString('empresa_id') !== filial) {
      throw new Error('Já existe uma OP da Canaã com vínculo ou empresa que precisa de revisão.')
    }
    return
  }

  const ordens = app.findRecordsByFilter('producao_ordens', '', '', 0, 0)
  const ultimo = ordens.reduce((maximo, op) => {
    const numero = op.getString('numero').match(/^OP-(\d+)$/)
    return numero ? Math.max(maximo, Number(numero[1])) : maximo
  }, 0)
  const nova = new Record(app.findCollectionByNameOrId('producao_ordens'))
  nova.set('numero', 'OP-' + String(ultimo + 1).padStart(4, '0'))
  nova.set('origem', 'rota')
  nova.set('status', 'aberta')
  nova.set('empresa_id', filial)
  nova.set('client_id', clienteCanaa.id)
  nova.set('negociacao_id', canaa.id)
  nova.set('origem_ref', 'negociacao:' + canaa.id)
  nova.set('modelo', 'CP1500')
  nova.set('descricao', 'Climatizador evaporativo CP1500 — Canaã / Buritis Centro Automotivo')
  nova.set(
    'observacoes',
    'A venda prevê instalação por conta do parceiro Proseg e frete CIF. Datas de produção a confirmar.',
  )
  nova.set('qtd', 1)
  // A OP aponta para a negociação. Não salvar a negociação ganha aqui:
  // seus gatilhos de venda podem emitir um pedido no Bling.
  app.save(nova)
})
