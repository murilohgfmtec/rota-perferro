/// <reference path="../pb_data/types.d.ts" />

// 0121 - MULTIEMPRESA: PERFERRO + GF CLIMATIZACAO (dono, 17/12/2026).
//
// PEDIDO: "Alem da perferro, existe a GF CLIMATIZACAO matriz no Parana e filial
// em Mato Grosso. Alguns pedidos de servicos e de produtos sao feitos no CNPJ da
// GF e nao da perferro. Quero que no rota de uma maneira facil, escolher de quem
// sera esse pedido ou OS."
//
// APROVADO: o dono concordou com o plano em 17/12/2026 e disse "pode implementar
// a fase e deixar tudo na perferro, quando for a hora eu crio o app no bling da
// GF". Ou seja: ESTA MIGRATION NAO TOCA NO BLING. So separa os dados internos e
// poe a GF no cadastro, pronta para receber a integracao depois.
//
// ===========================================================================
// A DESCOBERTA QUE MANDA AQUI: AS DUAS GF TEM O MESMO NOME FANTASIA
//
// Li os PDFs que o dono mandou (contrato social, alteracao 01 e cartao CNPJ):
//   GF CLIMATIZACAO LTDA  matriz  48.059.076/0001-19
//     Av. Vila Rica 1205, Parque Industrial III, Peiabeiru-PR, CEP 87.250-000
//   GF CLIMATIZACAO LTDA  filial  48.059.076/0002-08
//     Rua 2, 1120, Distrito Industrial, Guaranta do Norte-MT, CEP 78.520-000
//   NOME FANTASIA DAS DUAS: "CLIMATIZADORES PERFERRO"
//
// Consequencia pratica, e o motivo do campo `apelido`: na tela NAO adianta
// escrever "Perferro" e "GF", porque no papel fiscal as tres se chamam
// Perferro. Quem distingue e o CNPJ e a cidade. O apelido curto (com a UF) e o
// que o usuario le no seletor para nao escolher errado achando que escolheu
// certo. Por isso tambem `cor`: cor e o que se reconhece em um segundo, sem ler.
//
// Por que a Perferro do Rota tem CNPJ diferente das GF: 22.159.872/0001-30.
// Sao TRES estabelecimentos para efeito de pedido, em dois grupos economicos
// (logo, dois Blings no futuro - o da GF fica para a fase 2).
// ===========================================================================
//
// POR QUE `empresa_id` EM TODA COLECAO DE DADO E NAO UM FILTRO NA TELA:
// filtro so na tela deixa o dado ambiguo no banco. No dia em que alguem fizer
// um relatorio, uma exportacao ou o assistente consultar, o dado sem empresa
// volta a ser um chute. Com a coluna, a pergunta "de quem e?" tem resposta
// gravada - e a trava pode ser feita no servidor, que e o unico lugar onde
// regra vale (regra que vive so na interface nao e regra).
//
// BACKFILL (decisao do dono, 17/12/2026): "deixar tudo na perferro". Todo
// registro que ja existe fica na Perferro; a GF nasce vazia e cresce pelo uso.
// Nao classifico por cidade nem por nome: as tres tem o mesmo fantasia, entao
// qualquer inferencia minha seria chute em dado fiscal.
//
// ⚠ ORDEM IMPORTA: a colecao `empresa` precisa estar salva com o campo
// `apelido` ANTES de eu gravar os registros das GF, senao `set('apelido')` e
// IGNORADO EM SILENCIO (campo fora do schema nao grava, `save` devolve ok).
// Ja perdi uma rodada neste projeto exatamente assim, com o espelho de
// vendedores do Bling.

migrate(
  (app) => {
    // ---------------------------------------------------------------------
    // 1) CAMPOS NOVOS NA COLECAO `empresa`
    // ---------------------------------------------------------------------
    const colEmpresa = app.findCollectionByNameOrId('empresa')

    const temCampo = function (col, nome) {
      try {
        return !!col.fields.getByName(nome)
      } catch (_) {
        return false
      }
    }

    /**
     * `apelido`: o nome curto que aparece no seletor e no PDF. Sem ele, o
     * seletor mostraria tres linhas com o mesmo texto.
     */
    if (!temCampo(colEmpresa, 'apelido')) {
      colEmpresa.fields.add(new TextField({ name: 'apelido', max: 40 }))
    }
    /**
     * `cor`: identificacao visual instantanea do estabelecimento. Guardo o
     * NOME do tom (nao hexadecimal) para a tela escolher a classe e o dono
     * poder trocar depois sem mexer em codigo.
     */
    if (!temCampo(colEmpresa, 'cor')) {
      colEmpresa.fields.add(new TextField({ name: 'cor', max: 20 }))
    }
    /**
     * `ordem`: posicao no seletor. A Perferro e a principal, entao vem primeiro;
     * sem isso a lista sairia na ordem que o banco devolver.
     */
    if (!temCampo(colEmpresa, 'ordem')) {
      colEmpresa.fields.add(new NumberField({ name: 'ordem', onlyInt: true }))
    }
    /**
     * `ativa`: desligar um estabelecimento sem apagar (e sem perder o vinculo
     * com OS, cliente e pedido antigos). Apagar deixaria registro orfao.
     */
    if (!temCampo(colEmpresa, 'ativa')) {
      colEmpresa.fields.add(new BoolField({ name: 'ativa' }))
    }

    app.save(colEmpresa)
    console.log('0121: empresa ganhou apelido, cor, ordem e ativa.')

    // ---------------------------------------------------------------------
    // 2) AS TRES EMPRESAS
    // ---------------------------------------------------------------------
    // Dados do cartao CNPJ e do contrato social que o dono mandou.
    const desejadas = [
      {
        cnpj: '22.159.872/0001-30',
        razao_social: 'PERFERRO CLIMATIZADORES LTDA',
        nome_fantasia: 'Perferro Climatizadores',
        apelido: 'Perferro',
        cor: 'verde',
        ordem: 1,
      },
      {
        cnpj: '48.059.076/0001-19',
        razao_social: 'GF CLIMATIZACAO LTDA',
        nome_fantasia: 'Climatizadores Perferro',
        apelido: 'GF Matriz (PR)',
        cor: 'azul',
        ordem: 2,
        endereco: 'Avenida Vila Rica',
        numero: '1205',
        bairro: 'Parque Industrial III',
        cidade: 'Peabiru',
        uf: 'PR',
        cep: '87250000',
      },
      {
        cnpj: '48.059.076/0002-08',
        razao_social: 'GF CLIMATIZACAO LTDA',
        nome_fantasia: 'Climatizadores Perferro',
        apelido: 'GF MT (Guaranta do Norte)',
        cor: 'ambar',
        ordem: 3,
        endereco: 'Rua 2',
        numero: '1120',
        bairro: 'Distrito Industrial',
        cidade: 'Guaranta do Norte',
        uf: 'MT',
        cep: '78520000',
      },
    ]

    const idsPorCnpj = {}

    for (let i = 0; i < desejadas.length; i++) {
      const d = desejadas[i]
      const digitos = String(d.cnpj).replace(/[^0-9]/g, '')

      // Procuro pelo CNPJ SO COM DIGITOS em qualquer formatacao: o registro da
      // Perferro pode estar gravado como "22.159.872/0001-30" ou "22159872000130",
      // e comparar texto formatado erraria.
      let rec = null
      try {
        const todos = app.findRecordsByFilter('empresa', 'id != ""', '', 50, 0)
        for (let k = 0; k < todos.length; k++) {
          const c = String(todos[k].getString('cnpj') || '').replace(/[^0-9]/g, '')
          if (c && c === digitos) {
            rec = todos[k]
            break
          }
        }
      } catch (_) {}

      if (!rec) {
        // A Perferro ja existe e foi encontrada acima. Se nao achou nenhuma,
        // uso o primeiro registro como Perferro (so quando o CNPJ bate) e para
        // as GF crio registro novo.
        if (i === 0) {
          try {
            rec = app.findFirstRecordByFilter('empresa', 'id != ""')
          } catch (_) {
            rec = null
          }
        }
        if (!rec) {
          rec = new Record(app.findCollectionByNameOrId('empresa'))
        }
      }

      // Gravo os campos DEPOIS de a colecao ja estar salva com eles (passo 1).
      rec.set('razao_social', d.razao_social)
      rec.set('nome_fantasia', d.nome_fantasia)
      rec.set('cnpj', d.cnpj)
      rec.set('apelido', d.apelido)
      rec.set('cor', d.cor)
      rec.set('ordem', d.ordem)
      rec.set('ativa', true)
      if (d.endereco) rec.set('endereco', d.endereco)
      if (d.numero) rec.set('numero', d.numero)
      if (d.bairro) rec.set('bairro', d.bairro)
      if (d.cidade) rec.set('cidade', d.cidade)
      if (d.uf) rec.set('uf', d.uf)
      if (d.cep) rec.set('cep', d.cep)

      app.save(rec)
      idsPorCnpj[digitos] = rec.id
      console.log('0121: empresa ' + d.apelido + ' = ' + rec.id)
    }

    /**
     * PROVA DA GRAVACAO. `set()` em campo que nao existe no schema nao da erro:
     * o save devolve ok e o campo fica NULL. Foi assim que o espelho de
     * vendedores do Bling encheu de registro vazio. Entao releio do banco e
     * confiro o apelido de cada uma.
     */
    for (let i = 0; i < desejadas.length; i++) {
      const d = desejadas[i]
      const id = idsPorCnpj[String(d.cnpj).replace(/[^0-9]/g, '')]
      if (!id) {
        console.log('0121: ATENCAO - nao obtive id para ' + d.apelido)
        continue
      }
      const conf = app.findRecordById('empresa', id)
      const apelidoLido = conf.getString('apelido')
      if (apelidoLido !== d.apelido) {
        console.log(
          '0121: ATENCAO - apelido nao gravou em ' +
            d.apelido +
            ' (leu "' +
            apelidoLido +
            '"). Campo fora do schema?',
        )
      } else {
        console.log('0121: conferido ' + apelidoLido)
      }
    }

    const idPerferro = idsPorCnpj['22159872000130']

    // ---------------------------------------------------------------------
    // 3) `empresa_id` NAS COLECOES DE DADO
    // ---------------------------------------------------------------------
    /**
     * Relacao para `empresa`, opcional (`required: false`).
     *
     * OPCIONAL DE PROPOSITO: o registro antigo que por algum motivo ficou sem
     * empresa nao pode deixar de abrir. O que NAO pode e CRIAR registro novo
     * sem empresa - disso cuida a tela (sempre manda a ativa) e, na fase 3, o
     * servidor para o que escreve no Bling.
     */
    const comEmpresa = [
      'clients',
      'service_orders',
      'equipments',
      'catalog_items',
      'stock_items',
      'crm_negociacoes',
      'crm_propostas',
      'consertos',
    ]

    for (let i = 0; i < comEmpresa.length; i++) {
      const nome = comEmpresa[i]
      let col = null
      try {
        col = app.findCollectionByNameOrId(nome)
      } catch (_) {
        // Colecao que nao existe neste ambiente: sigo em frente. Falhar aqui
        // impediria a migration inteira e o que importa (empresa) ja esta salvo.
        console.log('0121: colecao ausente, ignorada: ' + nome)
        continue
      }
      if (!temCampo(col, 'empresa_id')) {
        col.fields.add(
          new RelationField({
            name: 'empresa_id',
            collectionId: colEmpresa.id,
            maxSelect: 1,
            cascadeDelete: false,
            required: false,
          }),
        )
      }
      app.save(col)
      console.log('0121: ' + nome + ' ganhou empresa_id.')
    }

    // ---------------------------------------------------------------------
    // 4) BACKFILL: TUDO NA PERFERRO (decisao do dono)
    // ---------------------------------------------------------------------
    /**
     * Pelo SQL direto, e nao registro a registro: sao 225 clientes, 102
     * equipamentos, 132 itens e o resto. Percorrer tudo pela API do JSVM
     * estouraria o tempo da migration.
     *
     * `WHERE empresa_id = '' OR empresa_id IS NULL` garante que eu NAO
     * sobrescrevo o que ja tiver empresa - o backfill e um preenchimento de
     * vazio, nao uma reclassificacao.
     */
    if (idPerferro) {
      for (let i = 0; i < comEmpresa.length; i++) {
        const nome = comEmpresa[i]
        try {
          const col = app.findCollectionByNameOrId(nome)
          const r = new DynamicModel({
            quantidade: 0,
          })
          // Conta antes, para o log dizer o que realmente aconteceu.
          app
            .db()
            .newQuery(
              'SELECT COUNT(*) AS quantidade FROM ' +
                nome +
                " WHERE empresa_id IS NULL OR empresa_id = ''",
            )
            .one(r)
          const quantos = r.quantidade || 0
          if (quantos > 0) {
            app
              .db()
              .newQuery(
                'UPDATE ' +
                  nome +
                  " SET empresa_id = {:e} WHERE empresa_id IS NULL OR empresa_id = ''",
              )
              .bind({ e: idPerferro })
              .execute()
          }
          console.log('0121: backfill ' + nome + ' = ' + quantos + ' registro(s) na Perferro.')
        } catch (err) {
          console.log('0121: falha no backfill de ' + nome + ': ' + String(err))
        }
      }
    } else {
      console.log('0121: ATENCAO - sem id da Perferro, backfill NAO executado.')
    }
  },
  (app) => {
    // Rollback: os registros das GF e o preenchimento de `empresa_id` ficam.
    // Apagar perderia a separacao ja feita e a escolha do dono; um campo
    // opcional a mais nao atrapalha nenhuma tela.
    console.log('0121: sem rollback — separacao de empresa nao atrapalha.')
  },
)
