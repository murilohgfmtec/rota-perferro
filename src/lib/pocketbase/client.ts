import PocketBase from 'pocketbase'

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

export default pb
