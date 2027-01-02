import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import PocketBase from 'pocketbase'
import { build, preview } from 'vite'
import { blingSimulado, apontarParaBlingSimulado } from '../tests/e2e/bling-simulado-fechamento.mjs'
import { verificarFechamento } from '../tests/e2e/fechamento-venda.mjs'

const raiz = fileURLToPath(new URL('../', import.meta.url))
const executavel = process.env.ROTA_QA_POCKETBASE_BIN
assert.ok(executavel, 'Defina ROTA_QA_POCKETBASE_BIN com o executável PocketBase da bancada.')
const { chromium } = process.env.ROTA_QA_PLAYWRIGHT
  ? await import(pathToFileURL(path.resolve(process.env.ROTA_QA_PLAYWRIGHT)).href)
  : await import('playwright')

function portaLocal() {
  return new Promise((resolve, reject) => {
    const socket = createServer().once('error', reject)
    socket.listen(0, '127.0.0.1', () => {
      const { port } = socket.address()
      socket.close((erro) => erro ? reject(erro) : resolve(port))
    })
  })
}

async function importarSchema(pb) {
  const { collections } = JSON.parse(await readFile(path.join(raiz, 'src/lib/pocketbase/schema.json'), 'utf8'))
  const incluir = [
    'users', 'empresa', 'clients', 'catalog_items', 'equipments', 'stock_items',
    'service_orders', 'service_reports', 'questionnaire_templates', 'feriados', 'crm_revendedores',
    'crm_etapas', 'crm_origens', 'crm_motivos_perda', 'crm_negociacoes', 'crm_negociacao_equipamentos',
    'crm_interacoes', 'crm_tarefas', 'crm_propostas', 'crm_relatorios', 'bling_config', 'bling_escritas',
    'producao_ordens', 'consertos', 'conserto_etapas', 'conserto_ciencia',
  ]
  const ids = new Map(incluir.map((nome, i) => [nome, 'qalocal' + String(i).padStart(8, '0')]))
  ids.set('users', (await pb.collections.getOne('users')).id)
  const multi = { empresas: 3, equipment_ids: 99, photos: 500, preparation_photos: 100, fotos: 6 }
  const schema = collections.filter(({ name }) => ids.has(name)).map(({ name, type, apiRules, indexes, fields }) => ({
    id: ids.get(name), name, type, indexes: indexes || [],
    ...Object.fromEntries(Object.entries(apiRules).map(([op, regra]) => [op + 'Rule', regra])),
    fields: fields.filter((campo) => !campo.system).map((campo) => {
      const { name, type, required } = campo
      const definicao = { name, type, required }
      if (type === 'relation') {
        definicao.collectionId = ids.get(campo.collectionRef)
        definicao.maxSelect = multi[name] || 1
        assert.ok(definicao.collectionId, 'Relação ausente: ' + name)
      }
      if (type === 'select') Object.assign(definicao, { maxSelect: 1, values: campo.selectValues })
      if (type === 'autodate') {
        definicao.onCreate = campo.autodateTriggers.includes('onCreate')
        definicao.onUpdate = campo.autodateTriggers.includes('onUpdate')
      }
      if (type === 'file') Object.assign(definicao, { maxSelect: multi[name] || 1, maxSize: 10485760 })
      return definicao
    }),
  }))
  await pb.collections.import(schema, false)
}

const prefixo = path.join(raiz, 'qa.local')
await mkdir(prefixo, { recursive: true })
const pasta = await mkdtemp(path.join(prefixo, 'venda-'))
const dbAddress = '127.0.0.1:' + await portaLocal()
const dbUrl = 'http://' + dbAddress
const appPort = await portaLocal()
const appUrl = 'http://127.0.0.1:' + appPort
const hooks = path.join(pasta, 'hooks')
const migracoes = path.join(pasta, 'migrations')
const db = path.join(pasta, 'data')
const senha = randomUUID()
const emailAdmin = 'admin@rota.example'
const salesEmail = 'vendedor@rota.example'
const origemHooks = path.join(raiz, 'pocketbase/hooks')
const argumentos = ['--dir=' + db, '--hooksDir=' + hooks, '--migrationsDir=' + migracoes, '--automigrate=false']

let simulacao, servidor, web, browser
async function iniciarServidor() {
  servidor = spawn(executavel, ['serve', ...argumentos, '--http=' + dbAddress, '--origins=' + appUrl], { stdio: 'ignore' })
  for (let i = 0; i < 60; i++) {
    const resposta = await fetch(dbUrl + '/api/health').catch(() => null)
    if (resposta?.ok) return
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  throw new Error('O PocketBase local não respondeu.')
}

async function pararServidor() {
  if (!servidor || servidor.exitCode !== null || servidor.signalCode !== null) return
  await new Promise((resolve) => {
    servidor.once('exit', resolve)
    servidor.kill()
  })
}

try {
  await mkdir(hooks)
  await mkdir(migracoes)
  simulacao = await blingSimulado()
  for (const nome of [
    'empresa_por_usuario', 'equipe', 'os_conflito', 'os_regras',
    'crm_negociacoes', 'crm_negociacao_detalhe', 'crm_confirmacao_venda', 'crm_propostas', 'crm_fluxo', 'crm_fluxo_gatilho',
    'crm_agenda', 'crm_tarefas', 'crm_agendar', 'producao_ordens',
  ]) {
    const fonte = await readFile(path.join(origemHooks, nome + '.js'), 'utf8')
    assert.doesNotMatch(fonte, /\$(?:http|secrets|ai)\b|\b(?:cronAdd|require)\s*\(/, nome)
    await writeFile(path.join(hooks, nome + '.pb.js'), fonte)
  }
  for (const [nome, conta] of [['crm_venda_pedido_bling', 'perferro'], ['crm_venda_gf', 'gf']]) {
    const fonte = await readFile(path.join(origemHooks, nome + '.js'), 'utf8')
    await writeFile(path.join(hooks, nome + '.pb.js'), apontarParaBlingSimulado(fonte, simulacao, conta))
  }

  const inicializar = spawnSync(executavel, ['superuser', 'create', 'root@rota.example', senha, ...argumentos])
  assert.equal(inicializar.status, 0, 'Não foi possível iniciar a base descartável.')
  await iniciarServidor()
  const pb = new PocketBase(dbUrl)
  await pb.collection('_superusers').authWithPassword('root@rota.example', senha)
  await importarSchema(pb)
  await pararServidor()
  const mig = '0139_trava_envio_bling_crm.js'
  await writeFile(path.join(migracoes, mig), await readFile(path.join(raiz, 'pocketbase/migrations', mig)))
  const schema = spawnSync(executavel, ['migrate', 'up', ...argumentos], { encoding: 'utf8' })
  assert.equal(schema.status, 0, schema.stderr || schema.stdout || 'A migration da trava não foi aplicada.')
  await iniciarServidor()
  const criarUsuario = (email, name, role) => pb.collection('users').create({ email, name, role, active: true, password: senha, passwordConfirm: senha })
  await criarUsuario(emailAdmin, 'Administrador QA', 'admin')
  const tech = await criarUsuario('tecnico@rota.example', 'Técnico QA', 'technician')
  await criarUsuario(salesEmail, 'Vendedor QA', 'sales')
  const empresas = {}
  for (const [chave, apelido, cnpj, ordem] of [
    ['perferro', 'Perferro QA', '22.159.872/0001-30', 1],
    ['pr', 'GF PR QA', '48.059.076/0001-19', 2],
    ['mt', 'GF MT QA', '48.059.076/0002-08', 3],
  ]) {
    empresas[chave] = await pb.collection('empresa').create({ apelido, cnpj, ordem, ativa: true })
  }

  process.env.VITE_POCKETBASE_URL = dbUrl
  const buildConfig = { outDir: path.join(pasta, 'dist') }
  await build({ root: raiz, build: buildConfig })
  web = await preview({ root: raiz, build: buildConfig, preview: { host: '127.0.0.1', port: appPort, strictPort: true } })
  browser = await chromium.launch({ headless: true, ...(process.env.ROTA_QA_CHROME ? { channel: 'chrome' } : {}) })
  const vendedor = new PocketBase(dbUrl)
  await vendedor.collection('users').authWithPassword(salesEmail, senha)
  const signIn = async (contexto, email) => {
    const pagina = await contexto.newPage()
    await pagina.goto(appUrl + '/login')
    await pagina.locator('#email').fill(email)
    await pagina.locator('#password').fill(senha)
    await pagina.locator('button[type=submit]').click()
    await pagina.waitForURL((url) => url.pathname !== '/login')
    return pagina
  }
  await verificarFechamento({
    browser, pb, vendedor, signIn, salesEmail, appUrl, origins: new Set([dbUrl, appUrl]), empresas, tech,
    pedidos: simulacao.pedidos, controlarResposta: simulacao.controlarResposta,
    caminhoVisual: process.env.ROTA_QA_CAPTURA_VENDA,
  })
} finally {
  await browser?.close()
  if (web) await new Promise((resolve) => web.httpServer.close(resolve))
  await pararServidor()
  await simulacao?.fechar()
  assert.equal(path.dirname(pasta), prefixo)
  await rm(pasta, { recursive: true, maxRetries: 4, retryDelay: 150 })
}
