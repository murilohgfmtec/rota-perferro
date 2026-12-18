/// <reference path="../pb_data/types.d.ts" />

/**
 * EMPRESAS POR USUÁRIO — a rota que a tela consulta (dono, 18/12/2026).
 *
 * A migration 0122 criou o campo `users.empresas` e protegeu o campo no update
 * (ninguém se auto-libera). A 0123 fecha a LEITURA na coleção, que é a trava
 * de verdade. Esta rota existe para a tela: devolve só o que o usuário pode
 * usar, com os campos que o seletor mostra, e diz se ele está restrito.
 *
 * POR QUE UMA ROTA E NÃO SÓ A COLEÇÃO: a coleção `empresa` é lida também pelo
 * gerador de orçamento e por telas que precisam da emitente de uma empresa
 * ESPECÍFICA (o orçamento de uma OS da GF MT precisa do CNPJ da GF MT, mesmo
 * que quem abriu esteja limitado a outra). Se a coleção escondesse tudo, o
 * documento sairia sem emitente. Então:
 *   - a coleção devolve o cadastro da empresa (dado fiscal que vai no papel);
 *   - esta rota devolve QUAIS empresas a pessoa pode OPERAR, que é a restrição
 *     que o dono pediu.
 *
 * AS TRÊS REGRAS (iguais às da tela, de propósito):
 *  1. ADMIN NUNCA É LIMITADO — comparado pelo `role`, não por permissão.
 *  2. LISTA VAZIA = TODAS — é o estado de todo usuário que já existia.
 *  3. ID ÓRFÃO NÃO TRANCA — se a lista aponta para empresa apagada e o
 *     resultado ficasse vazio, devolvo todas e o admin corrige o cadastro.
 *
 * ⚠ SEM OPTIONAL CHAINING: o JSVM deste projeto já falhou com sintaxe moderna.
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

    /** Regra 3: restrição que não devolve nada não pode trancar ninguém para fora. */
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
