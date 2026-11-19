/// <reference path="../pb_data/types.d.ts" />

/**
 * 0039 — Marca de conflito aceito na OS.
 *
 * POR QUE ESSE CAMPO EXISTE
 *
 * A checagem de conflito de agenda vivia só na rota `/crm/agendar`. O agente
 * NÃO chama rota: ele escreve na coleção pelas ferramentas. Então, ao dar ao
 * agente comercial a permissão de criar OS, ele furaria a validação e marcaria
 * dois serviços no mesmo horário do mesmo técnico sem avisar ninguém.
 *
 * A correção é mover a regra para a COLEÇÃO (hook `os_regras.js`), onde ela
 * vale para todo mundo: a tela, o agente, importação e quem chamar a API
 * direto. Regra no servidor, uma vez, em vez de repetida em três lugares.
 *
 * `ignorar_conflito` é a escotilha: quando o conflito é real e proposital (dois
 * atendimentos curtos no mesmo endereço, por exemplo), quem tem permissão marca
 * a caixa e assume. Sem a escotilha, a regra viraria bloqueio absoluto e
 * atrapalharia o caso legítimo.
 */
migrate(
  (app) => {
    const os = app.findCollectionByNameOrId('service_orders')
    if (!os.fields.getByName('ignorar_conflito')) {
      os.fields.add(new BoolField({ name: 'ignorar_conflito' }))
      app.save(os)
    }
  },
  (app) => {
    try {
      const os = app.findCollectionByNameOrId('service_orders')
      const campo = os.fields.getByName('ignorar_conflito')
      if (campo) {
        os.fields.removeById(campo.id)
        app.save(os)
      }
    } catch (_) {}
  },
)
