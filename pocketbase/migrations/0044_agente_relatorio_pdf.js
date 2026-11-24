/// <reference path="../pb_data/types.d.ts" />

/**
 * 0044 — O Assistente Comercial entrega o RELATÓRIO EM PDF.
 *
 * PEDIDO DO DONO (19/11/2026): "gostaria que fosse criado um relatório padrão
 * em PDF com a identidade visual e a logo da empresa. Pedi para o assistente
 * criar o PDF mas ele apontou que não tem como criar."
 *
 * O agente estava CERTO: ele devolve texto, não arquivo. Forçar isso seria
 * pedir a ele que mentisse. A solução é a mesma do orçamento e do relatório de
 * OS: ele calcula os números, e o SISTEMA monta e imprime o documento.
 *
 * A página `/comercial/relatorio` (criada em 0.0.245) recebe os dados por
 * parâmetro de URL e mostra a prévia com a logo e as cores da Perferro, com o
 * botão "Gerar PDF". Este conhecimento só ensina o agente a montar esse link.
 *
 * FORMATO DO LINK (o agente precisa acertar isso ao pé da letra):
 *   /comercial/relatorio
 *     ?titulo=Negociações abertas
 *     &periodo=01/11/2026 a 19/11/2026
 *     &resumo=<texto corrido>
 *     &indicadores=<Rótulo | Valor | Observação>  (uma linha por indicador)
 *     &leitura=<texto corrido>
 *     &acoes=<Ação | Responsável | Prazo>          (uma linha por ação)
 * Tudo com encodeURIComponent. Cada barra separa os campos.
 *
 * Usa `putMemories` (não `define`) para acrescentar conhecimento sem tocar no
 * prompt nem nas ferramentas que já funcionam.
 */
migrate(
  (app) => {
    const comoGerarPdf = [
      'COMO ENTREGAR RELATORIO EM PDF (19/11/2026).',
      '',
      'VOCE NAO ESCREVE ARQUIVO PDF. Isso e limitacao real da sua natureza, e voce',
      'deve dizer isso ao usuario em vez de inventar que gerou.',
      'Mas o usuario NAO fica sem PDF: o SISTEMA monta o documento com a logo e as',
      'cores da Perferro. Voce entrouga o LINK e a pessoa clica em "Gerar PDF".',
      '',
      'PASSOS, SEMPRE NESTA ORDEM:',
      '1. Calcule os numeros com as consultas (voce ja sabe fazer: veja o metodo de',
      '   relatorio que voce tem).',
      '2. Mostre o resumo em texto no chat, curto, com os numeros principais.',
      '3. Entregue o link do relatorio montado, numa linha so, pronto para clicar.',
      '4. Diga: "abra o link e clique em Gerar PDF". Nunca diga que enviou o PDF.',
      '',
      'FORMATO DO LINK (copie a estrutura exatamente):',
      '/comercial/relatorio?titulo=RELATORIO%20DE%20NEGOCIACOES%20ABERTAS&periodo=01%2F11%2F2026%20a%2019%2F11%2F2026&resumo=TEXTO&indicadores=R%C3%B3tulo%20%7C%20Valor%20%7C%20Observa%C3%A7%C3%A3o&leitura=TEXTO&acoes=A%C3%A7%C3%A3o%20%7C%20Respons%C3%A1vel%20%7C%20Prazo',
      '',
      'REGRAS DE MONTAGEM:',
      '- Todo valor vai com encodeURIComponent. Espaco vira %20, barra vira %2F,',
      '  e a barra que separa campos vai como %7C.',
      '- `indicadores`: uma linha por indicador, no formato Rotulo | Valor | Observacao.',
      '  A Observacao e opcional. Use quebra de linha real (%0A) entre indicadores.',
      '  Exemplo: "Valor em jogo | R$ 70.200,00 | 9 negociacoes abertas%0A"',
      '           "Mais antiga | 12 dias | ClimaSul Distribuidora"',
      '- `acoes`: uma linha por acao, no formato Acao | Responsavel | Prazo. No maximo 3.',
      '- `periodo`: sempre declarado. Se o usuario nao disse, use "todas as negociacoes abertas"',
      '  ou o intervalo que voce consultou, com data.',
      '- `resumo`: ate 5 frases, cada uma com o numero que a sustenta. Texto corrido, sem markdown.',
      '- `leitura`: o que os numeros mostram, causa provavel. Sem enfeite.',
      '- Nao invente indicador que voce nao calculou. Lista curta e verdadeira vale mais',
      '  que lista longa com estimativa.',
      '',
      'QUANDO O USUARIO PEDIR "RELATORIO" OU "PDF":',
      'Sempre entregue o link, alem do resumo no chat. Nao pergunte se ele quer o PDF:',
      'o link e o entregavel. Perguntar vira ida e volta sem motivo.',
      '',
      'O QUE DIZER SOBRE A LIMITACAO, SE INSISTIREM:',
      '"Eu nao gero o arquivo; eu monto o documento e o sistema imprime em PDF com a sua',
      'logo. O link ja esta pronto." — e o link. Nunca prometa enviar arquivo.',
      '',
      'RELATORIO DE OS segue o mesmo caminho, mas com os indicadores de OS e o titulo',
      'que o usuario pedir.',
    ].join('\n')

    $ai.agents.putMemories(app, 'assistente-comercial', [
      { type: 'text', payload: { text: comoGerarPdf } },
    ])

    $ai.agents.putMemories(app, 'assistente-rota', [
      { type: 'text', payload: { text: comoGerarPdf } },
    ])
  },
  (app) => {
    // Conhecimento de relatório não faz mal se sobrar.
  },
)
