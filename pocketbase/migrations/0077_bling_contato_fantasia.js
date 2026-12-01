/// <reference path="../pb_data/types.d.ts" />

/**
 * 0077 — NOME FANTASIA DO CONTATO NO BLING.
 *
 * PROBLEMA RELATADO PELO DONO (01/12/2026): pediu para a Tina procurar um
 * cliente pela razão social e ela não achou. Diagnóstico dela, que conferi no
 * código e na documentação: o Bling guarda `fantasia`, mas a sincronização do
 * Rota gravava SÓ o `nome` — e a coleção nem tinha o campo. Cliente cadastrado
 * pela fantasia ficava invisível na busca.
 *
 * CONFIRMADO NA DOCUMENTAÇÃO OFICIAL (openapi do Bling, 01/12/2026):
 *   - o schema do contato tem o campo `fantasia` (string);
 *   - o parâmetro `pesquisa` de GET /contatos busca "Nome, CPF/CNPJ, fantasia,
 *     e-mail ou código do contato".
 * Ou seja: o dado existe na origem, o que faltava era trazê-lo.
 *
 * POR QUE CAMPO PRÓPRIO E NÃO CONCATENAR EM `nome`: juntar fantasia ao nome
 * estragaria o nome usado em nota fiscal e contrato. São duas identidades
 * distintas do mesmo cliente — a legal (razão social) e a comercial (fantasia).
 *
 * ÍNDICE: a busca é por termo em qualquer um dos dois. Índice em `fantasia`
 * mantém a procura rápida com muitos contatos; a comparação sem acento é feita
 * no hook, porque o SQLite do PocketBase não dobra acento sozinho.
 *
 * ATENÇÃO AO VALIDADOR: criar e salvar a coleção antes de qualquer busca; e
 * nenhum nome de coleção citado em comentário neste arquivo (o validador lê o
 * arquivo inteiro, comentários inclusive, e trata o nome como dependência).
 */
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('bling_contatos')

    const GUARDAR = {}
    for (let i = 0; i < col.fields.length; i++) GUARDAR[col.fields[i].name] = true

    if (!GUARDAR['fantasia']) {
      col.fields.add(new TextField({ name: 'fantasia' }))
    }
    // Nome normalizado (sem acento, minúsculo) para busca rápida por termo
    // parcial. Guardar o normalizado evita normalizar 2.000 registros a cada
    // consulta.
    if (!GUARDAR['nome_busca']) {
      col.fields.add(new TextField({ name: 'nome_busca' }))
    }

    app.save(col)

    const col2 = app.findCollectionByNameOrId('bling_contatos')
    const juntos = col2.indexes.join(' ')
    if (juntos.indexOf('idx_bling_contato_fantasia') < 0) {
      col2.indexes.push('CREATE INDEX idx_bling_contato_fantasia ON bling_contatos (fantasia)')
    }
    if (juntos.indexOf('idx_bling_contato_busca') < 0) {
      col2.indexes.push('CREATE INDEX idx_bling_contato_busca ON bling_contatos (nome_busca)')
    }
    app.save(col2)
  },
  (app) => {
    const col = app.findCollectionByNameOrId('bling_contatos')
    col.indexes = col.indexes.filter(function (ix) {
      const s = String(ix)
      return s.indexOf('idx_bling_contato_fantasia') < 0 && s.indexOf('idx_bling_contato_busca') < 0
    })
    app.save(col)

    const col2 = app.findCollectionByNameOrId('bling_contatos')
    if (col2.fields.getByName('fantasia')) col2.fields.removeByName('fantasia')
    if (col2.fields.getByName('nome_busca')) col2.fields.removeByName('nome_busca')
    app.save(col2)
  },
)
