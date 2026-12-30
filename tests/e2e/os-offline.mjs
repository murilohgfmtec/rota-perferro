import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'

export async function verificarOsBaixada({
  browser, appUrl, origins, pb, techEmail, signIn, createOrder, waitFor, orderOutraEmpresa, outroEmail, caminhoPdf,
  peca, saldoTecnico,
}) {
  const order = await createOrder('9985')
  const context = await browser.newContext({
    serviceWorkers: 'allow', isMobile: true, hasTouch: true, viewport: { width: 393, height: 852 },
    timezoneId: 'America/Sao_Paulo',
  })
  await context.route('**/*', route => origins.has(new URL(route.request().url()).origin)
    ? route.continue()
    : route.abort())
  try {
    const page = await signIn(context, techEmail)
    const detailUrl = appUrl + '/servicos/' + order.id
    const list = appUrl + '/servicos'
    await page.waitForFunction(() => !!navigator.serviceWorker.controller)
    await page.goto(list)
    const card = page.getByText(order.order_number, { exact: true })
    await card.waitFor()
    await page.getByRole('button', { name: 'Baixar minhas OS' }).click()
    await page.getByText(/OS guardada\(s\) no aparelho\. Já pode trabalhar/).waitFor()

    const foto = { name: 'teste.png', mimeType: 'image/png', buffer: await page.screenshot() }
    const reports = () => pb.collection('service_reports').getFullList({
      filter: pb.filter('service_order_id = {:id}', { id: order.id }),
    })
    await context.setOffline(true)
    await page.reload()
    await card.click()
    await page.getByText(/Sem internet — esta é a cópia guardada no aparelho/).waitFor()
    await page.getByRole('button', { name: /Executar \/ Preencher relatório/ }).click()
    await page.getByRole('button', { name: 'Iniciar OS', exact: true }).first().click()
    await page.getByRole('button', { name: 'Conforme', exact: true }).click()
    await page.locator('input[type=file]').last().setInputFiles(foto)
    await page.getByRole('button', { name: 'Confirmar Preparação e Iniciar OS' }).click()
    await page.getByRole('button', { name: 'Pausar', exact: true }).first().waitFor()
    await page.getByText(/Salvo no aparelho\. Ainda não foi enviado/).waitFor({ state: 'hidden' })
    assert.equal((await pb.collection('service_orders').getOne(order.id)).status, 'open')
    assert.equal((await reports()).length, 0)
    console.log('✓ Abriu pela lista em modo avião e registrou a preparação com foto no aparelho')

    const resumo = 'Parecer de campo registrado sem conexão.'
    const campo = page.getByPlaceholder('Descreva o serviço executado de forma geral nesta OS...')
    await campo.fill(resumo)
    if (peca) {
      await page.getByText(peca.name, { exact: true }).first().click()
      await page.getByRole('button', { name: 'Adicionar à OS', exact: true }).click()
    }
    await page.locator('input[type=file]').first().setInputFiles(foto)
    await page.getByText('1 foto(s)', { exact: true }).waitFor()
    await page.getByRole('button', { name: 'Salvar Rascunho', exact: true }).first().click()
    await page.getByText(/Salvo no aparelho\. Ainda não foi enviado/).first().waitFor()
    await page.reload()
    await campo.waitFor()
    assert.equal(await campo.inputValue(), resumo)
    await page.getByRole('button', { name: 'Finalizar e guardar no aparelho' }).click()
    await page.waitForURL(detailUrl)
    await page.getByRole('button', { name: 'Imprimir / Gerar PDF' }).click()
    await page.getByText('Relatório gerado offline. Pendente de sincronização.', { exact: true }).waitFor()
    await page.locator('.rpt-card').getByText(resumo, { exact: true }).waitFor()
    await page.waitForFunction(() => Array.from(document.querySelectorAll('.rpt-card img'))
      .filter((img) => img.src.startsWith('data:image/') && img.complete && img.naturalWidth > 0).length >= 2)
    const pdf = await page.pdf({ path: caminhoPdf, format: 'A4', printBackground: true })
    assert.equal(pdf.subarray(0, 4).toString(), '%PDF')
    if (caminhoPdf) {
      const extraido = spawnSync('pdftotext', [caminhoPdf, '-'], { encoding: 'utf8' })
      if (!extraido.error) {
        assert.equal(extraido.status, 0)
        assert.match(extraido.stdout, /Pendente de sincroniza/)
        assert.match(extraido.stdout, /Parecer de campo registrado sem/)
      }
    }
    console.log('✓ Rascunho reabriu sem rede; PDF offline contém parecer e foto de preparação')
    if (saldoTecnico) {
      assert.equal((await pb.collection('stock_items').getOne(saldoTecnico.id)).quantity, saldoTecnico.quantity)
      await page.locator('.rpt-card').getByText(peca.name, { exact: true }).waitFor()
    }

    let posts = 0
    await context.route(/\/api\/collections\/service_reports\/records(?:\?|$)/, async route => {
      if (route.request().method() !== 'POST') return route.fallback()
      posts++
      if (posts !== 1) return route.fallback()
      const resposta = await route.fetch()
      assert.equal(resposta.ok(), true)
      await route.abort('failed')
    })
    await context.setOffline(false)
    const extra = await context.newPage()
    await Promise.all([page.goto(list), extra.goto(list)])
    await waitFor(
      () => pb.collection('service_orders').getOne(order.id),
      item => item?.status === 'finished',
    )
    const enviados = await reports()
    assert.equal(enviados.length, 1)
    assert.equal(enviados[0].technical_summary, resumo)
    assert.equal(enviados[0].preparation_photos.length, 1)
    assert.equal(enviados[0].photos.length, 1)
    assert.equal(posts, 1)
    if (saldoTecnico) {
      assert.equal(enviados[0].items_used.find((item) => item.catalogItemId === peca.id)?.quantity, 1)
      assert.equal((await pb.collection('stock_items').getOne(saldoTecnico.id)).quantity, saldoTecnico.quantity - 1)
      console.log('✓ Peça escolhida em modo avião: estoque baixou uma vez no envio confirmado')
    }
    await extra.close()
    console.log('✓ Duas abas e perda da resposta do POST: um relatório, dois anexos distintos e OS finalizada')

    const legada = await createOrder('9990')
    await page.goto(list)
    await page.getByRole('button', { name: 'Baixar minhas OS' }).click()
    await page.getByText(/OS guardada\(s\) no aparelho\. Já pode trabalhar/).waitFor()
    await context.setOffline(true)
    await page.evaluate(({ id, fotoBase64 }) => new Promise((resolve, reject) => {
      const req = indexedDB.open('rota-perferro-offline')
      req.onerror = () => reject(req.error)
      req.onsuccess = () => {
        const db = req.result
        const tx = db.transaction(['os', 'fila', 'fotos'], 'readwrite')
        const consulta = tx.objectStore('os').get(id)
        consulta.onsuccess = () => {
          const copia = consulta.result
          const tecnico = copia.ordem.technician_id
          const payload = { service_order_id: id, technician_id: tecnico, technical_summary: 'Rascunho da v659' }
          tx.objectStore('os').put({ ...copia, relatorio: { ...copia.relatorio, ...payload, _offlinePendente: true } })
          tx.objectStore('fila').put({
            id: id + '-relatorio', osId: id, tipo: 'relatorio', payload,
            baseUpdated: copia.baseUpdated, criadoEm: new Date().toISOString(), tentativas: 0,
          })
          const blob = new Blob([Uint8Array.from(atob(fotoBase64), char => char.charCodeAt(0))], { type: 'image/png' })
          tx.objectStore('fotos').put({ id: id + ':local:1', tipo: blob.type, blob })
        }
        tx.oncomplete = () => { db.close(); resolve() }
        tx.onabort = () => { db.close(); reject(tx.error) }
      }
    }), { id: legada.id, fotoBase64: foto.buffer.toString('base64') })
    await page.goto(list + '/' + legada.id + '/executar')
    await campo.fill('Rascunho da v659 revisado offline')
    await page.getByRole('button', { name: 'Salvar Rascunho', exact: true }).first().click()
    await page.getByText(/Salvo no aparelho\. Ainda não foi enviado/).waitFor()
    await context.setOffline(false)
    await page.goto(list)
    const historico = await waitFor(
      () => pb.collection('service_reports').getFullList({ filter: pb.filter('service_order_id = {:id}', { id: legada.id }) }),
      rows => rows?.[0]?.technical_summary === 'Rascunho da v659 revisado offline',
    )
    assert.equal(historico.length, 1)
    assert.equal(historico[0].photos.length, 1)
    console.log('✓ Rascunho com foto da v659 foi reeditado e enviado sem perder o anexo')

    if (saldoTecnico) {
      const ordemSemSaldo = await createOrder('9991')
      const ordens = pb.collection('service_orders')
      const estoque = pb.collection('stock_items')
      const relatorios = pb.collection('service_reports')
      const filtro = pb.filter('service_order_id = {:id}', { id: ordemSemSaldo.id })
      const ficha = list + '/' + ordemSemSaldo.id
      await page.goto(list)
      await page.getByRole('button', { name: 'Baixar minhas OS' }).click()
      await page.getByText(/OS guardada\(s\) no aparelho\. Já pode trabalhar/).waitFor()
      await context.setOffline(true)
      await page.goto(ficha + '/executar')
      await page.getByRole('button', { name: 'Iniciar OS', exact: true }).first().click()
      await page.getByRole('button', { name: 'Conforme', exact: true }).click()
      await page.locator('input[type=file]').last().setInputFiles(foto)
      await page.getByRole('button', { name: 'Confirmar Preparação e Iniciar OS' }).click()
      await page.getByText(peca.name, { exact: true }).first().click()
      await page.getByRole('button', { name: 'Adicionar à OS', exact: true }).click()
      await page.getByRole('button', { name: 'Finalizar e guardar no aparelho' }).click()
      await page.waitForURL(ficha)
      await estoque.update(saldoTecnico.id, { quantity: 0 })
      await context.setOffline(false)
      await page.goto(list)
      await page.getByText(/Não há saldo disponível para movimentar/).waitFor()
      assert.equal((await ordens.getOne(ordemSemSaldo.id)).status, 'open')
      assert.equal((await relatorios.getFullList({ filter: filtro })).length, 0)
      assert.equal((await estoque.getOne(saldoTecnico.id)).quantity, 0)
      await estoque.update(saldoTecnico.id, { quantity: 1 })
      await page.getByRole('button', { name: 'Enviar agora' }).click()
      await waitFor(() => ordens.getOne(ordemSemSaldo.id), item => item?.status === 'finished')
      assert.equal((await relatorios.getFullList({ filter: filtro })).length, 1)
      assert.equal((await estoque.getOne(saldoTecnico.id)).quantity, 0)
      console.log('✓ Saldo indisponível manteve a fila e não gravou relatório; reposição permitiu um único envio')
    }

    if (orderOutraEmpresa && outroEmail) {
      await page.evaluate(id => localStorage.setItem('rota.empresa_ativa', id), orderOutraEmpresa.empresa_id)
      await page.goto(list)
      await page.getByText(orderOutraEmpresa.order_number, { exact: true }).waitFor()
      await page.getByRole('button', { name: 'Baixar minhas OS' }).click()
      await page.getByText(/OS guardada\(s\) no aparelho\. Já pode trabalhar/).waitFor()
      await page.evaluate(id => localStorage.setItem('rota.empresa_ativa', id), order.empresa_id)
      await page.goto(list)
      await page.getByRole('button', { name: 'Baixar minhas OS' }).click()
      await page.getByText(/OS guardada\(s\) no aparelho\. Já pode trabalhar/).waitFor()
      await context.setOffline(true)
      await page.goto(appUrl + '/servicos/' + orderOutraEmpresa.id)
      await page.getByText(/esta OS não está guardada no aparelho/).first().waitFor()
      await context.setOffline(false)
      await page.goto(appUrl + '/login')
      // Uma nova sessão no mesmo armazenamento simula um aparelho compartilhado.
      await page.evaluate(() => localStorage.removeItem('pocketbase_auth'))
      await page.reload()
      const outro = await signIn(context, outroEmail)
      await outro.goto(list)
      await context.setOffline(true)
      await outro.reload()
      await outro.getByText('Nenhuma ordem de serviço baixada para esta empresa').waitFor()
      await outro.goto(detailUrl + '/relatorio')
      await outro.getByText('Não foi possível carregar o relatório desta ordem de serviço.').waitFor()
      console.log('✓ Cópia local inacessível em outra empresa ou em sessão de outro técnico')
    }
  } finally {
    await context.close()
  }
}
