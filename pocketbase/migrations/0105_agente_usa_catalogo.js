/// <reference path="../pb_data/types.d.ts" />

// 0105 - O AGENTE USA O CATALOGO, NUNCA INVENTA EQUIPAMENTO.
//
// SEGUNDO ERRO RELATADO PELO DONO (15/12/2026):
//   "O agente escreve o modelo do equipamento nas observações, ao invés de
//    adicionar o modelo do equipamento da lista de catálogo, o que criou um
//    orçamento sem as descrições técnicas e as imagens do equipamento. O agente
//    sempre precisa adicionar equipamentos cadastrados, nunca criar
//    equipamentos novos ou apenas escrever o nome na descrição sem adicionar um
//    equipamento."
//
// CAUSA MEDIDA: o agente NAO TINHA a colecao `catalog_items` entre as
// ferramentas. Sem ela, nao tinha como escolher o produto do cadastro — o unico
// caminho era digitar o nome. A migration 0104 ja deu a ferramenta; esta aqui
// ensina a usar e proibe o atalho.
//
// O QUE O ITEM DE CATALOGO ENTREGA SOZINHO (medido no CP1500):
//   descricao comercial, ficha tecnica linha a linha e as fotos do cadastro.
// Item digitado a mao nao tem nada disso — o PDF sai sem imagem e sem ficha.
//
// putMemories e ADITIVO. Migration nova porque migration aplicada nao reexecuta.

migrate(
  (app) => {
    const comercial = [
      'EQUIPAMENTO — SEMPRE DO CATALOGO, NUNCA ESCRITO A MAO (15/12/2026). ' +
        'Para adicionar equipamento ao orcamento, use a colecao catalog_items: leia o ' +
        'item e mande os itens do orcamento com catalog_item_id preenchido. E o ' +
        'catalog_item_id que traz descricao comercial, ficha tecnica e FOTOS para o ' +
        'PDF. Item sem catalog_item_id sai sem imagem e sem especificacao — foi o ' +
        'defeito que o dono apontou.',

      'EQUIPAMENTO — PROIBIDO CRIAR PRODUTO NOVO. Nunca crie item em catalog_items. ' +
        'Se o modelo que o cliente quer nao existe no catalogo, PARE e avise: ' +
        '"esse modelo nao esta no catalogo, preciso que cadastrem antes". Inventar ' +
        'produto cria catalogo sujo e orcamento sem ficha tecnica.',

      'EQUIPAMENTO — PROIBIDO ESCREVER O MODELO NAS OBSERVACOES OU NA DESCRICAO ' +
        'COMO SE FOSSE O ITEM (15/12/2026). As observacoes do orcamento sao para ' +
        'condicao comercial (frete, montagem, prazo, garantia). Se voce escrever ' +
        '"CP1500" na descricao de um item avulso em vez de vincular o item do ' +
        'catalogo, o orcamento perde descricao tecnica e foto.',

      'EQUIPAMENTO — O QUE VAI NAS OBSERVACOES. Frete, montagem, parte eletrica e ' +
        'hidraulica, prazo, garantia e o que cada aparelho acompanha naquela venda ' +
        '(suporte, duto, difusor, calha). Isso PROTEGE a empresa e o cliente: o que ' +
        'foi combinado fica no documento. O que NAO pode e escrever o MODELO do ' +
        'produto ali em vez de vincular o item do catalogo — sao coisas diferentes.',

      'EQUIPAMENTO — TAMBEM REGISTRE NA NEGOCIACAO. Alem do item do orcamento, ' +
        'registre o aparelho em crm_negociacao_equipamentos (negociacao_id, ' +
        'equipment_id quando o cliente ja tem o equipamento cadastrado, descricao e ' +
        'quantidade). Isso e o que liga a venda ao parque instalado do cliente.',

      'EQUIPAMENTO — QUANDO E EQUIPAMENTO NOVO DE VENDA. Se o cliente esta comprando ' +
        'o aparelho, o vinculo e com o item do catalogo (catalog_item_id), nao com ' +
        'equipments. A colecao equipments e o parque que o cliente JA TEM, com ' +
        'codigo de patrimonio — nao use para venda de aparelho novo.',
    ]

    $ai.agents.putMemories(
      app,
      'assistente-comercial',
      comercial.map(function (t) {
        return { type: 'text', payload: { text: t } }
      }),
    )
    console.log('0105: ' + comercial.length + ' regras de equipamento/catalogo no comercial.')
  },
  (app) => {
    console.log('0105: sem rollback, memoria de negocio nao se apaga.')
  },
)
