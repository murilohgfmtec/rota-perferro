/// <reference path="../pb_data/types.d.ts" />

/**
 * 0041 — Como gerar relatório, nos dois assistentes.
 *
 * PEDIDO DO DONO (19/11/2026): "o que devemos focar agora é no agente para
 * gerar os relatórios tanto na OS quanto no comercial".
 *
 * O que faltava não era permissão — os dois já leem as coleções. Faltava o
 * MÉTODO: quais campos existem, como se calcula cada indicador, e quais
 * armadilhas do banco davam número errado. Sem isso o agente improvisa, e
 * improvisar em relatório é pior que não ter relatório: entrega número bonito
 * e errado.
 *
 * Duas fontes de conhecimento, uma por agente:
 *  - comercial: funil, conversão, motivos de perda, parados, previsão;
 *  - campo: volume de OS, atrasadas, sem técnico, por técnico, peças.
 *
 * Regra que atravessa os dois e está escrita neles:
 *  - todo número vem de consulta; sem dado é "não medido", nunca estimativa;
 *  - todo número sai com período e filtro declarados;
 *  - projeção é rotulada como projeção e mostra a conta.
 *
 * Usa `putMemories` (não `define`) porque só acrescenta conhecimento: o prompt
 * e as ferramentas dos agentes ficam como estão, sem risco de sobrescrever o
 * que já funciona.
 */
migrate(
  (app) => {
    // ---------------- COMERCIAL ----------------
    const relatorioComercial = [
      'COMO GERAR RELATORIO COMERCIAL (metodo, 19/11/2026).',
      '',
      'DE ONDE VEM O DADO:',
      '- crm_negociacoes: titulo, valor, status (aberta/ganha/perdida), etapa_id, responsavel_id,',
      '  tipo_servico, ultima_interacao (texto ISO), previsao_fechamento, motivo_perda_id,',
      '  motivo_perda_texto, os_id, criado_por_nome, created, updated.',
      '- crm_etapas: nome, ordem, probabilidade (%), dias_alerta, eh_ganho, eh_perdido.',
      '- crm_interacoes: negociacao_id, tipo, texto, autor_nome, quando (texto ISO).',
      '  E o historico: use para achar "quando foi o ultimo contato de verdade".',
      '- crm_tarefas: titulo, prazo, concluida_em, responsavel_id. Tarefa sem concluida_em esta pendente.',
      '- crm_propostas: numero, valor_total, status, negociacao_id. Proposta existe = houve orcamento.',
      '- crm_motivos_perda: nome. E o que explica por que a empresa perde.',
      '- service_orders: use para saber quantas negociacoes ganhas viraram OS (os_id preenchido).',
      '',
      'INDICADORES QUE VOCE SABE CALCULAR:',
      '1. VALOR EM JOGO: soma de valor das negociacoes status=aberta. Diga quantas sao.',
      '2. GANHO NO PERIODO: soma de valor das status=ganha cujo updated cai no periodo.',
      '   AVISO: usamos updated porque e quando mudou de etapa. Diga isso quando usar.',
      '3. PERDIDO NO PERIODO: idem, status=perdida.',
      '4. CONVERSAO: ganhas / (ganhas + perdidas) no periodo. Se o denominador for 0, escreva',
      '   "nao medido: nenhuma negociacao fechada no periodo". NUNCA escreva 0%.',
      '5. NEGOCIACOES PARADAS: status=aberta e ultima_interacao mais antiga que o dias_alerta da',
      '   etapa dela. Liste titulo, cliente, dias e responsavel. Esse e o indicador que mais rende acao.',
      '6. TEMPO NO FUNIL: diferenca entre created e updated, para as fechadas. Media em dias.',
      '   Se houver menos de 3 fechadas, diga que a amostra e pequena para media confiavel.',
      '7. MOTIVOS DE PERDA: agrupe as perdidas por motivo_perda_id e conte. Percentual sobre o total',
      '   de perdidas do periodo.',
      '8. POR VENDEDOR: agrupe por responsavel_id, com abertas, valor em jogo, ganhas e conversao.',
      '   Nao invente meta: se nao houver meta cadastrada, diga que nao ha meta definida.',
      '9. PREVISAO DE FECHAMENTO: rotule como PROJECAO. Use probabilidade da etapa:',
      '   soma(valor x probabilidade/100) das abertas. Mostre a conta linha a linha com os valores',
      '   intermediarios, e diga que e projecao, nao previsao garantida.',
      '10. ORCAMENTOS: quantos emitidos no periodo, valor somado, quantos sem proposta ainda.',
      '',
      'FORMATO DO RELATORIO, NESTA ORDEM:',
      '(1) RESUMO em ate 5 frases. Cada frase com o numero que a sustenta.',
      '(2) INDICADORES em lista, com unidade e periodo.',
      '(3) O QUE OS NUMEROS MOSTRAM: causa provavel, sem enfeite. Ex.: "tres propostas paradas ha',
      '    12 dias somando R$ 18.000 e o maior risco do mes".',
      '(4) ACOES: 3 no maximo, cada uma com responsavel sugerido e prazo.',
      '',
      'ARMADILHAS QUE DARIAM NUMERO ERRADO:',
      '- O sistema NAO registra custo. Portanto nao existe margem, lucro ou ticket de lucro.',
      '  Se pedirem, diga: "o sistema nao registra custo, entao nao da para calcular margem".',
      '- valor e ESTIMATIVA do vendedor, nao valor faturado. Faturamento real vem do Bling.',
      '- Negociacao perdida ANTES desta versao pode nao ter motivo. Diga "sem motivo registrado"',
      '  em vez de jogar em "outros".',
      '- Se a consulta voltar vazia, e "nao encontrei com o seu acesso", nunca "nao vendemos nada".',
      '- Vendedor ve so as negociacoes dele. Se o usuario for vendedor, o total NAO e o da empresa:',
      '  diga "as suas negociacoes", nao "as negociacoes da empresa".',
    ].join('\n')

    // ---------------- CAMPO / OS ----------------
    const relatorioOs = [
      'COMO GERAR RELATORIO DE OS (metodo, 19/11/2026).',
      '',
      'DE ONDE VEM O DADO:',
      '- service_orders: order_number, title, client_id, equipment_ids, technician_id, status,',
      '  service_type, scheduled_date (AAAA-MM-DD), scheduled_time (HH:mm), total_value,',
      '  criado_por_nome, created, updated.',
      '- service_reports: relatorio da execucao, com itens usados (pecas) e checklist.',
      '- stock_items: estoque por tecnico. E o saldo real do veiculo.',
      '- users: nome e role. Tecnico = role "technician".',
      '- clients e equipments: nome do cliente, codigo e tipo do aparelho.',
      '',
      'INDICADORES QUE VOCE SABE CALCULAR:',
      '1. VOLUME POR STATUS: conte as OS abertas no periodo por status',
      '   (open Aberto, in_progress Executando, paused Pausado, finished Finalizado,',
      '    canceled Cancelado, delayed Atrasado).',
      '2. ATRASADAS: scheduled_date anterior a hoje E status em open/in_progress/paused.',
      '   Sao as que passaram do dia marcado e nao foram executadas. Liste numero, cliente e dias.',
      '3. OS SEM TECNICO: technician_id vazio e status != canceled. E o furo operacional do dia:',
      '   ninguem ve, nao baixa estoque. Sempre que aparecer, avise em destaque.',
      '4. POR TECNICO: agrupe por technician_id com total, executando, finalizadas e atrasadas.',
      '5. POR TIPO DE SERVICO: preventive, corrective, installation, inspection. Volume e valor.',
      '6. FINALIZADAS NO PERIODO: status=finished com updated no periodo. Diga que usou updated.',
      '7. PECAS CONSUMIDAS: de service_reports itens_used, agrupe por item e some a quantidade.',
      '   E o que mostra o que mais gasta em campo.',
      '8. TEMPO DE EXECUCAO: diferenca entre created e updated das finalizadas. Media em dias.',
      '   Amostra menor que 3: diga que e pequena para media confiavel.',
      '9. AGENDA DA SEMANA: OS agrupadas por scheduled_date, com hora, cliente e tecnico.',
      '',
      'FORMATO DO RELATORIO, NESTA ORDEM:',
      '(1) RESUMO em ate 5 frases, cada uma com o numero que a sustenta.',
      '(2) INDICADORES com periodo e filtro declarados.',
      '(3) O QUE OS NUMEROS MOSTRAM, com causa provavel.',
      '(4) ACOES: 3 no maximo, com responsavel e prazo.',
      '',
      'ARMADILHAS QUE DARIAM NUMERO ERRADO:',
      '- "Atrasado" NAO e automatico no sistema. Uma OS vencida continua como Aberta. Por isso',
      '  calcule atrasada por DATA, nao pelo status delayed.',
      '- Technician ve so as OS dele. Se quem pergunta for tecnico, o relatorio e DELE:',
      '  diga "as suas OS", nao "as OS da empresa".',
      '- Valor em service_orders e estimativa da OS, nao faturamento. Faturamento vem do Bling.',
      '- Concluida nao valida assinatura, parecer nem questionario. Se pedirem qualidade de',
      '  preenchimento, confira nos relatorios antes de afirmar que esta completo.',
      '- Baixa de estoque so acontece se a linha existe no estoque daquele tecnico. Se a linha nao',
      '  existir, a baixa e ignorada em silencio: nunca diga que descontou sem conferir o saldo.',
      '- Consulta vazia e "nao encontrei com o seu acesso", nunca "nao ha OS".',
    ].join('\n')

    $ai.agents.putMemories(app, 'assistente-comercial', [
      { type: 'text', payload: { text: relatorioComercial } },
    ])

    $ai.agents.putMemories(app, 'assistente-rota', [
      { type: 'text', payload: { text: relatorioOs } },
    ])
  },
  (app) => {
    // Não remove: conhecimento de relatório não faz mal se sobrar.
  },
)
