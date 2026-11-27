/// <reference path="../pb_data/types.d.ts" />

/**
 * DÁ AOS ASSISTENTES ACESSO AOS CLIENTES DO BLING — correção da 0060.
 *
 * A 0060 rodou sem erro mas NÃO fez efeito: chamei
 *   $ai.agents.putTools('assistente-comercial', [...])
 * quando a assinatura correta é
 *   $ai.agents.putTools(app, 'assistente-comercial', [...])
 *
 * O `app` é o primeiro argumento. Sem ele a chamada lançou exceção, meu
 * try/catch engoliu, e o agente continuou sem a ferramenta — verificado com
 * `skip_cloud_cloud_describe_agent`: 14 ferramentas, nenhuma `bling_contatos`.
 *
 * LIÇÃO: `try/catch` em torno de chamada de configuração de agente esconde
 * falha que o build não vê. Depois de migration que mexe em agente, CONFERIR
 * com `describe_agent`, nunca confiar no "aplicado".
 *
 * `putTools` faz upsert por (collection, actAs): não apaga as outras
 * ferramentas. Confirmado na referência de migrations.
 */
migrate(
  (app) => {
    const ferramenta = [
      { collection: 'bling_contatos', perms: { list: true, read: true }, actAs: 'user' },
    ]

    // Sem try/catch: se falhar, a migration falha e eu vejo. Silêncio aqui
    // significa "achei que tinha dado certo" — foi o que aconteceu na 0060.
    $ai.agents.putTools(app, 'assistente-comercial', ferramenta)
    $ai.agents.putTools(app, 'assistente-rota', ferramenta)
  },
  (app) => {
    /* permissões de agente: reverter exigiria reescrever a lista inteira */
  },
)
