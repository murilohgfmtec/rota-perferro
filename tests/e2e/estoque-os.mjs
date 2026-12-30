import assert from 'node:assert/strict'

export async function verificarEstornoDaOs({ pb, operator, tecnico, createOrder, peca, saldoTecnico }) {
  const estoque = pb.collection('stock_items')
  const ordens = operator.collection('service_orders')
  const relatorios = tecnico.collection('service_reports')
  const options = { query: { movimentar_estoque: '1' } }
  const saldo = async () => (await estoque.getOne(saldoTecnico.id)).quantity
  const item = { catalogItemId: peca.id, quantity: 1, name: peca.name }
  await assert.rejects(
    tecnico.collection('stock_items').update(saldoTecnico.id, { quantity: 99 }),
    error => [403, 404].includes(error.status),
  )

  await estoque.update(saldoTecnico.id, { quantity: 2 })
  const ordem = await createOrder('9993')
  const relatorio = await relatorios.create({
    service_order_id: ordem.id, technician_id: ordem.technician_id, items_used: [item],
  }, options)
  assert.equal(await saldo(), 1)
  assert.equal(Object.hasOwn(relatorio, 'stock_movement_receipt'), false)
  await ordens.update(ordem.id, { status: 'canceled' }, options)
  await ordens.update(ordem.id, { status: 'canceled' }, options)
  assert.equal(await saldo(), 2)
  assert.equal((await operator.collection('service_reports').getOne(relatorio.id)).items_used.length, 1)
  await ordens.update(ordem.id, { status: 'open' }, options)
  await relatorios.update(relatorio.id, { items_used: [] }, options)
  assert.equal(await saldo(), 2)
  console.log('✓ Cancelar duas vezes e retirar depois da reabertura não devolveu a peça duas vezes')

  await relatorios.update(relatorio.id, { items_used: [item] }, options)
  assert.equal(await saldo(), 1)
  await operator.collection('service_reports').delete(relatorio.id, options)
  assert.equal(await saldo(), 2)
  console.log('✓ Exclusão do relatório só devolveu a peça com baixa registrada')

  const ordemLegada = await createOrder('9994')
  const legado = await operator.collection('service_reports').create({
    service_order_id: ordemLegada.id, technician_id: ordemLegada.technician_id, items_used: [item],
  })
  assert.equal(await saldo(), 2)
  await ordens.update(ordemLegada.id, { status: 'canceled' }, options)
  await operator.collection('service_reports').delete(legado.id, options)
  assert.equal(await saldo(), 2)
  console.log('✓ OS antiga sem comprovante de baixa não gerou crédito ao cancelar ou excluir')

  const ordemClienteAntigo = await createOrder('9995')
  await relatorios.create({
    service_order_id: ordemClienteAntigo.id,
    technician_id: ordemClienteAntigo.technician_id,
    items_used: [item],
  }, options)
  assert.equal(await saldo(), 1)
  await tecnico.collection('service_orders').update(ordemClienteAntigo.id, { status: 'canceled' })
  assert.equal(await saldo(), 2)
  console.log('✓ Cliente antigo sem edição de estoque também estornou a baixa comprovada no cancelamento')
}
