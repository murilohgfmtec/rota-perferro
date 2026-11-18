/// <reference path="../pb_data/types.d.ts" />

/**
 * 0022 — Torna o e-mail visível para o administrador.
 *
 * Causa raiz do "não consigo trocar a senha" (e de não conseguir editar
 * nenhum outro usuário): o PocketBase esconde o campo `email` das respostas da
 * API quando `emailVisibility = false`, exceto para o próprio usuário e para o
 * superusuário. A tela de Configurações carrega a lista de usuários, e para
 * todos os outros vinha `email` vazio — o formulário abria sem e-mail e o
 * salvamento era recusado por campo obrigatório. O erro aparecia como problema
 * de senha, mas travava qualquer edição.
 *
 * Segurança: a leitura da coleção `users` já está restrita na 0021 a
 * `@request.auth.role = 'admin' || id = @request.auth.id`. Ou seja, marcar o
 * e-mail como visível não o expõe a técnico nem a perfil personalizado — só ao
 * administrador e ao dono do registro.
 */
migrate(
  (app) => {
    const users = app.findRecordsByFilter('users', "email != ''", '', 0, 0)
    for (let i = 0; i < users.length; i++) {
      const u = users[i]
      if (u.getBool('emailVisibility') !== true) {
        // SQL direto: rápido e não dispara os hooks de registro um a um.
        app
          .db()
          .newQuery('UPDATE users SET emailVisibility = true WHERE id = {:id}')
          .bind({ id: u.id })
          .execute()
      }
    }
  },
  (app) => {
    app.db().newQuery('UPDATE users SET emailVisibility = false').execute()
  },
)
