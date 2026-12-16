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
     * QUEM É "TÉCNICO" PARA A OS.
     *
     * Primeira versão desta correção incluía TODO administrador ("admin
     * executa OS"), e o resultado foi 5 pessoas na lista: três administradores,
     * um vendedor e o Adriano. Administrador aqui é conta de escritório
     * (Perferro Manutenção, Maria Eduarda, Valdecir) — oferecer todos eles como
     * "técnico responsável" é pior que não oferecer ninguém: o vendedor escolhe
     * o primeiro da lista e a OS nasce atribuída a quem não vai a campo.
     *
     * ⚠ MUDANÇA DE 16/12/2026 — PEDIDO DIRETO DO DONO:
     * "Para o vendedor, só aparece o técnico para colocar na OS, quero que
     * apareça os admin também."
     *
     * A exclusão do admin deixa de ser regra fixa e vira PARÂMETRO. Quem chama
     * decide:
     *   - a TELA DE EQUIPE chama sem parâmetro → continua mostrando só quem é
     *     técnico de campo, porque é o que aquela tela promete ("Técnico de
     *     Campo Ativo");
     *   - o SELETOR DE OS chama com `incluir_admin=1` → mostra os
     *     administradores junto, para o vendedor poder escalar um deles quando
     *     for o caso.
     *
     * Por que não incluir sempre: a tela Equipe escreve "Técnico de Campo Ativo"
     * embaixo de cada nome. Um administrador ali seria uma informação falsa na
     * cara do dono.
     *
     * Regra:
     *   - PAPEL técnico: entra (é o caso óbvio);
     *   - PAPEL personalizado: entra SÓ se tiver permissão de OS marcada — é o
     *     caso do Adriano;
     *   - PAPEL admin: entra SÓ com `incluir_admin=1` (seletor de OS);
     *   - PAPEL vendedor: NÃO entra, mesmo com `service_orders.view` (vendedor vê
     *     OS para agendar; isso não o torna executante).
     */
    const q = e.request.url.query()
    const incluirAdmin = String(q.get('incluir_admin') || '0') === '1'

    const podeExecutarOS = function (u) {
      const papelUsuario = u.getString('role')
      if (papelUsuario === 'technician') return true
      if (papelUsuario === 'admin') return incluirAdmin
      if (papelUsuario !== 'custom') return false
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

    return e.json(200, { items: itens, total: itens.length, incluir_admin: incluirAdmin })
  },
  $apis.requireAuth(),
)

/**
 * NOME DO TÉCNICO PARA QUEM NÃO PODE LER `users` (15/12/2026).
 *
 * RELATO DO DONO, com print: "Para o perfil de vendedor, as OS aparecem sem o
 * técnico que foi atribuído."
 *
 * CAUSA MEDIDA: o `technician_id` da OS está certo — conferi pela API com a
 * sessão do vendedor. O que faltava era o NOME. A tela pedia
 * `expand=technician_id` ao PocketBase, e ele só expande relação se quem pede
 * puder LER o registro relacionado. A regra de `users` é `admin || id = você`:
 * o vendedor só lê o próprio registro, então o expand volta `null` e a tela
 * escrevia "Não atribuído".
 *
 * POR QUE NÃO AFROUXAR `users`: a coleção guarda hash de senha, permissões e
 * situação de acesso. Aberta, qualquer logado leria as permissões dos colegas —
 * mapa para escalar privilégio. Esta rota devolve SÓ id e nome.
 */
routerAdd(
  'GET',
  '/backend/v1/equipe/nomes',
  (e) => {
    if (!e.auth?.id) return e.unauthorizedError('auth required')

    /**
     * QUEM PODE CONSULTAR: qualquer um que enxergue OS — admin, vendedor,
     * técnico, personalizado com OS. É nome de colega de trabalho, não dado de
     * permissão, e a mesma lista já aparece no seletor da OS.
     */
    const papel = e.auth.getString('role')
    const pode =
      papel === 'admin' ||
      papel === 'sales' ||
      papel === 'technician' ||
      e.auth.getBool('permissions', 'service_orders', 'view') === true ||
      e.auth.getBool('permissions', 'service_orders', 'edit') === true
    if (!pode) return e.forbiddenError('Seu perfil não consulta a equipe.')

    let registros = []
    try {
      registros = $app.findRecordsByFilter('users', 'active = true', 'name', 300, 0)
    } catch (_) {
      registros = []
    }

    /**
     * AQUI O ADMIN ENTRA SEMPRE — e é diferente da rota de técnicos.
     *
     * Esta rota não monta seletor: ela RESOLVE NOME de quem já está na OS. Se o
     * vendedor atribuiu uma OS a um administrador (agora permitido no seletor) e
     * o nome não resolvesse, o cartão voltaria a mostrar "Não atribuído" — o
     * defeito que esta rota existe para consertar.
     *
     * Devolver nome de administrador não expõe nada: é o mesmo nome que aparece
     * na lista de OS para toda a equipe.
     */
    const itens = []
    const vistos = {}
    for (let i = 0; i < registros.length; i++) {
      const u = registros[i]
      const p = u.getString('role')
      let entra = false
      if (p === 'technician') {
        entra = true
      } else if (p === 'admin') {
        entra = true
      } else if (p === 'custom') {
        let perms = null
        try {
          const bruto = u.getString('permissions') || ''
          if (bruto) perms = JSON.parse(bruto)
        } catch (_) {
          perms = null
        }
        if (perms) {
          const os = perms.service_orders || {}
          entra = Boolean(os.view || os.edit || os.create)
        }
      }
      if (!entra) continue
      vistos[u.id] = true
      itens.push({ id: u.id, name: u.getString('name') })
    }

    /**
     * O PRÓPRIO CONSULENTE entra mesmo sem ser técnico: OS antiga pode ter
     * ficado atribuída a um vendedor, e esconder o nome deixaria o cartão em
     * branco de novo — exatamente o defeito que esta rota conserta.
     */
    if (!vistos[e.auth.id]) {
      itens.push({ id: e.auth.id, name: e.auth.getString('name') })
    }

    return e.json(200, { items: itens, total: itens.length })
  },
  $apis.requireAuth(),
)
