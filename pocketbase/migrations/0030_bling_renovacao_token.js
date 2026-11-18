/// <reference path="../pb_data/types.d.ts" />

/**
 * 0030 — Renovação automática do token do Bling + técnico visível ao agente.
 *
 * DOIS PROBLEMAS RESOLVIDOS AQUI
 *
 * 1) O token do Bling vence em ~1 hora e o refresh precisa persistir o novo.
 *    Um hook NÃO consegue gravar em $secrets (só ler). Então os tokens passam a
 *    ser guardados em `bling_config`, CIFRADOS com AES-256-GCM
 *    ($security.encrypt) usando o client_secret como chave — que já é segredo
 *    e nunca sai do servidor. Em texto puro eles nunca ficam no banco, e a
 *    coleção é admin-only.
 *    Os secrets BLING_ACCESS_TOKEN/BLING_REFRESH_TOKEN continuam valendo como
 *    semente inicial: na primeira execução eles semeiam o campo cifrado.
 *
 * 2) O agente não conseguia achar o técnico pelo nome, então não conseguia
 *    vincular a OS — e OS sem técnico não aparece para ninguém e não baixa
 *    estoque. Agora ele lê a coleção `users` (só list/read) para resolver o
 *    nome em id. A RLS da coleção continua valendo: actAs user.
 */
migrate(
  (app) => {
    const cfg = app.findCollectionByNameOrId('bling_config')

    if (!cfg.fields.getByName('access_token_cifrado')) {
      cfg.fields.add(new TextField({ name: 'access_token_cifrado' }))
    }
    if (!cfg.fields.getByName('refresh_token_cifrado')) {
      cfg.fields.add(new TextField({ name: 'refresh_token_cifrado' }))
    }
    if (!cfg.fields.getByName('renovado_em')) {
      cfg.fields.add(new TextField({ name: 'renovado_em' }))
    }
    app.save(cfg)

    $ai.agents.putTools(app, 'assistente-rota', [
      { collection: 'users', perms: { list: true, read: true } },
    ])
  },
  (app) => {
    $ai.agents.deleteTools(app, 'assistente-rota', ['users'])
  },
)
