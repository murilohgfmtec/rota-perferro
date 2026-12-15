/// <reference path="../pb_data/types.d.ts" />

// 0103 - O assistente comercial preenche a negociacao e o orcamento por inteiro.
//
// CONTEXTO (15/12/2026): depois de liberar a permissao (0102), o vendedor voltou
// a criar negociacao e orcamento pelo assistente. Mas o registro nascia
// incompleto: negociacao sem etapa, sem responsavel e sem quem criou; orcamento
// sem condicao de pagamento e sem numero.
//
// CAUSA: o agente grava na COLECAO, e a logica de preenchimento mora na ROTA.
// Isso ja foi corrigido no banco (hooks `crm_negociacao_saneia.js` e
// `crm_proposta_saneia.js`), que preenchem o que vier vazio.
//
// Esta migration ensina o agente a fazer a parte que so ele sabe: PERGUNTAR
// antes de gravar. O banco preenche o padrao; o agente pergunta o que e escolha
// do vendedor (etapa do funil e condicao de pagamento).
//
// putMemories e ADITIVO. Migration nova porque migration aplicada nao reexecuta.

migrate(
  (app) => {
    const comercial = [
      'CRIAR NEGOCIACAO — PERGUNTE A ETAPA ANTES DE GRAVAR (15/12/2026). ' +
        'Antes de criar a negociacao, pergunte em uma linha em que etapa do funil ' +
        'ela entra e qual o responsavel (normalmente quem esta falando). Se ele nao ' +
        'quiser escolher, use a primeira etapa. NAO crie e pergunte depois: ' +
        'negociacao sem etapa nao aparece no funil e a venda some da vista.',

      'ORCAMENTO — CONDICAO DE PAGAMENTO SE GRAVA, NAO SE PERGUNTA DEPOIS ' +
        '(15/12/2026). A pergunta "condicao padrao ou personalizada?" precisa vir ' +
        'ANTES de gravar o orcamento, junto do resumo dos itens. Se for a padrao, ' +
        'gravar o texto padrao no campo condicoes. Se for personalizada, gravar o ' +
        'que o vendedor disse. Orcamento gravado sem condicao sai incompleto no PDF ' +
        'que vai para o cliente.',

      'ORCAMENTO — O NUMERO E O CODIGO (15/12/2026). Ao criar orcamento, NAO ' +
        'invente numero. Se o vendedor nao informar um codigo, deixe o campo numero ' +
        'vazio: o sistema gera o proximo na sequencia do ano (ORC-2026-0001...). ' +
        'Numero inventado colide com o de outro orcamento e dois documentos ' +
        'diferentes passam a ter o mesmo codigo.',

      'ORCAMENTO — ENTREGUE O LINK, NUNCA PDF POR FORA (15/12/2026). Depois de ' +
        'gravar, entregue o link /comercial/negociacao/{id}/orcamento. Nao monte PDF ' +
        'por conta propria nem resuma o orcamento como se fosse o documento.',

      'NEGOCIACAO E ORCAMENTO — O QUE O SISTEMA PREENCHE SOZINHO (15/12/2026). ' +
        'Se voce criar sem etapa, sem responsavel, sem status ou sem condicao, o ' +
        'sistema preenche com o padrao (primeira etapa, quem criou, aberta/rascunho, ' +
        '30% na entrega + 5x sem juros). Isso e rede de seguranca, NAO e licenca para ' +
        'omitir: etapa e condicao sao escolha do vendedor e devem ser perguntadas.',
    ]

    $ai.agents.putMemories(
      app,
      'assistente-comercial',
      comercial.map(function (t) {
        return { type: 'text', payload: { text: t } }
      }),
    )
    console.log('0103: ' + comercial.length + ' regras de negociacao e orcamento no comercial.')
  },
  (app) => {
    console.log('0103: sem rollback, memoria de negocio nao se apaga.')
  },
)
