/// <reference path="../pb_data/types.d.ts" />

/**
 * SANEAMENTO DA NEGOCIACAO CRIADA FORA DA ROTA (15/12/2026).
 *
 * O agente do assistente NAO usa a rota `/crm/negociacoes` — as ferramentas
 * dele sao as COLECOES. E quem preenche etapa inicial, responsavel e nome de
 * quem criou e a rota. Gravar direto na colecao pula tudo isso, e a negociacao
 * nasce:
 *   - SEM ETAPA  -> nao aparece no Kanban: a venda existe e ninguem a ve;
 *   - SEM RESPONSAVEL -> o vendedor perde o registro de vista (a listRule
 *     filtra por responsavel_id);
 *   - SEM criado_por_nome -> nao se sabe quem abriu.
 *
 * Medido no teste de 15/12/2026, criando pela colecao como o agente faz.
 *
 * POR QUE `onRecordCreateRequest` E NAO `onRecordAfterCreateSuccess`:
 *   Tentei o after-success primeiro e ele FALHOU no teste: `e.auth` e NULL
 *   ali (a tabela do guia diz "Auth: No" para after-success). Resultado medido:
 *   etapa preencheu, responsavel e criado_por_nome nao. O request hook e o
 *   unico que enxerga `e.auth` e o body.
 *
 * POR QUE NO BANCO E NAO NO PROMPT: instrucao em prompt e sugestao; regra no
 * banco vale para o assistente, para a tela, para importacao e para qualquer
 * escrita futura.
 *
 * SO PREENCHE O QUE ESTA VAZIO. Escolha feita por alguem e preservada.
 *
 * ARMADILHAS DO JSVM RESPEITADAS: logica inline (funcao de topo nao e visivel
 * no callback); `-created`/`-updated` nao sao sort valido -> `-id`;
 * `findFirstRecordByFilter` com ordenacao se comporta mal -> `findRecordsByFilter`;
 * nada de laco de espera; `e.next()` SEMPRE, inclusive no erro — sem ele a
 * criacao nao acontece.
 */

onRecordCreateRequest((e) => {
  try {
    const neg = e.record

    // ── 1) ETAPA: a primeira do funil, se ficou vazia ──
    //
    // Negociação sem etapa NÃO aparece no Kanban: a venda existe e ninguém a vê.
    // É o defeito mais caro dos três.
    if (!neg.getString('etapa_id')) {
      let primeira = null
      try {
        const achadas = $app.findRecordsByFilter(
          'crm_etapas',
          'ativo = true && eh_perdido = false',
          'ordem',
          1,
          0,
        )
        if (achadas.length) primeira = achadas[0]
      } catch (_) {
        primeira = null
      }
      if (primeira) {
        neg.set('etapa_id', primeira.id)
      } else {
        $app.logger().warn('saneia negociacao: funil sem etapas ativas')
      }
    }

    // ── 2) RESPONSÁVEL: quem criou, se ficou vazio ──
    //
    // Vendedor vê as negociações DELE (listRule filtra por responsavel_id).
    // Sem responsável, o próprio criador perde o registro de vista.
    if (!neg.getString('responsavel_id') && e.auth && e.auth.id) {
      neg.set('responsavel_id', e.auth.id)
    }

    // ── 3) CRIADO POR: o nome de quem criou ──
    if (!neg.getString('criado_por_nome') && e.auth) {
      const nome = e.auth.getString('name') || e.auth.email() || ''
      if (nome) neg.set('criado_por_nome', nome)
    }

    // ── 4) STATUS: aberta é o estado natural de quem nasce ──
    if (!neg.getString('status')) {
      neg.set('status', 'aberta')
    }

    // ── 5) ÚLTIMA INTERAÇÃO: a rota preenche; aqui é a rede de segurança ──
    if (!neg.getString('ultima_interacao')) {
      neg.set('ultima_interacao', new Date().toISOString())
    }
  } catch (err) {
    // NUNCA derrubar a criação por causa do saneamento.
    $app.logger().warn('saneia negociacao falhou', 'erro', String(err))
  }
  // Obrigatório: sem e.next() o registro NÃO é gravado.
  e.next()
}, 'crm_negociacoes')
