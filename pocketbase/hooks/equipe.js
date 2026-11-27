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

    /**
     * QUEM APARECE COMO "TÉCNICO" — corrigido em 27/11/2026.
     *
     * Antes: `role = 'technician' && active = true`. Depois que o dono
     * transformou o Adriano em PERSONALIZADO, a conta ficou com ZERO usuários
     * no papel `technician` e esta rota passou a devolver lista vazia. A tela
     * de OS ficou sem ninguém para escolher e o sistema improvisava um
     * "técnico provisório".
     *
     * PEDIDO DO DONO: "a OS deve aceitar qualquer usuário com técnico e não
     * criar um provisório".
     *
     * REGRA NOVA: é técnico para fins de OS quem está ATIVO e tem permissão
     * de OS marcada (`service_orders.view` ou `.edit`), independente do papel.
     * Assim entram: técnico de papel, personalizado com OS (o Adriano),
     * administrador que executa. Não entram vendedor sem OS nem quem está
     * desativado.
     */
    let registros = []
    try {
      registros = $app.findRecordsByFilter('users', 'active = true', 'name', 200, 0)
    } catch (_) {
      registros = []
    }

    /**
     * QUEM É "TÉCNICO" PARA A OS — e a regra ficou estreita de propósito.
     *
     * Primeira versão desta correção incluía TODO administrador ("admin
     * executa OS"), e o resultado foi 5 pessoas na lista: três administradores,
     * um vendedor e o Adriano. Administrador aqui é conta de escritório
     * (Perferro Manutenção, Maria Eduarda, Valdecir) — oferecer todos eles como
     * "técnico responsável" é pior que não oferecer ninguém: o vendedor escolhe
     * o primeiro da lista e a OS nasce atribuída a quem não vai a campo.
     *
     * Regra final:
     *   - PAPEL técnico: entra (é o caso óbvio);
     *   - PAPEL personalizado: entra SÓ se tiver permissão de OS marcada — é o
     *     caso do Adriano, e é exatamente o que o dono pediu;
     *   - PAPEL admin: NÃO entra por padrão (é escritório). Se um administrador
     *     de fato executa serviço, ele precisa ser marcado como técnico ou
     *     personalizado — decisão de cadastro, não adivinhação minha;
     *   - PAPEL vendedor: NÃO entra, mesmo com `service_orders.view` (vendedor vê
     *     OS para agendar; isso não o torna executante).
     */
    const podeExecutarOS = function (u) {
      const papel = u.getString('role')
      if (papel === 'technician') return true
      if (papel !== 'custom') return false
      let perms = null
      try {
        const bruto = u.getString('permissions') || ''
        if (bruto) perms = JSON.parse(bruto)
      } catch (_) {
        perms = null
      }
      if (!perms) return false
      const os = perms.service_orders || {}
      return Boolean(os.view || os.edit || os.create)
    }

    const filtrados = []
    for (let i = 0; i < registros.length; i++) {
      if (podeExecutarOS(registros[i])) filtrados.push(registros[i])
    }
    registros = filtrados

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
