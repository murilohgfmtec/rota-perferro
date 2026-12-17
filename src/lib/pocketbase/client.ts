import PocketBase from 'pocketbase'
import { empresaAtivaIdSincrono } from '@/lib/empresaAtiva'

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
 * exatamente o problema que o dono quis resolver. O PocketBase expõe um único
 * ponto por onde TODA requisição passa: `beforeSend`. Interceptando ali, é
 * impossível esquecer, e nenhuma tela precisa saber que o campo existe.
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
    if (metodo !== 'POST') return options
    // Rota de hook (`/backend/v1/...`) ou de autenticação: o servidor decide.
    if (texto.indexOf('/api/') < 0) return options

    const m = texto.match(/\/api\/collections\/([a-zA-Z0-9_]+)\/records\/?$/)
    if (!m) return options
    const colecao = m[1]
    if (!COM_EMPRESA.has(colecao)) return options

    const empresaId = empresaAtivaIdSincrono()
    if (!empresaId) return options // sem empresa conhecida: não invento

    if (typeof options.body === 'string') {
      const corpo = JSON.parse(options.body)
      if (!corpo.empresa_id) {
        corpo.empresa_id = empresaId
        options.body = JSON.stringify(corpo)
      }
    }
  } catch {
    // Qualquer falha aqui NÃO pode impedir a gravação: o registro sem empresa
    // é um problema menor que o registro não salvo.
  }
  return options
}

export default pb
