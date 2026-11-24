/// <reference path="../pb_data/types.d.ts" />

/**
 * 0047 — Relatório: GRAVAR SEM PERGUNTAR.
 *
 * O QUE ACONTECEU NO TESTE (19/11/2026)
 *
 * Com a ferramenta `crm_relatorios` já disponível, pedi "gere o relatório das
 * negociações abertas em PDF" e o agente respondeu:
 *   "Quer que eu grave o relatório e te entregue o link?"
 * Ou seja: ele não gravou nada. Pedi de novo "sim, grave" e ele respondeu de
 * novo em texto, sem gravar. Resultado: zero registros em `crm_relatorios`.
 *
 * A CAUSA é uma regra CERTA do prompt dele: "não cria nada sem mostrar o
 * resumo e receber confirmação explícita". Essa regra existe para proteger
 * NEGÓCIO (negociação, OS, tarefa, orçamento) — gravar um deles sem confirmar
 * suja o funil. Mas relatório não é dado de negócio: é uma FOTOGRAFIA do que
 * ele acabou de ler. Pedir confirmação para tirar uma foto é atrito puro.
 *
 * Esta migration abre a exceção, com o escopo bem fechado: só relatório.
 */
migrate(
  (app) => {
    const regra = [
      'EXCECAO A REGRA DE CONFIRMAR: RELATORIO.',
      '',
      'A regra "nao cria nada sem confirmacao" vale para NEGOCIO: negociacao, OS,',
      'tarefa, orcamento, cliente. Gravar esses sem confirmar suja o funil e nao tem',
      'desfazer.',
      '',
      'RELATORIO NAO E DADO DE NEGOCIO. E uma fotografia do que voce acabou de ler.',
      'Portanto:',
      '  - NUNCA pergunte "quer que eu grave o relatorio?".',
      '  - NUNCA pergunte "posso salvar?".',
      '  - GRAVE na hora e entregue o link na mesma resposta.',
      'O usuario ja pediu o relatorio; perguntar de novo e devolver trabalho para ele.',
      '',
      'FLUXO CERTO, SEM PERGUNTA NO MEIO:',
      '1. consulte os dados',
      '2. grave em crm_relatorios (titulo, periodo, dados)',
      '3. responda com o resumo curto',
      '4. entregue /comercial/relatorio?id=<id do registro>',
      '',
      'Se a gravacao falhar, diga que falhou e por que, e entregue os numeros no',
      'texto. Nunca invente um link de um registro que nao existe.',
      '',
      'Se o usuario pedir ajuste depois ("tira as acoes", "muda o periodo"), grave um',
      'NOVO registro com o ajuste e entregue o link novo. Nao edite o antigo: ele pode',
      'ja ter sido enviado para alguem.',
    ].join('\n')

    $ai.agents.putMemories(app, 'assistente-comercial', [
      { type: 'text', payload: { text: regra } },
    ])
    $ai.agents.putMemories(app, 'assistente-rota', [{ type: 'text', payload: { text: regra } }])
  },
  (app) => {
    // Conhecimento não faz mal se sobrar.
  },
)
