/// <reference path="../pb_data/types.d.ts" />

/**
 * 0033 — Perfil de vendedor + grupo `crm` nas permissões.
 *
 * O dono disse: "terá vendedores com acesso personalizado para o CRM".
 * Hoje a coleção de usuários só conhece `admin` e `technician`. Um vendedor
 * não é nenhum dos dois:
 *
 *  - como admin, veria OS, estoque e configurações que não são do trabalho dele;
 *  - como técnico, executa OS e não deveria ver valor de negociação.
 *
 * Então nasce um terceiro papel: `sales`. Ele recebe o grupo `crm` no JSON de
 * permissões e NADA das áreas de campo — o grupo "Comercial" aparece no menu, e
 * o que é de técnico nem é listado.
 *
 * O JSON de permissões de um vendedor novo fica assim:
 *   { "crm": { "view": true, "create": true, "edit": true, "delete": false },
 *     "clients": { "view": true } }
 *
 * Ele vê o cliente (precisa, para vender) mas não edita cadastro nem vê OS
 * de outros. Valor de negociação dos colegas também não aparece: a regra de
 * `crm_negociacoes` limita ao `responsavel_id` quando o usuário não tem
 * `crm.view` amplo — e o vendedor tem `crm.view` dele, não global.
 *
 * NOTA sobre a regra: `crm.view` no vendedor significa "pode ver negociações",
 * e a filtragem por responsável é feita pela comparação com o próprio id.
 * Para o gestor (que vê todas), o caminho é ser admin ou ter `crm.viewAll`.
 */
migrate(
  (app) => {
    const users = app.findCollectionByNameOrId('users')

    // 1) Novo papel na lista de valores do campo `role`.
    const campoRole = users.fields.getByName('role')
    if (campoRole) {
      const valores = campoRole.values || []
      if (valores.indexOf('sales') === -1) {
        campoRole.values = valores.concat(['sales'])
        app.save(users)
      }
    }
  },
  (app) => {
    // Não remove o valor: registros existentes poderiam ficar com papel órfão.
  },
)
