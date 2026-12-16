/// <reference path="../pb_data/types.d.ts" />

// 0118 - TÉCNICO PADRÃO DAS VENDAS (dono, 16/12/2026).
//
// PEDIDO: "O único técnico efetivo é o ADRIANO GOMES FERREIRA, logo se uma
// negociação o vendedor não colocar [técnico], pode colocar o adriano como
// técnico e abrir a OS."
//
// O PROBLEMA QUE ISSO RESOLVE: as OS geradas pela venda nasciam com
// `technician_id` vazio. OS sem técnico não aparece na lista de ninguém e não
// baixa estoque — a visita fica órfã até alguém abrir e atribuir na mão.
// Eu tinha deixado vazio de propósito porque o `responsavel_id` da negociação é
// o VENDEDOR (que fecha e não executa). O dono resolveu a dúvida agora: quem
// executa é o Adriano.
//
// POR QUE VAI NA COLEÇÃO `empresa` E NÃO NO CÓDIGO: o técnico efetivo MUDA —
// sai um, entra outro. Fixar o id `p6hve7igqy7sjd9` no hook faria o sistema
// continuar mandando visita para quem já saiu da empresa, e ninguém ligaria o
// defeito ao código. Como dado de configuração, trocar é um clique na tela.
//
// POR QUE RELAÇÃO E NÃO TEXTO: com relação o PocketBase valida que a pessoa
// existe, e a tela pode listar só quem é técnico. Texto livre viraria "Adriano",
// "ADRIANO GOMES" e "adriano" — três técnicos para a mesma pessoa.
//
// ⚠ O HOOK NÃO PODE QUEBRAR SE O CAMPO ESTIVER VAZIO: se o dono desativar o
// técnico padrão, a OS volta a nascer sem técnico (com o aviso no texto) em vez
// de a venda falhar. Venda perdida é pior que OS sem técnico.

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('empresa')

    // `col.fields.add(...)` + `app.save(col)` — não basta ALTER TABLE: campo que
    // existe no SQLite e não no schema é IGNORADO em silêncio no `set()`.
    const jaTem = function (nome) {
      try {
        return !!col.fields.getByName(nome)
      } catch (_) {
        return false
      }
    }

    if (!jaTem('tecnico_padrao_id')) {
      col.fields.add(
        new RelationField({
          name: 'tecnico_padrao_id',
          collectionId: '_pb_users_auth_',
          maxSelect: 1,
          cascadeDelete: false,
          required: false,
        }),
      )
    }

    app.save(col)

    /**
     * Já aponto para o Adriano, porque o dono disse que hoje é ele o único
     * técnico efetivo. Só preencho se estiver vazio — se alguém já tiver
     * configurado outro, a escolha da pessoa vale mais que a minha.
     */
    try {
      const empresa = app.findFirstRecordByFilter('empresa', 'id != ""')
      if (empresa && !empresa.getString('tecnico_padrao_id')) {
        const adriano = app.findFirstRecordByFilter(
          'users',
          "name ~ 'ADRIANO' && role = 'technician'",
        )
        if (adriano) {
          empresa.set('tecnico_padrao_id', adriano.id)
          app.save(empresa)
          console.log('0118: tecnico padrao = ' + adriano.getString('name'))
        } else {
          console.log('0118: campo criado; nenhum ADRIANO tecnico encontrado para preencher.')
        }
      } else if (empresa) {
        console.log('0118: tecnico padrao ja configurado, mantido.')
      }
    } catch (err) {
      // Não uso throw: falhar aqui impediria a migration inteira de aplicar e o
      // campo (que é o que importa) já está salvo acima.
      console.log('0118: campo criado; nao consegui preencher o padrao: ' + String(err))
    }
  },
  (app) => {
    // Rollback: o campo fica. Apagar coluna com escolha do dono perde a
    // configuração e um campo vazio é inofensivo.
    console.log('0118: sem rollback — campo opcional nao atrapalha.')
  },
)
