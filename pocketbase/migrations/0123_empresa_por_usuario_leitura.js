/// <reference path="../pb_data/types.d.ts" />

/**
 * 0123 — A LEITURA DA LISTA DE EMPRESAS RESPEITA O USUÁRIO (dono, 18/12/2026).
 *
 * Continuação da 0122, que criou `users.empresas` ("prender um usuário em uma,
 * duas ou nas três empresas, parecido com o seletor de permissões").
 *
 * ===========================================================================
 * POR QUE A TRAVA VAI NA REGRA DA COLEÇÃO, E NÃO NUM HOOK
 *
 * A primeira tentativa foi um `onRecordListRequest` que reescrevia o filtro do
 * evento. MEDIDO: a coleção passou a responder **400** para o usuário restrito
 * ("Something went wrong while processing your request"), porque o filtro do
 * evento não é o lugar onde a consulta é montada neste PocketBase.
 *
 * A regra de coleção é o lugar certo: ela roda DENTRO da consulta, é a mesma
 * em qualquer caminho (tela, assistente, script) e não depende de detalhe
 * interno. Se a regra diz o que a pessoa pode ler, ninguém contorna.
 *
 * ===========================================================================
 * O QUE A REGRA DIZ
 *
 * Lê a lista de empresas quem:
 *   - é administrador; OU
 *   - não tem restrição gravada (lista vazia = todas — é o estado de todo
 *     usuário que já existia; se vazio fosse "nenhuma", todo mundo perderia
 *     acesso no minuto em que esta regra entrasse no ar); OU
 *   - tem esta empresa na própria lista.
 *
 * O `id ?= @request.auth.empresas` é a comparação de "esta empresa está na
 * lista do usuário", feita pelo próprio PocketBase. Se o campo estiver vazio,
 * a comparação dá falso — e é por isso que o caso vazio tem uma cláusula
 * própria antes dela.
 *
 * ⚠ ADMIN NUNCA É LIMITADO. Um administrador preso numa empresa não
 * conseguiria consertar o cadastro dos outros, e o dono ficaria trancado fora
 * da própria configuração. A cláusula do admin vem primeiro de propósito.
 *
 * ⚠ O QUE ESTA REGRA **NÃO** FAZ, e é importante o dono saber: ela restringe
 * QUAL EMPRESA A PESSOA PODE OPERAR (a lista do seletor). Ela não filtra OS,
 * cliente, negociação nem OP — esse é o filtro de leitura por empresa ativa,
 * que é outra fase. Misturar as duas coisas nesta migration daria a impressão
 * de que tudo está separado quando só o seletor está.
 */

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('empresa')

    const semRestricao = '@request.auth.empresas = "" || @request.auth.empresas = null'

    // Cada cláusula entre parênteses: a regra é uma string só e o OU tem de
    // valer para o conjunto, não para o último termo.
    const regra =
      '@request.auth.id != "" && (' +
      "(@request.auth.role = 'admin') || " +
      '(' +
      semRestricao +
      ') || ' +
      '(id ?= @request.auth.empresas)' +
      ')'

    col.listRule = regra
    col.viewRule = regra
    app.save(col)

    /**
     * PROVA: releio a coleção e confiro que a regra pegou. `save` sem erro não
     * é prova — neste projeto já houve campo que não persistiu com save ok.
     */
    const conf = app.findCollectionByNameOrId('empresa')
    const lida = String(conf.listRule || '')
    if (lida.indexOf('role =') < 0 || lida.indexOf('empresas') < 0) {
      throw new Error('0123: a regra da colecao empresa nao pegou o que foi escrito')
    }
    console.log('0123: leitura de empresa restrita por usuario (regra conferida).')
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
