/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    const config = app.findCollectionByNameOrId('bling_config')
    if (!config.fields.getByName('importar_ops')) {
      config.fields.add(new BoolField({ name: 'importar_ops' }))
      app.save(config)
    }

    const contas = app.findRecordsByFilter('bling_config', 'importar_ops = true', '', 0, 0)
    for (const conta of contas) {
      conta.set('importar_ops', false)
      app.save(conta)
    }

    // Esta tabela é só o espelho do ERP. Não apaga ordens locais nem chama o Bling.
    for (;;) {
      const importadas = app.findRecordsByFilter('bling_ops', '', 'id', 200, 0)
      if (!importadas.length) break
      for (const op of importadas) app.delete(op)
    }
  },
  (app) => {
    // A importação é opt-in no código. Remover o campo não recria as cópias apagadas.
    const config = app.findCollectionByNameOrId('bling_config')
    config.fields.removeByName('importar_ops')
    app.save(config)
  },
)
