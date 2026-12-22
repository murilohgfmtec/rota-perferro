/// <reference path="../pb_data/types.d.ts" />

migrate((app) => {
  const osId = 'e04ur40q47wig7a'
  const negociacaoId = 'vkzyz1cfphxvkpn'
  const osNumero = 'OS-2026-1212'
  const gfId = '08grye8guls62sa'
  const perferroId = '7jpc01khta0rxxk'
  const pedidoAntigo = '243'
  const pedidoNovo = '1238'
  const historico =
    'Pedido Bling Perferro 1238 substitui o pedido Bling GF 243, cancelado na conta GF.'

  const ordens = app.findRecordsByFilter(
    'service_orders',
    'id = {:id} || order_number = {:numero}',
    '',
    2,
    0,
    { id: osId, numero: osNumero },
  )
  const negociacoes = app.findRecordsByFilter('crm_negociacoes', 'id = {:id}', '', 1, 0, {
    id: negociacaoId,
  })
  if (!ordens.length && !negociacoes.length) return

  const os = ordens[0]
  const neg = negociacoes[0]
  if (
    ordens.length !== 1 ||
    !neg ||
    os.id !== osId ||
    os.getString('order_number') !== osNumero ||
    os.getString('service_type') !== 'installation' ||
    neg.getString('status') !== 'ganha' ||
    !os.getString('client_id') ||
    os.getString('client_id') !== neg.getString('client_id')
  ) {
    throw new Error('A OS e a negociação não correspondem à venda conferida.')
  }

  const cnpj = (empresaId) =>
    app.findRecordById('empresa', empresaId).getString('cnpj').replace(/\D/g, '')
  const cliente = app.findRecordById('clients', neg.getString('client_id'))
  if (
    cnpj(gfId) !== '48059076000119' ||
    cnpj(perferroId) !== '22159872000130' ||
    !cliente.getString('name').trim().toUpperCase().startsWith('BONMOVEIS')
  ) {
    throw new Error('As empresas ou o cliente da transferência não conferem.')
  }

  if (
    os.getString('empresa_id') === perferroId &&
    neg.getString('empresa_id') === perferroId &&
    neg.getString('pedido_bling') === pedidoNovo &&
    neg.getString('os_instalacao_id') === osId
  )
    return
  if (
    os.getString('empresa_id') !== gfId ||
    neg.getString('empresa_id') !== gfId ||
    neg.getString('pedido_bling') !== pedidoAntigo ||
    [neg.getString('os_id'), neg.getString('os_instalacao_id')].some((id) => id && id !== osId)
  ) {
    throw new Error('Os vínculos atuais da venda foram alterados e precisam de conferência.')
  }

  const conflito = app.findRecordsByFilter(
    'crm_negociacoes',
    'id != {:id} && (os_id = {:os} || os_instalacao_id = {:os} || (empresa_id = {:perferro} && pedido_bling = {:pedido}))',
    '',
    1,
    0,
    { id: negociacaoId, os: osId, perferro: perferroId, pedido: pedidoNovo },
  )
  if (conflito.length)
    throw new Error('A OS ou o novo pedido já está vinculado a outra negociação.')

  os.set('empresa_id', perferroId)
  os.set('description', [os.getString('description'), historico].filter(Boolean).join('\n\n'))

  neg.set('empresa_id', perferroId)
  neg.set('pedido_bling', pedidoNovo)
  neg.set('pedido_bling_erro', '')
  neg.set('os_instalacao_id', osId)
  neg.set(
    'titulo',
    neg.getString('titulo').replace(/pedido Bling GF 243/i, 'pedido Bling Perferro 1238'),
  )
  neg.set('descricao', [neg.getString('descricao'), historico].filter(Boolean).join('\n\n'))
  // Os hooks de venda já recebem o novo pedido e a OS. O carimbo impede
  // que o fluxo da venda seja reexecutado e gere novos registros.
  if (!neg.getString('fluxo_em')) neg.set('fluxo_em', new Date().toISOString())

  app.save(os)
  app.save(neg)
})
