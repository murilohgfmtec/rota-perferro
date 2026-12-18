/// <reference path="../pb_data/types.d.ts" />

/**
 * 0124 — CORREÇÃO DA REGRA DA 0123: CAMPO DE RELAÇÃO VAZIO NÃO É `""`.
 *
 * O QUE ACONTECEU, MEDIDO
 * A 0123 escreveu a condição de "usuário sem restrição" como
 * `@request.auth.empresas = "" || @request.auth.empresas = null`.
 * Resultado medido com dois usuários de teste:
 *   - técnico SEM restrição (campo vazio) → a coleção devolveu **0 empresas**;
 *   - técnico preso na GF MT → também 0.
 * Ou seja: a regra trancou TODO MUNDO que não é admin fora da lista de
 * empresas. Isso quebraria o seletor de empresa de todo técnico e vendedor no
 * dia em que fosse publicado.
 *
 * A CAUSA
 * `empresas` é uma relação de seleção múltipla: no banco ela não guarda `""`,
 * guarda uma lista vazia — e a comparação com texto simplesmente não casa. A
 * condição que devia significar "sem restrição" nunca foi verdadeira.
 *
 * A CORREÇÃO
 * Inverto a lógica para o que o PocketBase compara bem em relação múltipla:
 * "a empresa está na lista do usuário" continua sendo `id ?= @request.auth.empresas`,
 * e o caso vazio passa a ser testado por TAMANHO da lista, não por igualdade
 * com texto. Também deixo explícito o caso do admin, que vem primeiro.
 *
 * POR QUE NÃO TESTEI ISSO ANTES DE GRAVAR A 0123
 * Eu confiei na releitura do texto da regra (que a string estava lá) e não na
 * MEDIÇÃO do que ela devolve. Texto gravado não é comportamento provado — a
 * lição já estava no runbook e eu repeti o erro.
 *
 * ⚠ O QUE ESTA REGRA FAZ: limita QUAL EMPRESA a pessoa pode operar (a lista do
 * seletor). Não filtra OS, cliente, negociação ou OP — isso é a fase do filtro
 * de leitura por empresa ativa.
 */

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('empresa')

    /**
     * TRÊS CAMINHOS, nesta ordem:
     *  1. admin — sempre todas;
     *  2. usuário sem nenhuma restrição — todas. Testo de DUAS formas porque a
     *     representação de lista vazia varia: `empresas:len = 0` cobre a lista
     *     vazia, e a comparação com null cobre o campo nunca preenchido;
     *  3. a empresa está na lista do usuário.
     */
    const regra =
      '@request.auth.id != "" && (' +
      "(@request.auth.role = 'admin') || " +
      '(@request.auth.empresas:len = 0) || ' +
      '(@request.auth.empresas = null) || ' +
      '(id ?= @request.auth.empresas)' +
      ')'

    col.listRule = regra
    col.viewRule = regra
    app.save(col)

    const conf = app.findCollectionByNameOrId('empresa')
    const lida = String(conf.listRule || '')
    if (lida.indexOf(':len') < 0) {
      throw new Error('0124: a regra nao pegou o teste de lista vazia')
    }
    console.log('0124: regra da empresa corrigida (lista vazia testada por :len).')
  },
  (app) => {
    // Volta ao estado da 0079: qualquer logado lê as empresas.
    try {
      const col = app.findCollectionByNameOrId('empresa')
      col.listRule = '@request.auth.id != ""'
      col.viewRule = '@request.auth.id != ""'
      app.save(col)
    } catch (_) {}
  },
)
