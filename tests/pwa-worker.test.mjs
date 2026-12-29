import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import vm from 'node:vm'

const origem = 'https://rota.example'
const worker = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8')
const appHtml = '<div id="root"></div><script src="/assets/index-ab_cd-12.js"></script>'
const html = (text, status = 200) => new Response(text, {
  status, headers: { 'Content-Type': 'text/html' },
})
const semRede = async () => { throw new Error('Rede simulada indisponível') }

function iniciar({ fetch = semRede, cache = {}, falhaCache = false } = {}) {
  const handlers = new Map()
  const entradas = new Map(Object.entries(cache).map(([nome, valores]) => [nome, new Map(Object.entries(valores))]))
  const caminho = (request) => new URL(typeof request === 'string' ? request : request.url, origem).pathname
  async function buscar(request, { cacheName } = {}) {
    if (falhaCache) throw new Error('Cache indisponível')
    const stores = cacheName ? [entradas.get(cacheName)] : [...entradas.values()]
    return stores.map((store) => store?.get(caminho(request))).find(Boolean)?.clone()
  }
  const removidos = []
  vm.runInNewContext(worker, {
    URL, Response, Request, AbortController, Uint8Array, fetch, setTimeout, clearTimeout,
    self: {
      location: { origin: origem }, skipWaiting: async () => {},
      clients: { claim: async () => {} },
      addEventListener: (evento, listener) => handlers.set(evento, listener),
    },
    caches: {
      match: buscar,
      keys: async () => [...entradas.keys()],
      delete: async (nome) => { removidos.push(nome); return entradas.delete(nome) },
      open: async (nome) => {
        if (falhaCache) throw new Error('Cache indisponível')
        if (!entradas.has(nome)) entradas.set(nome, new Map())
        return {
          match: (request) => buscar(request, { cacheName: nome }),
          put: async (request, response) => entradas.get(nome).set(caminho(request), response.clone()),
          addAll: async () => {},
        }
      },
    },
  })
  return {
    removidos,
    async disparar(evento) {
      let pendente
      handlers.get(evento)({ waitUntil: (promise) => { pendente = promise } })
      await pendente
    },
    async acessar(path, options = {}) {
      let resposta
      const tarefas = []
      handlers.get('fetch')({
        request: { url: new URL(path, origem).href, method: 'GET', mode: 'navigate', ...options },
        respondWith: (promise) => { resposta = promise },
        waitUntil: (promise) => tarefas.push(promise),
      })
      const resultado = await resposta
      await Promise.all(tarefas)
      return resultado
    },
  }
}

test('Cache frio: falha de rede retorna uma página de indisponibilidade válida', async () => {
  const resposta = await iniciar().acessar('/servicos')
  assert.ok(resposta instanceof Response)
  assert.equal(resposta.status, 503)
  assert.match(await resposta.text(), /Sem conexão/)
})

test('HTTP 502: reabre com HTML e arquivos de uma instalação anterior do Rota', async () => {
  const sw = iniciar({
    fetch: async () => html('Gateway indisponível', 502),
    cache: {
      'rota-perferro-v4': {
        '/': html(appHtml),
        '/assets/index-ab_cd-12.js': new Response('codigo da instalação anterior', {
          headers: { 'Content-Type': 'text/javascript' },
        }),
      },
    },
  })
  assert.equal(await (await sw.acessar('/servicos')).text(), appHtml)
  const asset = await sw.acessar('/assets/index-ab_cd-12.js', { mode: 'same-origin' })
  assert.equal(await asset.text(), 'codigo da instalação anterior')
})

test('Um HTML salvo no lugar do JavaScript não é tratado como aplicativo completo', async () => {
  const sw = iniciar({
    cache: { 'rota-perferro-v4': { '/': html(appHtml), '/assets/index-ab_cd-12.js': html(appHtml) } },
  })
  assert.equal((await sw.acessar('/servicos')).status, 503)
})

test('Rede disponível: preserva um 404 de navegação', async () => {
  const resposta = await iniciar({ fetch: async () => html('Endereço inexistente', 404) }).acessar('/inexistente')
  assert.equal(resposta.status, 404)
  assert.equal(await resposta.text(), 'Endereço inexistente')
})

test('Cache indisponível: ainda entrega uma resposta de navegação legível', async () => {
  const resposta = await iniciar({ falhaCache: true }).acessar('/servicos')
  assert.ok(resposta instanceof Response)
  assert.match(await resposta.text(), /Sem conexão/)
})

test('Ativar o worker não apaga um cache de outro aplicativo da origem', async () => {
  const sw = iniciar({ cache: { 'outro-aplicativo': {}, 'rota-perferro-v4': {} } })
  await sw.disparar('activate')
  assert.equal(sw.removidos.includes('outro-aplicativo'), false)
})

test('O worker não intercepta API, outro domínio ou gravações', async () => {
  const sw = iniciar()
  assert.equal(await sw.acessar('/api/collections/service_orders'), undefined)
  assert.equal(await sw.acessar('/backend/v1/crm/negociacoes'), undefined)
  assert.equal(await sw.acessar('https://api.example/servicos'), undefined)
  assert.equal(await sw.acessar('/servicos', { method: 'POST' }), undefined)
})
