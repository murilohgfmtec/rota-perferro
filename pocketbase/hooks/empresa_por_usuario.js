/// <reference path="../pb_data/types.d.ts" />

/**
 * EMPRESAS POR USUÁRIO — a trava do SERVIDOR (dono, 18/12/2026).
 *
 * A migration 0122 criou o campo `users.empresas` e protegeu o campo no update
 * (ninguém se auto-libera). Mas campo gravado sem regra de leitura é só um
 * número no banco: qualquer um continuaria lendo as três empresas pela API,
 * com o seletor da tela escondendo o que existe.
 *
 * Regra que vale é regra no servidor. Este hook aplica a restrição em DOIS
 * lugares:
 *
 *  1. `GET /api/collections/empresa/records*` — a lista que alimenta o seletor.
 *     Sem isso, um usuário preso na GF MT receberia as três e poderia gravar
 *     `empresa_id` da Perferro direto na API.
 *  2. `GET /backend/v1/empresa/minhas` — rota própria, com os campos que o
 *     seletor mostra, para a tela não depender de filtro em coleção.
 *
 * ===========================================================================
 * AS TRÊS REGRAS (iguais às da tela, de propósito)
 *
 *  1. ADMIN NUNCA É LIMITADO. Comparado pelo `role` do usuário autenticado, e
 *     não por permissão: permissão muda, e um admin sem `settings` ficaria
 *     trancado fora da própria configuração.
 *  2. LISTA VAZIA = TODAS. É o estado de todos os usuários que já existiam. Se
 *     vazio fosse "nenhuma", todo mundo perderia acesso no minuto em que esta
 *     regra entrasse no ar.
 *  3. ID ÓRFÃO NÃO TRANCA. Se a lista aponta para empresa apagada e o filtro
 *     resultasse vazio, o usuário ficaria sem nenhuma — prefiro deixar passar
 *     e o administrador corrigir o cadastro.
 *
 * CONSEQUÊNCIA CONHECIDA E ACEITA: limitar um usuário a uma empresa NÃO esconde
 * os dados das outras (OS, clientes, negociações). Isso é o filtro de leitura
 * por empresa ativa, que é outra fase. Aqui o escopo é: o usuário não escolhe
 * nem grava em empresa que não pode usar.
 *
 * ⚠ SEM OPTIONAL CHAINING. O JSVM deste projeto já falhou com sintaxe moderna
 * em hooks; `e.auth && e.auth.id` é o que funciona.
 */

onRecordListRequest((e) => {
  // Só age na coleção `empresa`.
  const nomeColecao = e.collection ? e.collection.name : ''
  if (nomeColecao !== 'empresa') {
    e.next()
    return
  }

  // Sem sessão (login, rota pública): a regra da coleção já barra. Não mexo.
  if (!e.auth || !e.auth.id) {
    e.next()
    return
  }

  const papel = e.auth.getString('role')

  // 1) admin vê todas — sem tocar no filtro.
  if (papel === 'admin') {
    e.next()
    return
  }

  // 2) quem é limitado recebe só as suas.
  let permitidas = []
  try {
    permitidas = e.auth.getStringSlice('empresas')
  } catch (_) {
    permitidas = []
  }
  if (!permitidas) permitidas = []

  // 3) lista vazia = todas (é o padrão de todos os usuários que já existiam)
  if (permitidas.length === 0) {
    e.next()
    return
  }

  /**
   * Monto a cláusula com os ids JÁ VALIDADOS como existentes. Um id órfão numa
   * cláusula `id = "x"` não casa com nada; se TODOS fossem órfãos o resultado
   * seria vazio e o usuário ficaria sem empresa nenhuma. Por isso confiro
   * antes: se nenhuma existe, deixo passar (regra 3).
   */
  const existentes = []
  for (let i = 0; i < permitidas.length; i++) {
    try {
      $app.findRecordById('empresa', permitidas[i])
      existentes.push(permitidas[i])
    } catch (_) {
      // id que não existe mais: ignora
    }
  }

  if (existentes.length === 0) {
    e.next()
    return
  }

  const partes = []
  for (let i = 0; i < existentes.length; i++) {
    partes.push('id = "' + existentes[i] + '"')
  }
  const clausula = '(' + partes.join(' || ') + ')'

  /**
   * COMBINO COM O FILTRO PEDIDO, em vez de substituí-lo. Substituir quebraria
   * consultas legítimas (ex.: buscar só uma empresa no seletor) e faria a
   * pessoa receber tudo. Com AND, o pedido continua valendo dentro do que ela
   * pode — que é o comportamento esperado.
   */
  const pedido = String(e.filter || '').trim()
  e.filter = pedido ? pedido + ' && ' + clausula : clausula

  e.next()
}, 'empresa')

/**
 * ROTA PRÓPRIA — `GET /backend/v1/empresa/minhas`
 *
 * Devolve exatamente o que o usuário pode usar, com os campos do seletor.
 * `restrito: true` diz à tela que aquele usuário está limitado — sem isso a
 * restrição funciona em silêncio e ninguém entende por que falta uma empresa.
 */
routerAdd(
  'GET',
  '/backend/v1/empresa/minhas',
  (e) => {
    if (!e.auth || !e.auth.id) return e.unauthorizedError('auth required')

    const papel = e.auth.getString('role')
    const ehAdmin = papel === 'admin'

    let permitidas = []
    try {
      permitidas = e.auth.getStringSlice('empresas')
    } catch (_) {
      permitidas = []
    }
    if (!permitidas) permitidas = []

    let lista = []
    try {
      lista = $app.findRecordsByFilter('empresa', 'id != ""', 'ordem', 200, 0)
    } catch (_) {
      lista = []
    }

    /** Monta o objeto do seletor — repetido de propósito (JSVM não ajuda com função de topo). */
    const minhas = []
    for (let i = 0; i < lista.length; i++) {
      const r = lista[i]
      if (r.getBool('ativa') === false) continue
      if (!ehAdmin && permitidas.length > 0 && permitidas.indexOf(r.id) < 0) continue

      minhas.push({
        id: r.id,
        apelido: r.getString('apelido'),
        razao_social: r.getString('razao_social'),
        nome_fantasia: r.getString('nome_fantasia'),
        cnpj: r.getString('cnpj'),
        cidade: r.getString('cidade'),
        uf: r.getString('uf'),
        cor: r.getString('cor'),
        ordem: r.get('ordem') || 0,
      })
    }

    /** Regra 3 de novo: restrição que não devolve nada não pode trancar ninguém. */
    if (minhas.length === 0 && lista.length > 0) {
      for (let k = 0; k < lista.length; k++) {
        const r2 = lista[k]
        if (r2.getBool('ativa') === false) continue
        minhas.push({
          id: r2.id,
          apelido: r2.getString('apelido'),
          razao_social: r2.getString('razao_social'),
          nome_fantasia: r2.getString('nome_fantasia'),
          cnpj: r2.getString('cnpj'),
          cidade: r2.getString('cidade'),
          uf: r2.getString('uf'),
          cor: r2.getString('cor'),
          ordem: r2.get('ordem') || 0,
        })
      }
    }

    return e.json(200, {
      itens: minhas,
      todas: ehAdmin || permitidas.length === 0,
      papel: papel,
      restrito: !ehAdmin && permitidas.length > 0,
    })
  },
  $apis.requireAuth(),
)
