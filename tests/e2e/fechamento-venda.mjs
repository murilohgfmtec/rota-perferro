import assert from 'node:assert/strict'

export async function verificarFechamento({
  browser, pb, vendedor, signIn, salesEmail, appUrl, origins, empresas, tech, pedidos, controlarResposta, caminhoVisual,
}) {
  for (const url of [appUrl, pb.baseURL, vendedor.baseURL]) {
    assert.equal(new URL(url).hostname, '127.0.0.1', 'A bancada de fechamento só aceita serviços locais.')
  }
  const etapas = pb.collection('crm_etapas')
  const proposta = pb.collection('crm_propostas')
  const negociacoes = pb.collection('crm_negociacoes')
  const equipamentos = pb.collection('equipments')
  const catalogo = pb.collection('catalog_items')
  const contas = [
    { empresa: empresas.perferro, token: 'perferro' },
    { empresa: empresas.pr, token: 'gf', unidade: 1403881 },
    { empresa: empresas.mt, token: 'gf', unidade: 1403903 },
  ]
  for (const { empresa } of contas) {
    await pb.collection('empresa').update(empresa.id, { tecnico_padrao_id: tech.id })
  }
  const enviada = await etapas.create({ nome: 'Orçamento enviado QA', slug: 'orcamento_qa', ativo: true, ordem: 1 })
  const finalizada = await etapas.create({ nome: 'Venda Realizada QA', slug: 'venda_realizada_qa', ativo: true, ordem: 2, eh_ganho: true })
  const produto = await catalogo.create({ type: 'product', name: 'Climatizador de teste', code: 'QA-EQUIP', active: true, bling_produto_id: '51001' })
  const servico = await catalogo.create({ type: 'service', name: 'Manutenção de teste', code: 'QA-SERV', active: true, bling_produto_id: '51002' })
  const peca = await catalogo.create({ type: 'part', name: 'Filtro de teste', code: 'QA-PECA', active: true, bling_produto_id: '51003' })
  const insumo = await catalogo.create({ type: 'product', name: 'Galão de limpeza de teste', code: 'QA-INSUMO', active: true, bling_produto_id: '51004' })
  const comprador = async (nome, digitos) => {
    const base = String(digitos)
    const digito = (num) => {
      const resto = [...num].reduce((soma, n, indice) => soma + Number(n) * (num.length + 1 - indice), 0) % 11
      return resto < 2 ? 0 : 11 - resto
    }
    const parcial = base + digito(base)
    return pb.collection('clients').create({ name: nome, document: parcial + digito(parcial) })
  }
  let sequencia = 214900280
  const item = (record, quantidade) => ({
    catalog_item_id: record.id, descricao: record.name, quantidade, valor_unitario: 49,
  })
  const preparar = async (nome, conta, itens) => {
    const cliente = await comprador('Cliente ' + nome, ++sequencia)
    const neg = await negociacoes.create({
      titulo: nome, descricao: nome, client_id: cliente.id, etapa_id: enviada.id,
      empresa_id: conta.empresa.id, responsavel_id: vendedor.authStore.record.id,
      tipo_servico: 'corretiva', status: 'aberta',
    })
    await proposta.create({
      negociacao_id: neg.id, numero: 'QA-' + neg.id, itens, versao: 1, status: 'aceita',
    })
    return { neg, cliente, conta, nome }
  }
  const uri = ({ neg }) => '/backend/v1/crm/negociacoes/' + neg.id
  const info = (caso) => vendedor.send(uri(caso) + '/fechamento')
  const fechar = (caso, fechamento) => vendedor.send(uri(caso) + '/mover', {
    method: 'POST', body: { etapa_id: finalizada.id, fechamento }, requestKey: null,
  })
  const aparelhos = (caso) => equipamentos.getFullList({
    filter: pb.filter('client_id = {:id}', { id: caso.cliente.id }),
  })
  const criarAparelho = (caso, nome, code) => equipamentos.create({
    name: nome, code, type: 'Climatizador', client_id: caso.cliente.id,
  })
  const os = (id) => pb.collection('service_orders').getOne(id)
  function validarPedido(caso, venda) {
    const enviados = pedidos.filter(({ payload }) => String(payload.observacoes || '').includes(caso.nome))
    assert.equal(enviados.length, 1, caso.nome + ' deve ter somente um POST no Bling simulado')
    const [{ conta, payload, numero }] = enviados
    assert.equal(conta, caso.conta.token)
    assert.equal(venda.pedido_bling, String(numero))
    assert.equal(Object.hasOwn(payload, 'situacao'), false)
    assert.equal(Object.hasOwn(payload, 'situacao_id'), false)
    assert.equal(payload.loja?.unidadeNegocio?.id, caso.conta.unidade)
  }
  async function validarVenda(caso, geraOp) {
    const venda = await negociacoes.getOne(caso.neg.id)
    assert.equal(venda.status, 'ganha')
    const ops = await pb.collection('producao_ordens').getFullList({
      filter: pb.filter('negociacao_id = {:id}', { id: venda.id }),
    })
    assert.equal(ops.length, geraOp ? 1 : 0)
    if (geraOp) assert.equal(ops[0].empresa_id, caso.conta.empresa.id)
    const historico = await pb.collection('crm_interacoes').getFullList({
      filter: pb.filter('negociacao_id = {:id} && tipo = "etapa"', { id: venda.id }),
    })
    assert.equal(historico.filter(({ texto }) => texto.startsWith('Etapa:')).length, 1)
    validarPedido(caso, venda)
    return venda
  }

  const vendaProduto = await preparar('Equipamento instalado QA', contas[0], [item(produto, 2)])
  const respostaLenta = controlarResposta(vendaProduto.nome)
  assert.equal((await info(vendaProduto)).produtos[0].quantidade, 2)
  await assert.rejects(() => fechar(vendaProduto), { status: 400 })
  assert.equal((await aparelhos(vendaProduto)).length, 0)

  const context = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1280, height: 850 } })
  await context.route('**/*', (route) => origins.has(new URL(route.request().url()).origin) ? route.continue() : route.abort())
  try {
    const pagina = await signIn(context, salesEmail)
    let respostaDaVendaTerminou = false
    let confirmacoesDaTela = 0
    pagina.on('request', (req) => {
      if (req.method() === 'POST' && req.url().endsWith(uri(vendaProduto) + '/mover')) confirmacoesDaTela++
    })
    pagina.on('response', (res) => {
      if (res.request().method() === 'POST' && res.url().endsWith(uri(vendaProduto) + '/mover')) {
        respostaDaVendaTerminou = true
      }
    })
    await pagina.evaluate((id) => localStorage.setItem('rota.empresa_ativa', id), contas[0].empresa.id)
    await pagina.goto(appUrl + '/comercial/funil')
    const cartao = pagina.getByText(vendaProduto.nome, { exact: true }).filter({ visible: true })
    await cartao.waitFor()
    await cartao.locator('xpath=../..').getByTitle('Mover de etapa').click()
    const dialogo = pagina.getByRole('dialog', { name: 'Mover negociação' })
    await dialogo.getByRole('combobox').first().click()
    await pagina.getByRole('option', { name: finalizada.nome }).click()
    const confirmar = dialogo.getByRole('button', { name: 'Confirmar venda' })
    const sim = dialogo.getByRole('radio', { name: 'Sim, cadastrar e criar OS de instalação' })
    await sim.waitFor()
    assert.equal(await confirmar.isDisabled(), true)
    await sim.check()
    await confirmar.click()
    await dialogo.waitFor({ state: 'hidden', timeout: 5_000 })
    await pagina.getByText('Venda realizada.', { exact: true }).waitFor()
    assert.equal(respostaDaVendaTerminou, false)
    assert.equal(confirmacoesDaTela, 1)
    assert.equal((await negociacoes.getOne(vendaProduto.neg.id)).status, 'ganha')
    await pagina.getByRole('button', { name: /Venda Realizada QA/ }).first().waitFor()
    await cartao.waitFor()

    await respostaLenta.recebido
    await fechar(vendaProduto, { criar_equipamentos: true })
    await negociacoes.update(vendaProduto.neg.id, { descricao: vendaProduto.nome })
    assert.equal(pedidos.filter(({ payload }) => payload.observacoes === vendaProduto.nome).length, 1)
    const respostaFinal = pagina.waitForResponse((res) =>
      res.request().method() === 'POST' && res.url().endsWith(uri(vendaProduto) + '/mover'),
    )
    respostaLenta.liberar()
    await respostaFinal
    console.log('✓ Funil mostrou a venda enquanto o POST aguardava o Bling; nova tentativa não enviou outro pedido')
  } finally {
    respostaLenta.liberar()
    await context.close()
  }

  await fechar(vendaProduto, { criar_equipamentos: true })
  const venda = await validarVenda(vendaProduto, true)
  const novos = await aparelhos(vendaProduto)
  assert.equal(novos.length, 2)
  assert.equal(new Set(novos.map(({ code }) => code)).size, 2)
  const instalacao = await os(venda.os_instalacao_id)
  assert.equal(instalacao.service_type, 'installation')
  assert.equal(instalacao.empresa_id, empresas.perferro.id)
  assert.deepEqual(new Set(instalacao.equipment_ids), new Set(novos.map(({ id }) => id)))
  console.log('✓ Funil do vendedor: dois equipamentos, uma OS de instalação, uma OP e um pedido Perferro; reenvio sem duplicação')

  const vendaSemCadastro = await preparar('Equipamento sem cadastro QA', contas[1], [item(produto, 1)])
  const dadosAnteriores = await info(vendaSemCadastro)
  const orcamentoAtual = await proposta.getFirstListItem(pb.filter('negociacao_id = {:id}', { id: vendaSemCadastro.neg.id }))
  await proposta.update(orcamentoAtual.id, { itens: [item(produto, 3)] })
  await assert.rejects(() => fechar(vendaSemCadastro, {
    criar_equipamentos: false, referencia_orcamento: dadosAnteriores.referencia_orcamento,
  }), (erro) => /orçamento mudou/i.test(erro.response?.error || erro.message))
  assert.equal((await negociacoes.getOne(vendaSemCadastro.neg.id)).etapa_id, enviada.id)
  await fechar(vendaSemCadastro, {
    criar_equipamentos: false, referencia_orcamento: (await info(vendaSemCadastro)).referencia_orcamento,
  })
  const semCadastro = await validarVenda(vendaSemCadastro, true)
  assert.ok(!semCadastro.os_id && !semCadastro.os_instalacao_id)
  assert.equal((await aparelhos(vendaSemCadastro)).length, 0)
  console.log('✓ Orçamento alterado exigiu nova confirmação; negativa de cadastro abriu OP e pedido GF PR sem instalação')

  const servicoExistente = await preparar('Serviço em dois equipamentos QA', contas[2], [item(servico, 1)])
  const a = await criarAparelho(servicoExistente, 'Aparelho A', 'QA-S-A')
  const b = await criarAparelho(servicoExistente, 'Aparelho B', 'QA-S-B')
  const deOutro = await criarAparelho(vendaSemCadastro, 'Aparelho de outro cliente', 'QA-S-C')
  assert.deepEqual(new Set((await info(servicoExistente)).equipamentos.map(({ id }) => id)), new Set([a.id, b.id]))
  await assert.rejects(() => fechar(servicoExistente, { equipamentos_ids: [deOutro.id] }), { status: 400 })
  await assert.rejects(
    () => vendedor.collection('crm_negociacoes').update(servicoExistente.neg.id, { etapa_id: finalizada.id, status: 'ganha' }),
    { status: 400 },
  )
  assert.equal((await negociacoes.getOne(servicoExistente.neg.id)).etapa_id, enviada.id)
  await fechar(servicoExistente, { equipamentos_ids: [a.id, b.id] })
  const vendaServico = await validarVenda(servicoExistente, false)
  const osServico = await os(vendaServico.os_id)
  assert.deepEqual(new Set(osServico.equipment_ids), new Set([a.id, b.id]))
  assert.equal(osServico.empresa_id, empresas.mt.id)
  console.log('✓ Serviço com dois equipamentos: uma OS vinculada, pedido GF MT e nenhuma OP; seleção de outro cliente bloqueada')

  const vendaSemResposta = await preparar('Pedido aceito com conexão perdida QA', contas[2], [item(produto, 1)])
  const respostaPerdida = controlarResposta(vendaSemResposta.nome, true)
  const primeiraTentativa = fechar(vendaSemResposta, { criar_equipamentos: true })
  await respostaPerdida.recebido
  await fechar(vendaSemResposta, { criar_equipamentos: true })
  respostaPerdida.liberar()
  await primeiraTentativa
  await negociacoes.update(vendaSemResposta.neg.id, { descricao: vendaSemResposta.nome })
  const confirmacaoSemPedido = await vendedor.send(uri(vendaSemResposta) + '/confirmacao')
  assert.equal(confirmacaoSemPedido.fluxo_confirmado, true)
  assert.equal(confirmacaoSemPedido.pedido_estado, 'atencao')
  assert.equal(confirmacaoSemPedido.pedido_bling, '')
  const recibo = await pb.collection('bling_escritas').getFirstListItem(
    pb.filter('chave_envio_crm = {:chave}', { chave: 'crm:venda:' + vendaSemResposta.neg.id }),
  )
  assert.equal(recibo.status, 'indeterminado')
  const enviosSemResposta = pedidos.filter(({ payload }) => payload.observacoes === vendaSemResposta.nome)
  assert.equal(enviosSemResposta.length, 1)
  assert.equal(enviosSemResposta[0].conta, 'gf')
  assert.match(enviosSemResposta[0].payload.observacoesInternas, new RegExp(vendaSemResposta.neg.id))
  console.log('✓ Pedido aceito sem resposta: venda preservada, envio em conferência e novo POST bloqueado')

  const vendaErroGateway = await preparar('Venda gravada com resposta 502 QA', contas[0], [item(produto, 1)])
  const contextoGateway = await browser.newContext({ serviceWorkers: 'block' })
  await contextoGateway.route('**/*', (route) => origins.has(new URL(route.request().url()).origin) ? route.continue() : route.abort())
  let liberarLeituras
  const aguardarGateway = new Promise((resolve) => { liberarLeituras = resolve })
  let postsGateway = 0
  try {
    const pagina = await signIn(contextoGateway, salesEmail)
    await pagina.route('**' + uri(vendaErroGateway) + '/confirmacao', async (route) => {
      if (route.request().method() !== 'GET') return route.fallback()
      await aguardarGateway
      await route.fallback().catch(() => {})
    })
    await pagina.route('**' + uri(vendaErroGateway) + '/mover', async (route) => {
      if (route.request().method() !== 'POST') return route.fallback()
      postsGateway++
      const gravada = await route.fetch({ maxRetries: 0 })
      assert.ok(gravada.ok())
      await route.fulfill({ response: gravada, status: 502, json: { error: 'Falha simulada no gateway' } })
      liberarLeituras()
    })
    await pagina.goto(appUrl + '/comercial/negociacao/' + vendaErroGateway.neg.id)
    await pagina.getByRole('button', { name: 'Mover etapa' }).click()
    const dialogo = pagina.getByRole('dialog', { name: 'Mover negociação' })
    await dialogo.getByRole('combobox').first().click()
    await pagina.getByRole('option', { name: finalizada.nome }).click()
    await dialogo.getByRole('radio', { name: 'Sim, cadastrar e criar OS de instalação' }).check()
    await dialogo.getByRole('button', { name: 'Confirmar venda' }).click()
    await dialogo.waitFor({ state: 'hidden', timeout: 5_000 })
    await pagina.getByText('Venda realizada.', { exact: true }).waitFor()
    assert.equal(postsGateway, 1)
    await validarVenda(vendaErroGateway, true)
    console.log('✓ Resposta 502 do Rota após gravar: leitura confirmou a venda sem repetir pedido ou gravação')
  } finally {
    liberarLeituras()
    await contextoGateway.close()
  }

  const servicoNovo = await preparar('Serviço com cadastro QA', contas[0], [item(servico, 1)])
  await assert.rejects(() => fechar(servicoNovo, { novo_equipamento: { nome: ' ' } }), { status: 400 })
  const contextoDetalhe = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 393, height: 852 } })
  await contextoDetalhe.route('**/*', (route) => origins.has(new URL(route.request().url()).origin) ? route.continue() : route.abort())
  try {
    const pagina = await signIn(contextoDetalhe, salesEmail)
    await pagina.goto(appUrl + '/comercial/negociacao/' + servicoNovo.neg.id)
    await pagina.getByRole('button', { name: 'Mover etapa' }).click()
    const dialogo = pagina.getByRole('dialog', { name: 'Mover negociação' })
    await dialogo.getByRole('combobox').first().click()
    await pagina.getByRole('option', { name: finalizada.nome }).click()
    const confirmar = dialogo.getByRole('button', { name: 'Confirmar venda' })
    const nome = dialogo.getByRole('textbox', { name: 'Nome do equipamento (obrigatório)' })
    await nome.waitFor()
    assert.equal(await confirmar.isDisabled(), true)
    await nome.fill('Climatizador do cliente')
    await dialogo.getByRole('textbox', { name: 'Marca', exact: true }).fill('Marca QA')
    await dialogo.getByRole('textbox', { name: 'Modelo', exact: true }).fill('Modelo QA')
    await dialogo.getByRole('textbox', { name: 'Local de instalação' }).fill('Recepção')
    if (caminhoVisual) await dialogo.screenshot({ path: caminhoVisual })
    await confirmar.click()
    await dialogo.waitFor({ state: 'hidden' })
  } finally {
    await contextoDetalhe.close()
  }
  const vendaNova = await validarVenda(servicoNovo, false)
  const [novo] = await aparelhos(servicoNovo)
  assert.equal((await aparelhos(servicoNovo)).length, 1)
  assert.equal(novo.model, 'Modelo QA')
  assert.equal(novo.location_area, 'Recepção')
  assert.deepEqual((await os(vendaNova.os_id)).equipment_ids, [novo.id])
  console.log('✓ Serviço sem cadastro: um equipamento novo, OS vinculada e pedido em aberto; nenhuma OP')

  const misto = await preparar('Equipamento e manutenção QA', contas[1], [item(produto, 1), item(servico, 1)])
  await fechar(misto, { criar_equipamentos: true, usar_equipamentos_da_venda: true })
  const vendaMista = await validarVenda(misto, true)
  const [equipMisto] = await aparelhos(misto)
  for (const id of [vendaMista.os_id, vendaMista.os_instalacao_id]) {
    assert.deepEqual((await os(id)).equipment_ids, [equipMisto.id])
  }
  console.log('✓ Orçamento misto: OS de instalação e de manutenção ligadas ao equipamento vendido, uma OP e um pedido')

  const revenda = await preparar('Revenda de peça QA', contas[0], [item(peca, 2)])
  await assert.rejects(() => fechar(revenda, {}), (erro) => /Estoque geral insuficiente/.test(erro.response?.error || erro.message))
  assert.equal((await negociacoes.getOne(revenda.neg.id)).etapa_id, enviada.id)
  await pb.collection('stock_items').create({ catalog_item_id: peca.id, stock_type: 'team', quantity: 2 })
  await fechar(revenda, {})
  const vendaRevenda = await validarVenda(revenda, true)
  assert.ok(!vendaRevenda.os_id && !vendaRevenda.os_instalacao_id)
  console.log('✓ Revenda de peça: validação de estoque preservada e nenhuma OS gerada')

  const revendaInsumo = await preparar('Revenda de produto genérico QA', contas[1], [item(insumo, 2)])
  const revendedor = await pb.collection('crm_revendedores').create({ nome: 'Revendedor QA', ativo: true })
  await negociacoes.update(revendaInsumo.neg.id, { revendedor_id: revendedor.id })
  assert.equal((await info(revendaInsumo)).produtos.length, 0)
  await assert.rejects(() => fechar(revendaInsumo, {}), (erro) => /Estoque geral insuficiente/.test(erro.response?.error || erro.message))
  assert.equal((await negociacoes.getOne(revendaInsumo.neg.id)).etapa_id, enviada.id)
  await pb.collection('stock_items').create({ catalog_item_id: insumo.id, stock_type: 'team', quantity: 2 })
  await fechar(revendaInsumo, {})
  const vendaInsumo = await validarVenda(revendaInsumo, true)
  assert.ok(!vendaInsumo.os_id && !vendaInsumo.os_instalacao_id)
  assert.equal((await aparelhos(revendaInsumo)).length, 0)
  console.log('✓ Produto genérico: estoque validado, OP e pedido GF PR, sem cadastro nem instalação')

  const semConta = await pb.collection('empresa').create({ apelido: 'Empresa sem conta fiscal QA', ativa: true })
  const vendaSemConta = await preparar('Venda com conta fiscal desconhecida QA', { empresa: semConta }, [item(produto, 1)])
  await fechar(vendaSemConta, { criar_equipamentos: false })
  const confirmacaoSemConta = await vendedor.send(uri(vendaSemConta) + '/confirmacao')
  assert.equal(confirmacaoSemConta.fluxo_confirmado, true)
  assert.equal(confirmacaoSemConta.pedido_estado, 'atencao')
  assert.equal(pedidos.some(({ payload }) => payload.observacoes === vendaSemConta.nome), false)
  console.log('✓ Empresa sem conta fiscal identificada preservou a venda sem mandar pedido à Perferro')

  const vendaForaDaEmpresa = await preparar('Peça fora da empresa QA', contas[2], [item(peca, 1)])
  await pb.collection('users').update(vendedor.authStore.record.id, { empresas: [empresas.perferro.id] })
  await assert.rejects(() => info(vendaForaDaEmpresa), { status: 403 })
  await assert.rejects(() => vendedor.send(uri(vendaForaDaEmpresa) + '/confirmacao'), { status: 403 })
  await assert.rejects(() => fechar(vendaForaDaEmpresa, {}), { status: 403 })
  await assert.rejects(() => vendedor.collection('crm_negociacoes').update(vendaForaDaEmpresa.neg.id, {
    etapa_id: finalizada.id, status: 'ganha',
  }), { status: 403 })
  assert.equal((await negociacoes.getOne(vendaForaDaEmpresa.neg.id)).etapa_id, enviada.id)
  assert.equal(pedidos.some(({ payload }) => String(payload.observacoes || '').includes(vendaForaDaEmpresa.nome)), false)
  console.log('✓ Vendedor restrito a outra empresa não concluiu a venda de peça por nenhuma entrada')
}
