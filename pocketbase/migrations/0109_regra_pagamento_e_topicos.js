/// <reference path="../pb_data/types.d.ts" />

// 0109 - REGRA DE CONDICAO DE PAGAMENTO E OBSERVACOES EM TOPICOS NO AGENTE.
//
// PEDIDO DO DONO (15/12/2026), valido para os assistentes e para os bots que
// criam orcamento no Rota:
//   "Sempre coloque na forma de pagamento os valores, exemplo se for a forma
//    padrão, coloque o valor da entrada e das parcelas. Isso para cada forma
//    de pagamento"
//   "Sempre escrever as observações em forma de tópicos e não um único texto
//    corrido"
//
// ISTO E REFORCO, NAO A GARANTIA. A garantia esta no hook
// `crm_proposta_condicoes.js`, que completa os valores e quebra em topicos
// qualquer orcamento criado ou editado, venha de onde vier. Esta migration
// existe para o agente ACERTAR DE PRIMEIRA e nao precisar ser corrigido em
// silencio pelo servidor — se ele escrever uma condicao sem valores e o hook
// completar, o agente conta ao vendedor uma coisa e o documento sai com outra.
//
// putMemories e ADITIVO: nao apaga as regras que ja existem no agente.

migrate(
  (app) => {
    const regras = [
      'CONDIÇÃO DE PAGAMENTO — SEMPRE COM OS VALORES (15/12/2026). Nunca escreva ' +
        'forma de pagamento sem valor. "30% de entrada e 5x sem juros no boleto" ' +
        'está ERRADO: o cliente recebe boleto sem saber quanto é. Escreva o valor ' +
        'da entrada e o de cada parcela, calculados sobre o total do orçamento.',

      'CONDIÇÃO DE PAGAMENTO — FORMATO PADRÃO DA PERFERRO (use este texto, ' +
        'trocando os valores pelo total):\n' +
        'Pagamento:\n' +
        'Entrada: R$ [30% do total] (30%) na montagem do equipamento, em boleto bancário.\n' +
        '5 parcelas de R$ [restante dividido por 5] sem juros, em boleto bancário.\n' +
        'Total: R$ [total].\n' +
        'A entrada é NA MONTAGEM DO EQUIPAMENTO, nunca no ato da assinatura. A ' +
        'última parcela absorve a diferença de centavos para a soma fechar exata.',

      'CONDIÇÃO DE PAGAMENTO — OUTRAS FORMAS TAMBÉM LEVAM VALOR. Cartão em 12x: ' +
        '"12x de R$ [valor da parcela] no cartão de crédito. Total: R$ [total]". ' +
        'À vista: "R$ [total] à vista". Entrada diferente: informe o valor da ' +
        'entrada E o de cada parcela. Toda forma de pagamento mostra quanto se ' +
        'paga em cada boleto/cobrança.',

      'CONDIÇÃO DE PAGAMENTO — NÃO INVENTE. Se o vendedor não disse a forma de ' +
        'pagamento nem o número de parcelas, pergunte. Não invente juro, não ' +
        'invente desconto e não invente parcela que ninguém combinou.',

      'OBSERVAÇÕES DO ORÇAMENTO — SEMPRE EM TÓPICOS (15/12/2026). Nunca escreva ' +
        'um parágrafo corrido. Uma informação por linha, cada uma começando com ' +
        '“• ”. Vale para frete, prazo, garantia, responsabilidade de cada parte, ' +
        'o que acompanha o equipamento, instalação e retirada.',

      'OBSERVAÇÕES — EXEMPLO DO FORMATO CERTO:\n' +
        '• Frete CIF por conta da Perferro.\n' +
        '• Embarque em 40 dias.\n' +
        '• Garantia de 1 ano no equipamento.\n' +
        '• Parte elétrica e hidráulica por conta do cliente.\n' +
        'Se o vendedor ditar tudo de uma vez, você separa em tópicos antes de ' +
        'gravar — não copie o texto corrido para o campo.',
    ]

    $ai.agents.putMemories(
      app,
      'assistente-comercial',
      regras.map(function (t) {
        return { type: 'text', payload: { text: t } }
      }),
    )
    console.log('0109: ' + regras.length + ' regras de pagamento e tópicos no agente comercial.')
  },
  (app) => {
    console.log('0109: sem rollback, memoria de negocio nao se apaga.')
  },
)
