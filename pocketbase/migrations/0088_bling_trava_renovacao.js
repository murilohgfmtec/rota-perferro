/// <reference path="../pb_data/types.d.ts" />

/**
 * 0088 — TRAVA DE RENOVAÇÃO DO TOKEN DO BLING.
 *
 * PROBLEMA (dono, 02/12/2026): "agora precisa corrigir de uma vez por todas o
 * problema de acessar o bling. Novamente aconteceu isso e foi atualizado ontem.
 * Não posso ficar entrando todo dia para atualizar o token."
 *
 * DIAGNÓSTICO: não era expiração, era CORRIDA. O Bling rotaciona o refresh
 * token a cada uso (o anterior morre na hora) e havia TRÊS rotinas renovando
 * sem combinar: cron de pedidos (15 min), cron de token (9h/21h) e o
 * `sincronizar` da tela. Duas delas liam o mesmo refresh, a primeira girava, a
 * segunda usava o já morto — "Invalid refresh token" — e o banco ficava com o
 * token consumido. Só voltava com autorização manual, todo dia.
 *
 * SOLUÇÃO: campo `renovando_desde`. Quem grava primeiro leva a vez; a outra
 * rotina vê a marca fresca e usa o token novo sem renovar.
 *
 * CAMPO POR MIGRATION (e não só `set()` no hook): no PocketBase, `set()` num
 * campo que não existe no schema é IGNORADO EM SILÊNCIO — o save dá `ok: true`
 * e o valor fica nulo. Seria uma trava que nunca trava.
 */
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('bling_config')

    let tem = false
    for (let i = 0; i < col.fields.length; i++) {
      if (col.fields[i].name === 'renovando_desde') tem = true
    }
    if (!tem) {
      col.fields.add(new TextField({ name: 'renovando_desde' }))
      app.save(col)
    }

    // Limpa marca antiga de um processo que morreu no meio da renovação.
    let cfg = null
    try {
      cfg = app.findFirstRecordByFilter('bling_config', 'chave = {:c}', { c: 'bling' })
    } catch (_) {
      cfg = null
    }
    if (cfg && cfg.getString('renovando_desde')) {
      cfg.set('renovando_desde', '')
      app.save(cfg)
    }
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('bling_config')
      // Não remove o campo: apagar perderia a trava de quem já tiver o código
      // novo rodando. Campo vazio não faz mal.
      col.name = col.name
      app.save(col)
    } catch (_) {}
  },
)
