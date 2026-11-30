/// <reference path="../pb_data/types.d.ts" />

/**
 * VENDEDORES CADASTRADOS — para a busca de representante no orçamento.
 *
 * PEDIDO DO DONO (27/11/2026): "na aba para escrever o nome do representante,
 * precisa ser um campo de busca dos vendedores cadastrados, e assim preencher
 * os dados automaticamente conforme cadastro".
 *
 * POR QUE UMA ROTA NOVA e não reaproveitar `/equipe/usuarios`:
 * aquela rota foi feita para o ASSISTENTE identificar pessoas e, de propósito,
 * NÃO devolve e-mail nem telefone (decisão de privacidade de 27/11). Só que o
 * orçamento precisa exatamente desses dois campos para o cliente poder
 * retornar. Reaproveitá-la obrigaria a abrir e-mail e telefone no chat, onde
 * qualquer vendedor veria o contato de todo mundo numa resposta de IA.
 *
 * Aqui a exposição é a mínima necessária e com finalidade declarada:
 *   - só usuários ATIVOS com papel admin ou vendedor (quem atende cliente);
 *   - só id, nome, papel, e-mail e telefone — nada de permissões, senha ou
 *     histórico;
 *   - exige login (requireAuth), como o resto do sistema.
 *
 * Não confundir com `/equipe/tecnicos`, que a tela de OS usa e continua igual.
 */
routerAdd(
  'GET',
  '/backend/v1/equipe/vendedores',
  (e) => {
    const userId = e.auth?.id
    if (!userId) return e.unauthorizedError('auth required')

    const q = e.request.url.query()
    const busca = String(q.get('busca') || '').trim()

    let usuarios = []
    try {
      // Filtro vazio devolve lista vazia falsa no JSVM: sempre 'id != ""'.
      usuarios = $app.findRecordsByFilter('users', 'id != ""', 'name', 300, 0)
    } catch (_) {
      usuarios = []
    }

    const ROTULO = {
      admin: 'Administrador',
      sales: 'Vendedor',
      custom: 'Personalizado',
      technician: 'Técnico',
    }

    const itens = []
    for (let i = 0; i < usuarios.length; i++) {
      const u = usuarios[i]
      const papel = u.getString('role') || ''
      const ativo = u.getBool('active')
      const nome = u.getString('name') || ''

      // Desativado não faz orçamento; técnico não vende.
      if (ativo === false) continue
      if (papel !== 'admin' && papel !== 'sales') continue

      if (busca) {
        const alvo = busca.toUpperCase()
        if (nome.toUpperCase().indexOf(alvo) < 0) continue
      }

      itens.push({
        id: u.id,
        nome: nome,
        papel: papel,
        papel_nome: ROTULO[papel] || papel,
        email: u.getString('email') || '',
        telefone: u.getString('phone') || '',
        // O primeiro nome serve para a saudação do PDF ("Sou Regis...").
        primeiro_nome: nome ? nome.split(' ')[0] : '',
      })
    }

    return e.json(200, { total: itens.length, vendedores: itens })
  },
  $apis.requireAuth(),
)
