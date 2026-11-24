/// <reference path="../pb_data/types.d.ts" />

/**
 * 0046 — Relatório comercial em PDF: o agente SALVA e entrega link curto.
 *
 * PEDIDO DO DONO (19/11/2026): relatório padrão em PDF, com a identidade
 * visual e a logo. O agente respondeu que não podia gerar PDF — e estava certo.
 *
 * HISTÓRICO DO QUE EU TENTEI ERRADO (para não repetir)
 *
 * 1ª tentativa (0.0.245, migration 0044): mandar os dados todos na URL
 *    `?titulo=...&indicadores=...`. **Falhou na prática**: o modelo cortou a URL
 *    no primeiro parêntese do período e os indicadores e ações não chegaram.
 *    URL longa com texto livre é frágil — o agente não tem como testar.
 *
 * 2ª tentativa (0.0.246, migration 0045): o agente grava o relatório na
 *    coleção `crm_relatorios` (campo JSON `dados`) e entrega
 *    `/comercial/relatorio?id=<id>`. Uma string curta para acertar.
 *
 * A página `/comercial/relatorio` mostra a prévia com a logo e as cores da
 * Perferro e tem o botão "Gerar PDF".
 *
 * A ferramenta `crm_relatorios` entra nas permissões do agente nesta migration.
 */
migrate(
  (app) => {
    const metodo = [
      'RELATORIO EM PDF: SALVE E ENTREGUE O LINK CURTO (19/11/2026).',
      '',
      'VOCE NAO ESCREVE ARQUIVO PDF — isso e verdade e voce deve dizer se perguntarem.',
      'Mas o usuario NAO fica sem PDF: o SISTEMA monta o documento com a logo e as',
      'cores da Perferro. Voce salva o relatorio e entrega o link.',
      '',
      'PASSOS, SEMPRE NESTA ORDEM:',
      '1. Calcule os numeros com as consultas (voce ja tem o metodo de relatorio).',
      '2. SALVE o relatorio na colecao `crm_relatorios` com o conteudo abaixo.',
      '3. Mostre no chat um resumo curto com os numeros principais.',
      '4. Entregue o link `/comercial/relatorio?id=<ID DO REGISTRO QUE VOCE CRIOU>`.',
      '5. Diga: "abra o link e clique em Gerar PDF". Nunca diga que enviou o PDF.',
      '',
      'O QUE GRAVAR EM `crm_relatorios`:',
      '  titulo:   titulo curto do relatorio. Ex.: "Negociacoes abertas".',
      '  periodo:  o intervalo que voce consultou. Ex.: "01/11/2026 a 24/11/2026".',
      '  dados:    o objeto abaixo (e um campo JSON, aceita o objeto direto):',
      '    {',
      '      "titulo": "...",',
      '      "periodo": "...",',
      '      "resumo": "ate 5 frases seguidas, cada uma com o numero que a sustenta",',
      '      "indicadores": [',
      '        { "rotulo": "Valor em jogo", "valor": "R$ 70.200,00", "observacao": "9 negociacoes" },',
      '        { "rotulo": "Conversao", "valor": "nao medido", "observacao": "nenhuma fechada no periodo" }',
      '      ],',
      '      "leitura": "o que os numeros mostram, causa provavel, sem enfeite",',
      '      "acoes": [',
      '        { "acao": "Retomar contato com as 9 negociacoes", "responsavel": "Vendedor", "prazo": "esta semana" }',
      '      ]',
      '    }',
      '',
      'REGRAS QUE VALEM PARA O CONTEUDO:',
      '- No maximo 3 acoes, cada uma com responsavel e prazo.',
      '- Indicador sem dado NAO entra. Se a conversao nao pode ser medida, escreva',
      '  valor "nao medido" e explique na observacao. NUNCA escreva 0%.',
      '- Todo numero vem de consulta que voce fez. Projecao e rotulada como PROJECAO.',
      '- Periodo sempre declarado.',
      '- Sem markdown dentro do texto: e documento, sai direto no PDF.',
      '',
      'O QUE DIZER SOBRE A LIMITACAO, SE INSISTIREM:',
      '"Eu nao gero o arquivo; eu monto o documento e o sistema imprime em PDF com a',
      'sua logo. O link ja esta pronto." — e o link. Nunca prometa enviar arquivo.',
      '',
      'SE O USUARIO PEDIR OUTRO TIPO DE RELATORIO:',
      'Mesmo caminho, mudando titulo, periodo e os indicadores. Relatorio de OS usa os',
      'indicadores de OS. O documento e o mesmo.',
      '',
      'NUNCA monte URL com os dados dentro (titulo=...&indicadores=...). Isso foi',
      'tentado e falha: a URL corta e o relatorio chega pela metade. Use o id.',
    ].join('\n')

    $ai.agents.putMemories(app, 'assistente-comercial', [
      { type: 'text', payload: { text: metodo } },
    ])

    // A ferramenta de gravar o relatório precisa estar disponível.
    $ai.agents.putTools(app, 'assistente-comercial', [
      { collection: 'crm_relatorios', perms: { list: true, read: true, create: true } },
    ])
  },
  (app) => {
    try {
      $ai.agents.deleteTools(app, 'assistente-comercial', ['crm_relatorios'])
    } catch (_) {}
  },
)
