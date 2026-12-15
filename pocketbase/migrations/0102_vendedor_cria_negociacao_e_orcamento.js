/// <reference path="../pb_data/types.d.ts" />

// 0102 - O VENDEDOR VOLTA A CRIAR NEGOCIACAO E ORCAMENTO.
//
// RELATO DO DONO (15/12/2026): "Um vendedor tentou criar um orçamento pelo
// assistente, enviou os dados do cliente e do orçamento, ele criou o cadastro
// mas não o orçamento e negociação." O assistente culpou "permissão do CRM".
//
// CAUSA MEDIDA (com o login real do vendedor, não por leitura):
//
//   O vendedor tem `role = 'sales'` e o JSON de permissões dele NÃO tem a chave
//   `crm`. A regra de coleção de negociacao e de proposta exige:
//       @request.auth.permissions.crm.create = true
//   — só admin passa por papel. Resultado medido:
//       vendedor -> POST /api/collections/crm_negociacoes/records  -> 400
//       admin    -> o MESMO POST, mesmos dados                    -> 200
//   Ou seja: não era dado faltando, era a regra da coleção.
//
//   E o pior: pelo HOOK a mesma pessoa CONSEGUE. `hooks/crm_negociacoes.js`
//   checa `role === 'sales' || permissions.crm.create`, então a TELA funciona.
//   Medido:
//       vendedor -> POST /backend/v1/crm/negociacoes (com client_id) -> 200
//       vendedor -> POST /backend/v1/crm/propostas                  -> 200
//   O assistente NÃO usa hook: as ferramentas dele são coleções. Por isso só o
//   caminho do assistente quebrava. Duas portas com regras diferentes para a
//   mesma pessoa é o defeito de fundo.
//
// CORREÇÃO, nas duas frentes:
//   1. Achata `permissions.crm` nos usuários `sales` que não têm a chave, para
//      a tela (que lê `permissions[area]` no AuthContext) e a coleção
//      concordarem. `crm.delete` fica FALSE: vendedor não apaga negociação.
//   2. As regras de coleção de negociacao e proposta passam a aceitar
//      `role = 'sales'`, igual ao hook. Assim o assistente e a tela enxergam a
//      mesma permissão.
//
// POR QUE AS DUAS: sem (1) a tela perde o menu Comercial em perfis novos; sem
// (2) o assistente continua bloqueado. Cada uma resolve uma porta.

migrate(
  (app) => {
    // ── 1) permissions.crm nos vendedores ────────────────────────────────
    let ajustados = 0
    let usuarios = []
    try {
      usuarios = app.findRecordsByFilter('users', "role = 'sales'", '-id', 200, 0)
    } catch (_) {
      usuarios = []
    }

    for (let i = 0; i < usuarios.length; i++) {
      const u = usuarios[i]
      let atual = {}
      try {
        const bruto = u.getString('permissions')
        if (bruto) atual = JSON.parse(bruto)
      } catch (_) {
        atual = {}
      }
      if (atual.crm) continue // já tem: não sobrescreve escolha da direção

      atual.crm = { view: true, create: true, edit: true, delete: false }
      try {
        u.set('permissions', atual)
        app.save(u)
        ajustados++
      } catch (err) {
        console.log('0102: falha ao ajustar usuario: ' + String(err))
      }
    }
    console.log('0102: permissions.crm aplicado em ' + ajustados + ' vendedor(es).')

    // ── 2) Regras de coleção: aceitar role = 'sales' ─────────────────────
    //
    // Mantenho a condição antiga e acrescento a nova. Assim nenhum perfil que
    // já funcionava perde acesso.
    const ALVOS = ['crm_negociacoes', 'crm_propostas']

    for (let a = 0; a < ALVOS.length; a++) {
      const nome = ALVOS[a]
      let col = null
      try {
        col = app.findCollectionByNameOrId(nome)
      } catch (_) {
        console.log('0102: colecao ' + nome + ' nao encontrada, pulando.')
        continue
      }

      if (nome === 'crm_negociacoes') {
        col.listRule =
          "@request.auth.id != '' && (@request.auth.role = 'admin' || @request.auth.role = 'sales' || responsavel_id = @request.auth.id || @request.auth.permissions.crm.view = true)"
        col.viewRule =
          "@request.auth.id != '' && (@request.auth.role = 'admin' || @request.auth.role = 'sales' || responsavel_id = @request.auth.id || @request.auth.permissions.crm.view = true)"
        col.createRule =
          "@request.auth.id != '' && (@request.auth.role = 'admin' || @request.auth.role = 'sales' || @request.auth.permissions.crm.create = true)"
        col.updateRule =
          "@request.auth.id != '' && (@request.auth.role = 'admin' || responsavel_id = @request.auth.id || @request.auth.permissions.crm.edit = true || @request.auth.role = 'sales')"
      } else {
        col.listRule =
          "@request.auth.id != '' && (@request.auth.role = 'admin' || @request.auth.role = 'sales' || @request.auth.permissions.crm.view = true)"
        col.viewRule =
          "@request.auth.id != '' && (@request.auth.role = 'admin' || @request.auth.role = 'sales' || @request.auth.permissions.crm.view = true)"
        col.createRule =
          "@request.auth.id != '' && (@request.auth.role = 'admin' || @request.auth.role = 'sales' || @request.auth.permissions.crm.create = true)"
        col.updateRule =
          "@request.auth.id != '' && (@request.auth.role = 'admin' || @request.auth.role = 'sales' || @request.auth.permissions.crm.edit = true)"
      }

      // deleteRule NAO e tocado: continua admin-only de proposito.
      try {
        app.save(col)
        console.log('0102: regras de ' + nome + ' atualizadas.')
      } catch (err) {
        console.log('0102: FALHOU ao salvar ' + nome + ': ' + String(err))
      }
    }
  },
  (app) => {
    // Volta a regra anterior (sem o ramo de sales). Nao mexe em permissions,
    // porque permissao de usuario e dado, nao estrutura.
    const nomes = ['crm_negociacoes', 'crm_propostas']
    for (let i = 0; i < nomes.length; i++) {
      try {
        const col = app.findCollectionByNameOrId(nomes[i])
        if (nomes[i] === 'crm_negociacoes') {
          col.listRule =
            "@request.auth.id != '' && (@request.auth.role = 'admin' || responsavel_id = @request.auth.id || @request.auth.permissions.crm.view = true)"
          col.viewRule =
            "@request.auth.id != '' && (@request.auth.role = 'admin' || responsavel_id = @request.auth.id || @request.auth.permissions.crm.view = true)"
          col.createRule =
            "@request.auth.id != '' && (@request.auth.role = 'admin' || @request.auth.permissions.crm.create = true)"
          col.updateRule =
            "@request.auth.id != '' && (@request.auth.role = 'admin' || responsavel_id = @request.auth.id || @request.auth.permissions.crm.edit = true)"
        } else {
          col.listRule =
            "@request.auth.id != '' && (@request.auth.role = 'admin' || @request.auth.permissions.crm.view = true)"
          col.viewRule =
            "@request.auth.id != '' && (@request.auth.role = 'admin' || @request.auth.permissions.crm.view = true)"
          col.createRule =
            "@request.auth.id != '' && (@request.auth.role = 'admin' || @request.auth.permissions.crm.create = true)"
          col.updateRule =
            "@request.auth.id != '' && (@request.auth.role = 'admin' || @request.auth.permissions.crm.edit = true)"
        }
        app.save(col)
      } catch (_) {}
    }
  },
)
