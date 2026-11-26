/// <reference path="../pb_data/types.d.ts" />

/**
 * Lista de técnicos para quem não é administrador.
 *
 * PROBLEMA (relatado pelo dono em 26/11/2026): "na aba de equipe de técnicos, os
 * técnicos cadastrados não aparecem, mas o botão de cadastrar um novo, sim".
 *
 * CAUSA: a tela chamava a coleção `users` direto. A regra de leitura é
 *   `@request.auth.id != '' && (@request.auth.role = 'admin' || id = @request.auth.id)`
 * — ou seja, o vendedor só enxerga o PRÓPRIO registro. O filtro
 * `role = technician` voltava vazio. Não era a tela: era a permissão certa
 * fazendo o trabalho dela.
 *
 * POR QUE UMA ROTA E NÃO AFROUXAR A REGRA DA COLEÇÃO
 * `users` guarda senha (hash), permissões e situação de acesso. Se eu abrisse
 * `users` para todo usuário logado, qualquer um leria `permissions` dos outros —
 * e permissão exposta é mapa para escalar privilégio. A rota devolve SÓ o que a
 * tela de equipe mostra: nome, e-mail, telefone, veículo e situação. Nada de
 * permissões, nada de token.
 *
 * É o mesmo padrão da agenda comercial, que já devolve só horário e cliente em
 * vez da OS inteira.
 */

routerAdd(
  'GET',
  '/backend/v1/equipe/tecnicos',
  (e) => {
    const papel = e.auth?.getString('role')
    if (!papel) return e.unauthorizedError('auth required')

    // Vendedor, técnico e administrativo precisam ver a equipe: um para
    // agendar, os outros para saber com quem falar. Leitor de outro papel cai
    // no mesmo recorte.
    let registros = []
    try {
      registros = $app.findRecordsByFilter(
        'users',
        "role = 'technician' && active = true",
        'name',
        200,
        0,
      )
    } catch (_) {
      registros = []
    }

    const itens = []
    for (let i = 0; i < registros.length; i++) {
      const r = registros[i]
      itens.push({
        id: r.id,
        name: r.getString('name'),
        email: r.getString('email'),
        phone: r.getString('phone'),
        vehicle: r.getString('vehicle'),
        role: r.getString('role'),
        active: r.getBool('active'),
        // Vazio de propósito: a tela de equipe não mostra permissões, e
        // devolver aqui daria a qualquer logado o mapa de acesso dos colegas.
        permissions: null,
      })
    }

    return e.json(200, { items: itens, total: itens.length })
  },
  $apis.requireAuth(),
)
