import PocketBase from 'pocketbase'
import { empresaAtivaIdSincrono } from '@/lib/empresaAtiva'
import { PRAZO_LEITURA } from '@/lib/prazoRequisicao'

const pb = new PocketBase(import.meta.env.VITE_POCKETBASE_URL)
pb.autoCancellation(false)

/**
 * Sessão inválida não pode se disfarçar de "sistema vazio".
 *
 * Aconteceu de verdade em 18/11/2026: o dono trocou a própria senha, o token da
 * sessão aberta deixou de valer, e o PocketBase passou a responder **200 com
 * lista vazia** para as coleções (401 só em rota que exige login de verdade).
 * O app continuou achando que havia sessão, mostrou todas as telas sem nenhum
 * registro, e parecia que clientes, equipamentos e histórico tinham sido
 * apagados. Não tinham: era a sessão.
 *
 * Aqui, qualquer 401 derruba a sessão local e leva para o login explicando o
 * motivo. As telas nunca mais ficam "vazias" por sessão velha.
 */
pb.afterSend = function (response, data) {
  if (response.status === 401 && pb.authStore.isValid) {
    pb.authStore.clear()
    if (!window.location.pathname.startsWith('/login')) {
      window.location.replace('/login?sessao=expirada')
    }
  }
  return data
}

/**
 * EMPRESA ATIVA VAI JUNTO EM TODO REGISTRO NOVO (dono, 17/12/2026).
 *
 * Pedido: "Existe a GF CLIMATIZACAO matriz no Parana e filial em Mato Grosso.
 * Alguns pedidos de servicos e de produtos sao feitos no CNPJ da GF e nao da
 * perferro... quero escolher de quem sera esse pedido ou OS."
 *
 * ---------------------------------------------------------------------------
 * POR QUE AQUI, E NÃO EM CADA TELA
 *
 * Se cada tela tivesse de lembrar de mandar `empresa_id`, a primeira que
 * esquecesse criaria registro sem empresa — e registro sem empresa volta a ser
 * exatamente o problema que o dono quis resolver. Este é o ponto por onde TODA
 * requisição passa.
 *
 * POR QUE SÓ NO `create` (POST SEM id NO CAMINHO):
 * - no `update`, sobrescrever a empresa de um registro antigo moveria dado
 *   fiscal de lugar sem ninguém pedir. Empresa de registro existente só muda
 *   quando a pessoa edita o campo de propósito;
 * - em rota de backend (`/backend/v1/...`) não mexo: o hook do servidor é dono
 *   daquela escrita.
 *
 * POR QUE NÃO SOBRESCREVO `empresa_id` QUE JÁ VEIO:
 * se a tela mandou o campo (importação, correção manual), a escolha dela manda.
 * Aqui é um preenchimento de vazio, não uma reclassificação.
 * ---------------------------------------------------------------------------
 *
 * ⚠ CORRIGIDO EM 18/12/2026 — ESTE BLOCO JÁ FALHOU EM SILÊNCIO UMA VEZ
 *
 * DEFEITO MEDIDO: com a GF MT selecionada, um cliente foi cadastrado e gravado
 * com `empresa_id` VAZIO. O cliente saiu da lista (que filtra por empresa) e
 * virou órfão.
 *
 * CAUSA RAIZ: a versão do cliente do PocketBase usada aqui faz
 *   `const opts = Object.assign({}, await beforeSend(url, options))`
 * e só aplica o resultado quando ele traz `url` ou `options`. Eu retornava o
 * próprio object de opções; isso cai no ramo "formato depreciado", o object é
 * copiado e o `body` que eu tinha reescrito NÃO volta para a requisição. Ou
 * seja: o preenchimento acontecia e era descartado antes de sair da memória.
 *
 * A correção tem duas partes:
 *  1. devolver `{ url, options }`, o formato que ESTA versão aplica;
 *  2. tratar `body` como string JSON e como `URLSearchParams`.
 *
 * E, como garantia que não depende de detalhe interno de biblioteca, cada
 * `create` de serviço também manda `empresa_id` explicitamente (ver
 * `clientsService.create`). Duas travas, porque este defeito é silencioso.
 */

/** Coleções que pertencem a um CNPJ. Ficam de fora `users`, `empresa`,
 *  `bling_config` e as de configuração: elas são do sistema, não da empresa. */
const COM_EMPRESA = new Set([
  'clients',
  'service_orders',
  'equipments',
  'catalog_items',
  'stock_items',
  'crm_negociacoes',
  'crm_propostas',
  'consertos',
])

pb.beforeSend = function (url, options) {
  try {
    const texto = String(url || '')
    const metodo = String(options?.method || 'GET').toUpperCase()
    if (metodo === 'GET' && !options.signal && typeof AbortSignal.timeout === 'function') {
      options.signal = AbortSignal.timeout(PRAZO_LEITURA)
    }
    if (metodo !== 'POST') return { url, options }
    // Rota de hook (`/backend/v1/...`) ou de autenticação: o servidor decide.
    if (texto.indexOf('/api/') < 0) return { url, options }

    const m = texto.match(/\/api\/collections\/([a-zA-Z0-9_]+)\/records\/?$/)
    if (!m) return { url, options }
    if (!COM_EMPRESA.has(m[1])) return { url, options }

    const empresaId = empresaAtivaIdSincrono()
    if (!empresaId) return { url, options } // sem empresa conhecida: não invento

    const corpo = options?.body
    if (typeof corpo === 'string' && corpo.trim().startsWith('{')) {
      const dados = JSON.parse(corpo)
      if (!dados.empresa_id) {
        dados.empresa_id = empresaId
        options.body = JSON.stringify(dados)
      }
    } else if (corpo instanceof URLSearchParams && !corpo.get('empresa_id')) {
      corpo.set('empresa_id', empresaId)
      options.body = corpo
    }
  } catch {
    // Qualquer falha aqui NÃO pode impedir a gravação: registro sem empresa é
    // um problema menor que registro não salvo.
  }
  return { url, options }
}

export default pb
