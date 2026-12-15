/// <reference path="../pb_data/types.d.ts" />

/**
 * NOME DO TÉCNICO PARA QUEM NÃO PODE LER `users` (15/12/2026).
 *
 * RELATO DO DONO, com print: "Para o perfil de vendedor, as OS aparecem sem o
 * técnico que foi atribuído."
 *
 * CAUSA MEDIDA: o `technician_id` da OS está certo; o que falta é o NOME. A
 * tela pedia `expand=technician_id` ao PocketBase, e ele só expande relação se
 * quem pede puder LER o registro relacionado. A regra de `users` é
 * `admin || id = @request.auth.id`: o vendedor só lê o próprio registro, então
 * o expand volta `null` e a tela escreve "Não atribuído".
 *
 * POR QUE UMA ROTA E NÃO AFROUXAR `users`: a coleção guarda hash de senha,
 * permissões e situação de acesso. Aberta, qualquer logado leria as permissões
 * dos colegas — mapa para escalar privilégio. Esta rota devolve SÓ id e nome,
 * e só de quem pode receber OS (mesma regra de `equipe/tecnicos`).
 *
 * O QUE A TELA FAZ COM ISSO: `serviceOrders` passa a trazer o nome resolvido
 * por este mapa, em vez de depender do expand. Resolve a lista de OS, o Painel
 * e a Agenda de uma vez — todos mostravam "Não atribuído" para o vendedor.
 */

routerAdd(
  'GET',
  '/backend/v1/equipe/nomes',
  (e) => {
    if (!e.auth?.id) return e.unauthorizedError('auth required')

    /**
     * QUEM PODE CONSULTAR: qualquer um que enxergue OS (admin, vendedor,
     * técnico, personalizado com OS). É informação de nome de colega de
     * trabalho, não de permissão — e a lista já aparece no seletor da OS.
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
     * Só entra quem pode receber OS — a mesma regra de `equipe/tecnicos`:
     * técnico sempre; personalizado com permissão de OS; administrador e
     * vendedor NÃO (são escritório; oferecê-los como "técnico" faz a OS nascer
     * atribuída a quem não vai a campo).
     *
     * Incluo também o PRÓPRIO usuário que consulta, mesmo que não seja técnico:
     * OS antiga pode ter ficado atribuída a um vendedor, e esconder o nome
     * deixaria o cartão em branco de novo.
     */
    const itens = []
    const vistos = {}
    for (let i = 0; i < registros.length; i++) {
      const u = registros[i]
      const p = u.getString('role')
      let entra = false
      if (p === 'technician') {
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

    // O próprio consulente, se ainda não está na lista.
    if (!vistos[e.auth.id]) {
      itens.push({ id: e.auth.id, name: e.auth.getString('name') })
    }

    return e.json(200, { items: itens, total: itens.length })
  },
  $apis.requireAuth(),
)
