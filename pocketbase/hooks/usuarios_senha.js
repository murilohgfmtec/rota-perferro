/// <reference path="../pb_data/types.d.ts" />

/**
 * Troca de senha que o PocketBase sozinho não resolve.
 *
 * Problema: a regra nativa exige `oldPassword` (a senha atual) em QUALQUER
 * troca de senha — inclusive quando o admin redefine a senha de outra pessoa.
 * Consequência prática: ninguém consegue resetar uma senha esquecida pela tela,
 * e o próprio usuário que quer trocar a sua vê "oldPassword: não pode ficar em
 * branco" sem ter onde digitar a senha atual.
 *
 * Solução:
 *  - POST /backend/v1/usuarios/senha  → um admin redefine a senha de outra
 *    pessoa SEM saber a senha atual. Roda no servidor, com `setPassword`, então
 *    o hash é gerado aqui; nada de senha trafegando além do necessário.
 *  - POST /backend/v1/usuarios/minha-senha → o próprio usuário troca a sua,
 *    exigindo a senha atual (é o que protege a conta de quem pegou o celular
 *    aberto).
 *
 * Regras de segurança aplicadas aqui:
 *  - só admin redefine senha de terceiro;
 *  - ninguém redefine a própria senha por esta rota (só pela que pede a atual);
 *  - mínimo de 8 caracteres, e a senha não é devolvida em nenhuma resposta;
 *  - não é possível alterar `role` por estas rotas.
 */

routerAdd(
  'POST',
  '/backend/v1/usuarios/senha',
  (e) => {
    const userId = e.auth?.id
    if (!userId) return e.unauthorizedError('auth required')
    if (e.auth.getString('role') !== 'admin') {
      return e.forbiddenError('Apenas o administrador pode redefinir a senha de outro usuário.')
    }

    const body = e.requestInfo().body || {}
    const targetId = String(body.user_id || '').trim()
    const nova = String(body.password || '')
    const confirmacao = String(body.passwordConfirm || '')

    if (!targetId) return e.badRequestError('Informe o usuário.')
    if (nova.length < 8) {
      return e.badRequestError('A senha precisa ter pelo menos 8 caracteres.')
    }
    if (nova !== confirmacao) {
      return e.badRequestError('A confirmação da senha não confere.')
    }
    if (targetId === userId) {
      return e.badRequestError(
        'Para trocar a sua própria senha, use a opção que pede a senha atual.',
      )
    }

    let alvo = null
    try {
      alvo = $app.findRecordById('users', targetId)
    } catch (_) {
      return e.notFoundError('Usuário não encontrado.')
    }

    try {
      alvo.setPassword(nova)
      $app.save(alvo)
    } catch (err) {
      $app.logger().error('falha ao redefinir senha', 'erro', String(err))
      return e.badRequestError('Não foi possível redefinir a senha.')
    }

    return e.json(200, { ok: true })
  },
  $apis.requireAuth(),
)

routerAdd(
  'POST',
  '/backend/v1/usuarios/minha-senha',
  (e) => {
    const userId = e.auth?.id
    if (!userId) return e.unauthorizedError('auth required')

    const body = e.requestInfo().body || {}
    const atual = String(body.oldPassword || '')
    const nova = String(body.password || '')
    const confirmacao = String(body.passwordConfirm || '')

    if (!atual) return e.badRequestError('Informe a senha atual.')
    if (nova.length < 8) {
      return e.badRequestError('A nova senha precisa ter pelo menos 8 caracteres.')
    }
    if (nova !== confirmacao) {
      return e.badRequestError('A confirmação da nova senha não confere.')
    }

    let eu = null
    try {
      eu = $app.findRecordById('users', userId)
    } catch (_) {
      return e.notFoundError('Usuário não encontrado.')
    }

    // Confere a senha atual antes de trocar.
    try {
      if (!eu.validatePassword(atual)) {
        return e.badRequestError('A senha atual não confere.')
      }
    } catch (_) {
      return e.badRequestError('A senha atual não confere.')
    }

    try {
      eu.setPassword(nova)
      $app.save(eu)
    } catch (err) {
      $app.logger().error('falha ao trocar a propria senha', 'erro', String(err))
      return e.badRequestError('Não foi possível trocar a senha.')
    }

    return e.json(200, { ok: true })
  },
  $apis.requireAuth(),
)
