/// <reference path="../pb_data/types.d.ts" />

/**
 * CONSERTA `bling_contatos`: adiciona os campos que a 0056 não criou.
 *
 * O QUE ACONTECEU
 * A migration 0056 criou a coleção com os campos declarados DENTRO do
 * `new Collection({ fields: [...] })`, e eles não foram aplicados — a coleção
 * nasceu só com o `id`. O resultado foi pior que um erro: a sincronização
 * rodou, gravou 500 registros VAZIOS e respondeu `ok: true`. Nenhuma tela
 * mostraria erro; a consulta voltaria vazia para sempre.
 *
 * Lição que generaliza: em migration, declarar campos dentro de
 * `new Collection()` passa pelo build sem reclamar e pode não persistir. O
 * caminho seguro é `app.save(col)` e depois `app.save(new Field(...))` por
 * campo, conferindo com `skip_cloud_get_collection_details`.
 *
 * Também apaga os 500 registros vazios: eles não têm `bling_id`, então não
 * servem nem para reconciliar. A sincronização os recria já preenchidos.
 */
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('bling_contatos')

    // Em vez de confiar no que veio, adicionamos o que FALTA. Âncora no nome
    // do campo: rodar de novo não duplica nem falha.
    const existentes = {}
    for (let i = 0; i < col.fields.length; i++) {
      existentes[col.fields[i].name] = true
    }

    function add(campo) {
      if (!existentes[campo.name]) col.fields.add(campo)
    }

    add(new TextField({ name: 'bling_id', required: true }))
    add(new NumberField({ name: 'id_bling' }))
    add(new TextField({ name: 'nome' }))
    add(new TextField({ name: 'numero_documento' }))
    add(new TextField({ name: 'tipo_pessoa' }))
    add(new TextField({ name: 'email' }))
    add(new TextField({ name: 'telefone' }))
    add(new TextField({ name: 'celular' }))
    add(new TextField({ name: 'endereco' }))
    add(new TextField({ name: 'numero' }))
    add(new TextField({ name: 'complemento' }))
    add(new TextField({ name: 'bairro' }))
    add(new TextField({ name: 'cidade' }))
    add(new TextField({ name: 'uf' }))
    add(new TextField({ name: 'cep' }))
    add(new TextField({ name: 'situacao' }))
    add(new TextField({ name: 'tipos' }))
    add(new BoolField({ name: 'cliente' }))
    add(new BoolField({ name: 'fornecedor' }))
    add(new TextField({ name: 'cliente_rota_id' }))
    add(new TextField({ name: 'sincronizado_em' }))
    add(new AutodateField({ name: 'created', onCreate: true, onUpdate: false }))
    add(new AutodateField({ name: 'updated', onCreate: true, onUpdate: true }))

    // ORDEM IMPORTA: apaga PRIMEIRO, indexa depois.
    //
    // Na primeira tentativa o índice único falhou com "UNIQUE constraint
    // failed: bling_contatos.bling_id". Motivo: os 500 registros vazios que a
    // sincronização criou têm `bling_id` VAZIO, e vazio repetido viola o
    // único. Limpar depois de indexar nunca chegaria a rodar.
    //
    // Como o campo acabou de ser criado, todo registro antigo está com
    // `bling_id` nulo: apagar todos é seguro e é dado derivado (a
    // sincronização recria completo).
    try {
      const vazios = app.findRecordsByFilter('bling_contatos', 'id != ""', '', 3000, 0)
      for (let i = 0; i < vazios.length; i++) {
        try {
          app.delete(vazios[i])
        } catch (_) {}
      }
    } catch (_) {}

    col.indexes = [
      'CREATE UNIQUE INDEX idx_bling_contato_id ON bling_contatos (bling_id)',
      'CREATE INDEX idx_bling_contato_nome ON bling_contatos (nome)',
      'CREATE INDEX idx_bling_contato_doc ON bling_contatos (numero_documento)',
    ]

    app.save(col)
  },
  (app) => {
    // Reverter aqui só remove os campos; a coleção fica (ninguém depende dela
    // para o app funcionar, é cache de consulta).
    try {
      const col = app.findCollectionByNameOrId('bling_contatos')
      const manter = []
      for (let i = 0; i < col.fields.length; i++) {
        if (col.fields[i].name === 'id') manter.push(col.fields[i])
      }
      col.fields = manter
      app.save(col)
    } catch (_) {}
  },
)
