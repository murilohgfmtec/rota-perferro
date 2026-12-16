/// <reference path="../pb_data/types.d.ts" />

// 0120 - ID DO VENDEDOR NO BLING, NO USUARIO DO ROTA (16/12/2026).
//
// PEDIDO: "O pedido aberto no bling ficou correto, exceto que ele não colocou o
// vendedor, coloquei agora o regis manualmente nos pedidos."
//
// POR QUE AQUI E NAO NO ESPELHO: a primeira tentativa (coleção `bling_vendedores`
// com casamento por nome) falhou na prática — 10 vendedores gravados e nenhum
// vínculo confiável. Casar nome é frágil ("REGIS" x "REGIS HATTANDA" x
// "REGIS H. FERREIRA") e vendedor errado no pedido é comissão errada.
//
// O CAMINHO CERTO É EXPLÍCITO: o dono informa, uma vez por pessoa, o id do
// vendedor no Bling. O hook do pedido lê esse campo e manda `vendedor: { id }`.
// Sem adivinhação, sem depender de sincronização, sem 504.
//
// `text` e não `number`: é identificador, não valor — não se soma nem se
// compara por grandeza, e texto não perde zero à esquerda.
//
// OPCIONAL: usuário sem esse campo continua funcionando; o pedido sai sem
// vendedor (como antes) em vez de falhar.

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('users')

    // `col.fields.add(...)` + `app.save(col)` — campo criado só por ALTER TABLE
    // é IGNORADO em silêncio no `set()`.
    const jaTem = (() => {
      try {
        return !!col.fields.getByName('bling_vendedor_id')
      } catch (_) {
        return false
      }
    })()

    if (!jaTem) {
      col.fields.add(new TextField({ name: 'bling_vendedor_id', max: 40 }))
      app.save(col)
      console.log('0120: users ganhou bling_vendedor_id.')
    } else {
      console.log('0120: users ja tinha bling_vendedor_id.')
    }
  },
  (app) => {
    // Rollback: o campo fica. Apagar perderia o id configurado pelo dono.
    console.log('0120: sem rollback — campo opcional nao atrapalha.')
  },
)
