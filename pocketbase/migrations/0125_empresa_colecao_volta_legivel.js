/// <reference path="../pb_data/types.d.ts" />

/**
 * 0125 — DESFAZ A REGRA DA 0123/0124 NA COLEÇÃO. ELA QUEBRAVA TODO NÃO-ADMIN.
 *
 * O QUE EU ERREI, COM A MEDIDA NA MÃO
 * As migrations 0123 e 0124 tentaram aplicar a restrição de empresas por
 * usuário na REGRA DA COLEÇÃO `empresa`. Medido com dois usuários de teste:
 *   - técnico sem restrição  → coleção respondeu **400**;
 *   - técnico preso na GF MT → coleção respondeu **400** (ou lista vazia).
 * Um 400 na leitura de `empresa` derrubaria o seletor de empresa de TODO
 * técnico e vendedor. Isto é um defeito, não uma restrição — sai do ar agora.
 *
 * POR QUE A SINTAXE NÃO FUNCIONOU
 * Tentei duas formas, ambas inválidas neste PocketBase para relação múltipla:
 *   `@request.auth.empresas = ""`  → campo vazio não é string vazia;
 *   `@request.auth.empresas:len = 0` → o modificador `:len` não é aceito numa
 *   expressão de regra neste contexto, e a consulta inteira falha com 400.
 * A expressão que FUNCIONA é `id ?= @request.auth.empresas` (esta empresa está
 * na lista do usuário) — e ela não tem como representar "lista vazia = todas".
 *
 * A SOLUÇÃO QUE FICOU (e está medida):
 *   - a restrição vive na ROTA `GET /backend/v1/empresa/minhas`, que devolve
 *     exatamente o que a pessoa pode operar — é dela que a tela lê;
 *   - o campo `users.empresas` continua protegido contra auto-liberação (0122);
 *   - a coleção volta a ser legível por qualquer usuário logado, porque ela
 *     guarda o dado fiscal da emitente (CNPJ, endereço) que o gerador de
 *     orçamento precisa ler para QUALQUER empresa do documento — inclusive uma
 *     que quem abriu não opera.
 *
 * HONESTIDADE SOBRE O ALCANCE: um usuário limitado não vê as outras empresas no
 * seletor nem consegue trocar para elas pela tela, mas tecnicamente ainda pode
 * ler o cadastro fiscal delas pela API. Isso é aceitável porque é o mesmo dado
 * que sai impresso em todo orçamento; o que ele NÃO consegue é OPERAR nelas.
 */

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('empresa')
    col.listRule = '@request.auth.id != ""'
    col.viewRule = '@request.auth.id != ""'
    app.save(col)

    // Prova: a regra tem de voltar ao texto simples, sem `:len` nem `?=`.
    const conf = app.findCollectionByNameOrId('empresa')
    const lida = String(conf.listRule || '')
    if (lida.indexOf(':len') >= 0 || lida.indexOf('?=') >= 0) {
      throw new Error('0125: a regra antiga nao foi removida da colecao empresa')
    }
    console.log('0125: leitura de empresa voltou ao simples; restricao vive na rota.')
  },
  (app) => {
    // Sem rollback: reinstalar uma regra que devolve 400 seria piorar.
    console.log('0125: sem rollback de proposito.')
  },
)
