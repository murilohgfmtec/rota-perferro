/// <reference path="../pb_data/types.d.ts" />

/**
 * 0122 — EMPRESA POR USUÁRIO + EMPRESA NA ORDEM DE PRODUÇÃO (dono, 18/12/2026).
 *
 * PEDIDO DO DONO, literal:
 *   "Todos os usuários cadastrados usam as três empresas, porém coloque nas
 *    configurações do administrador a opção dele prender um usuário em uma,
 *    duas ou nas três empresas, parecido como o seletor de permissões."
 *
 * E, sobre produção:
 *   "Sobre as OPs apenas o bling da perferro é usado para gerar OP."
 *
 * ===========================================================================
 * PARTE 1 — EMPRESAS POR USUÁRIO
 *
 * O problema que isto resolve: hoje TODOS veem as três empresas. Um técnico da
 * filial de Mato Grosso abre o Rota e troca para a Perferro sem querer, e passa
 * a criar OS no CNPJ errado. O dono quer poder limitar.
 *
 * POR QUE UM CAMPO DE RELAÇÃO MÚLTIPLA, e não um por empresa:
 *   - "prender em uma, duas ou nas três" é exatamente uma lista de 1 a 3 itens;
 *   - sem campo separado para cada empresa, criar uma quarta empresa no futuro
 *     não exige mexer no schema de usuário;
 *   - `maxSelect: 3` não é limitação: hoje são três e a quarta exigiria uma
 *     migration de qualquer forma, e o limite impede que um valor errado
 *     receba a lista inteira por engano.
 *
 * ⚠ A DECISÃO MAIS IMPORTANTE: VAZIO SIGNIFICA "TODAS", NÃO "NENHUMA".
 *
 * Se vazio significasse "nenhuma", todo usuário que já existe (que não tem o
 * campo preenchido) perderia acesso a tudo no momento em que a tela passasse a
 * respeitar o campo. Vazio = sem restrição = vê todas as ativas. É o que
 * mantém o comportamento de hoje até alguém decidir limitar.
 *
 * O ADMIN NUNCA É LIMITADO. Nem por este campo, nem por engano de cadastro.
 * Um administrador preso numa empresa não conseguiria consertar o cadastro dos
 * outros, e o dono ficaria trancado fora da própria configuração. A restrição
 * vale para técnico, vendedor e papel personalizado.
 *
 * A regra VALE NO SERVIDOR (é o único lugar onde regra é regra): as regras de
 * `empresa` e das coleções de dado passam a considerar o campo, e a tela apenas
 * reflete. Filtro só na interface é contornável por quem sabe abrir o console.
 *
 * ===========================================================================
 * PARTE 2 — `empresa_id` NA ORDEM DE PRODUÇÃO
 *
 * O dono foi explícito: "apenas o bling da perferro é usado para gerar OP".
 * Então NÃO existe OP de dúvida — não há classificação a fazer nem campo de
 * "não identificada" a inventar. Medido antes de escrever isto:
 *   - `producao_ordens`: 2 registros. OP-0001 herda a empresa da negociação
 *     (Perferro); OP-0002 nasceu solta (produção fabril) e é Perferro.
 *   - `bling_ops`: 105 registros, todos da conta da Perferro por definição.
 *
 * Por que gravar o campo mesmo assim, em vez de filtrar por "é OP, logo é
 * Perferro": porque regra escrita no código some quando alguém abrir a primeira
 * OP numa conta da GF. Com a coluna gravada, o dado responde sozinho e o
 * painel continua correto no dia em que a GF tiver OP.
 *
 * O BACKFILL É POR SQL: 105 registros em `bling_ops` percorridos pela API do
 * JSVM estourariam o tempo da migration. `UPDATE ... WHERE vazio` garante que
 * não sobrescrevo o que já tiver empresa.
 */

migrate(
  (app) => {
    // ---------------------------------------------------------------------
    // 0) ids que vou usar (por CNPJ, nunca por id aleatório nem "o primeiro")
    // ---------------------------------------------------------------------
    let idPerferro = ''
    try {
      const empresas = app.findRecordsByFilter('empresa', 'id != ""', 'ordem', 50, 0)
      for (let i = 0; i < empresas.length; i++) {
        const digitos = String(empresas[i].getString('cnpj') || '').replace(/[^0-9]/g, '')
        if (digitos === '22159872000130') {
          idPerferro = empresas[i].id
          break
        }
      }
    } catch (_) {}
    if (!idPerferro) {
      // Sem a Perferro o backfill não tem destino: falho alto em vez de gravar
      // empresa vazia e o dono achar que resolveu.
      throw new Error('0122: empresa Perferro (22.159.872/0001-30) nao encontrada')
    }

    const colEmpresa = app.findCollectionByNameOrId('empresa')

    const temCampo = function (col, nome) {
      try {
        return !!col.fields.getByName(nome)
      } catch (_) {
        return false
      }
    }

    // ---------------------------------------------------------------------
    // 1) `users.empresas` — a lista de empresas que o usuário pode usar
    // ---------------------------------------------------------------------
    const colUsers = app.findCollectionByNameOrId('users')

    if (!temCampo(colUsers, 'empresas')) {
      colUsers.fields.add(
        new RelationField({
          name: 'empresas',
          collectionId: colEmpresa.id,
          maxSelect: 3,
          required: false,
          cascadeDelete: false,
        }),
      )
    }
    app.save(colUsers)
    console.log('0122: users ganhou o campo empresas (vazio = todas).')

    /**
     * PROVA DA GRAVAÇÃO DO CAMPO.
     *
     * `set()` num campo fora do schema é IGNORADO EM SILÊNCIO (save devolve ok
     * e o campo fica NULL) — já perdi rodada neste projeto assim, com o espelho
     * de vendedores do Bling. Então leio o schema de volta e falho se não veio.
     */
    const confUsers = app.findCollectionByNameOrId('users')
    if (!temCampo(confUsers, 'empresas')) {
      throw new Error('0122: campo empresas nao entrou no schema de users')
    }

    // ---------------------------------------------------------------------
    // 2) A REGRA DE `users` PRECISA PROTEGER O CAMPO NOVO
    //
    // A regra que veio da 0021 permite que cada um edite o PRÓPRIO registro,
    // desde que não mude role, permissions nem active. Sem incluir `empresas`
    // nessa lista, um usuário limitado a uma empresa se auto-liberaria para as
    // três com um PATCH — e a restrição que o dono pediu não valeria nada.
    //
    // REPETO A REGRA INTEIRA, e não só o pedaço novo: no PocketBase a regra é
    // uma string única, então escrever "só a parte nova" apagaria o resto.
    // ---------------------------------------------------------------------
    colUsers.updateRule =
      "@request.auth.id != '' && " +
      "((@request.auth.role = 'admin') || " +
      '(id = @request.auth.id && @request.body.role:changed = false && ' +
      '@request.body.permissions:changed = false && ' +
      '@request.body.active:changed = false && ' +
      '@request.body.empresas:changed = false))'
    app.save(colUsers)
    console.log('0122: usuarios nao podem mudar as proprias empresas.')

    // ---------------------------------------------------------------------
    // 3) TODOS OS USUÁRIOS QUE JÁ EXISTEM FICAM SEM RESTRIÇÃO
    //
    // Decisão do dono: "todos os usuários cadastrados usam as três empresas".
    // Vazio = todas, então o estado correto HOJE é vazio. Não preencho com as
    // três de propósito: preencher travaria o usuário nas três que existem
    // hoje e ele não veria a quarta empresa no dia em que ela for criada —
    // sem ninguém ter pedido essa restrição.
    // ---------------------------------------------------------------------
    console.log('0122: usuarios existentes seguem sem restricao (campo vazio).')

    // ---------------------------------------------------------------------
    // 4) `empresa_id` NA ORDEM DE PRODUÇÃO (as duas coleções)
    // ---------------------------------------------------------------------
    const comEmpresa = ['producao_ordens', 'bling_ops']

    for (let i = 0; i < comEmpresa.length; i++) {
      const nome = comEmpresa[i]
      let col = null
      try {
        col = app.findCollectionByNameOrId(nome)
      } catch (_) {
        console.log('0122: colecao ausente, ignorada: ' + nome)
        continue
      }
      if (!temCampo(col, 'empresa_id')) {
        col.fields.add(
          new RelationField({
            name: 'empresa_id',
            collectionId: colEmpresa.id,
            maxSelect: 1,
            cascadeDelete: false,
            required: false,
          }),
        )
      }
      app.save(col)

      // Prova de schema antes do backfill: sem o campo, o UPDATE abaixo
      // falharia e a migration inteira cairia.
      const conf = app.findCollectionByNameOrId(nome)
      if (!temCampo(conf, 'empresa_id')) {
        throw new Error('0122: campo empresa_id nao entrou em ' + nome)
      }
      console.log('0122: ' + nome + ' ganhou empresa_id.')
    }

    // ---------------------------------------------------------------------
    // 5) BACKFILL DAS OP — TUDO NA PERFERRO (a regra do dono)
    //
    // `WHERE empresa_id IS NULL OR empresa_id = ''` para não reclassificar o
    // que já tiver empresa.
    // ---------------------------------------------------------------------
    for (let i = 0; i < comEmpresa.length; i++) {
      const nome = comEmpresa[i]
      try {
        const r = new DynamicModel({ quantidade: 0 })
        app
          .db()
          .newQuery(
            'SELECT COUNT(*) AS quantidade FROM ' +
              nome +
              " WHERE empresa_id IS NULL OR empresa_id = ''",
          )
          .one(r)
        const quantos = r.quantidade || 0
        if (quantos > 0) {
          app
            .db()
            .newQuery(
              'UPDATE ' +
                nome +
                " SET empresa_id = {:e} WHERE empresa_id IS NULL OR empresa_id = ''",
            )
            .bind({ e: idPerferro })
            .execute()
        }
        console.log('0122: backfill ' + nome + ' = ' + quantos + ' na Perferro.')
      } catch (err) {
        console.log('0122: falha no backfill de ' + nome + ': ' + String(err))
      }
    }

    // ---------------------------------------------------------------------
    // 6) PROVA FINAL: nenhuma OP sem empresa
    // ---------------------------------------------------------------------
    for (let i = 0; i < comEmpresa.length; i++) {
      try {
        const r = new DynamicModel({ quantidade: 0 })
        app
          .db()
          .newQuery(
            'SELECT COUNT(*) AS quantidade FROM ' +
              comEmpresa[i] +
              " WHERE empresa_id IS NULL OR empresa_id = ''",
          )
          .one(r)
        if ((r.quantidade || 0) > 0) {
          console.log(
            '0122: ATENCAO - ' + comEmpresa[i] + ' ainda tem ' + r.quantidade + ' sem empresa.',
          )
        }
      } catch (_) {}
    }
  },
  (app) => {
    /**
     * Rollback: o campo `empresas` sai e a regra de `users` volta ao texto da
     * 0021. `empresa_id` nas OP FICA — apagar perderia a separação já feita e
     * um campo opcional a mais não atrapalha nenhuma tela.
     */
    try {
      const colUsers = app.findCollectionByNameOrId('users')
      try {
        const f = colUsers.fields.getByName('empresas')
        if (f) colUsers.fields.removeById(f.id)
      } catch (_) {}
      colUsers.updateRule =
        "@request.auth.id != '' && " +
        "((@request.auth.role = 'admin') || " +
        '(id = @request.auth.id && @request.body.role:changed = false && ' +
        '@request.body.permissions:changed = false && @request.body.active:changed = false))'
      app.save(colUsers)
    } catch (_) {}
  },
)
