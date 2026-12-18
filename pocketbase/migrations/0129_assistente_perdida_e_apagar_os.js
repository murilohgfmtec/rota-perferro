/// <reference path="../pb_data/types.d.ts" />

/**
 * ASSISTENTE COMERCIAL — VENDA PERDIDA E EXCLUSÃO DE OS (dono, 18/12/2026)
 *
 * PEDIDO DO DONO:
 *   "Pedi para o assistente com a conta Valdecir apagar uma negociação e colocar
 *    o pedido no Bling em cancelado porque a venda foi perdida. Mas ele devolveu
 *    que não tem autorização."
 *   "Deixe sem poder apagar também a negociação: coloque em perdida e pergunte
 *    para o usuário o motivo. Agora na OS pode apagar."
 *
 * O QUE ESTAVA ERRADO (medido):
 *  1) a ferramenta de `service_orders` do agente não tinha `delete`: ele não
 *     podia apagar OS. Agora pode — o dono pediu;
 *  2) `crm_negociacoes` continua SEM delete, de propósito: negociação não se
 *     apaga, ela vira perdida com motivo (histórico de por que a venda caiu);
 *  3) não existia rota de cancelar pedido POR NÚMERO. A rota antiga
 *     (/bling/pedido/{id}/situacao/{situacao}) exige o ID INTERNO do Bling, que o
 *     assistente nunca tem: ele conhece o número, que é o que aparece na tela e
 *     no campo `pedido_bling`. Foi isso que travava o cancelamento. A rota nova é
 *     `POST /backend/v1/bling/cancelar-pedido` (0.0.604).
 *
 * COMO O PROMPT É ATUALIZADO SEM REESCREVER TUDO
 *
 * `$ai.agents.define` SOBRESCREVE o systemPrompt inteiro. Reenviar os ~10 KB do
 * prompt atual escrito à mão seria a forma mais fácil de perder uma instrução
 * que já custou caro para afinar. Então leio o prompt VIGENTE do próprio banco,
 * confiro se a regra já está lá e só então acrescento o bloco novo.
 *
 * Se não conseguir ler o agente, a migration NÃO falha: ela só não mexe no
 * prompt (as ferramentas continuam sendo ajustadas). Migration que quebra deixa
 * o backend num estado pior que o problema que ela veio resolver.
 */
migrate(
  (app) => {
    // ---------- 1) OS pode ser apagada ----------
    // putTools sobrescreve as perms DESTA coleção e não toca nas outras.
    $ai.agents.putTools(app, 'assistente-comercial', [
      {
        collection: 'service_orders',
        perms: { list: true, read: true, create: true, update: true, delete: true },
      },
    ])

    // ---------- 2) prompt: acrescenta as duas regras ----------
    const REGRAS = [
      '',
      '====================================================================',
      'VENDA PERDIDA — REGRA DO DONO (18/12/2026)',
      '====================================================================',
      'Quando o usuário disser que a venda foi PERDIDA (desistiu, fechou com o',
      'concorrente, não quer mais), faça EXATAMENTE isto, nesta ordem:',
      '',
      '1) NUNCA APAGUE A NEGOCIAÇÃO. Apagar destruiria o histórico de por que a venda',
      '   não saiu — e é justamente esse histórico que o dono consulta depois. A',
      '   negociação NÃO tem permissão de exclusão de propósito.',
      '2) PERGUNTE O MOTIVO antes de mudar qualquer coisa, em uma linha, oferecendo a',
      '   lista de motivos do sistema (coleção crm_motivos_perda):',
      '   Preço alto · Fechou com o concorrente · Cliente adiou a decisão ·',
      '   Não era o problema que ele achava · Peça indisponível ·',
      '   Sem retorno do cliente · Fora da área de atendimento',
      '   O usuário pode responder com um desses nomes OU com um motivo livre.',
      '3) SÓ DEPOIS da resposta, atualize a negociação:',
      '   - status = "perdida";',
      '   - motivo_perda_id = id do motivo escolhido (quando veio da lista);',
      '   - motivo_perda_texto = o que o usuário escreveu, quando for motivo livre;',
      '   - etapa_id = a etapa "Perdido" (coleção crm_etapas, nome "Perdido").',
      '4) CANCELE O PEDIDO NO BLING, se a negociação tiver pedido_bling preenchido.',
      '   O Bling NÃO apaga pedido: o que muda é a situação, para "Cancelado".',
      '   ROTA: POST /backend/v1/bling/cancelar-pedido',
      '     corpo: { "numero": "<conteúdo de pedido_bling>",',
      '              "conta": "perferro" | "gf", "confirmar": false }',
      '   - a conta sai do CNPJ da empresa da negociação (empresa_id → coleção',
      '     empresa → cnpj): 22.159.872/0001-30 = perferro;',
      '     48.059.076/0001-19 e 48.059.076/0002-08 = gf;',
      '   - SEM "confirmar" a rota devolve a prévia e NADA é alterado;',
      '   - chame com "confirmar": true só depois do "ok" do usuário.',
      '   Se a negociação NÃO tem pedido_bling, diga que não há pedido a cancelar.',
      '5) Responda em uma linha o que ficou: negociação perdida, motivo e pedido',
      '   cancelado (ou por que não havia pedido).',
      '',
      'VOCÊ NUNCA APAGA UMA NEGOCIAÇÃO. Nem se o usuário pedir "apaga": explique em',
      'uma frase que ela fica como perdida com o motivo, que é o registro usado para',
      'entender a perda, e siga do passo 2.',
      '',
      '====================================================================',
      'APAGAR ORDEM DE SERVIÇO — PERMITIDO (dono, 18/12/2026)',
      '====================================================================',
      'A OS PODE ser apagada, e é o que o usuário pede quando a agenda foi',
      'preenchida errada. Você TEM permissão de exclusão em service_orders. Regras:',
      '',
      '1) Mostre antes o que será apagado — número, cliente, data, técnico e valor —',
      '   e pergunte "confirmo a exclusão da OS-...?". Apagar OS é irreversível.',
      '2) OS com relatório de serviço preenchido ou que já saiu de "open"',
      '   (in_progress, finished) NÃO deve ser apagada: ela carrega o serviço que foi',
      '   feito. Avise e ofereça mudar o status para "canceled".',
      '3) Se a OS nasceu de uma venda (negociação com os_id / os_instalacao_id',
      '   apontando para ela), apagar deixa a negociação apontando para um id que não',
      '   existe. Avise; se o usuário confirmar, limpe o vínculo na negociação',
      '   (os_id / os_instalacao_id = "") depois de apagar a OS.',
      '4) Dito "ok", apague e confirme em uma linha: "OS-2026-1234 apagada."',
      '',
    ].join('\n')

    let promptAtual = ''
    try {
      let agente = null
      // O nome da coleção interna dos agentes já mudou entre versões do Skip:
      // tento as duas e paro na que responder.
      const candidatos = ['_ai_agents', '_agent_agents']
      for (let i = 0; i < candidatos.length && !agente; i++) {
        try {
          agente = $app.findFirstRecordByFilter(candidatos[i], 'slug = {:s}', {
            s: 'assistente-comercial',
          })
        } catch (_) {}
      }
      if (agente) promptAtual = String(agente.getString('system_prompt') || '')
    } catch (_) {
      promptAtual = ''
    }

    if (promptAtual) {
      // Já tem a regra? Não duplica (protege contra reaplicação).
      if (promptAtual.indexOf('VENDA PERDIDA — REGRA DO DONO') >= 0) {
        $app.logger().info('assistente comercial: regra de venda perdida já presente')
      } else {
        $ai.agents.define(app, {
          slug: 'assistente-comercial',
          systemPrompt: promptAtual + REGRAS,
          // tools/memory omitidos: preservam o que já existe.
        })
        $app.logger().info('assistente comercial: regra de venda perdida acrescentada')
      }
    } else {
      $app
        .logger()
        .warn('assistente comercial: nao consegui ler o prompt atual; prompt NAO alterado')
    }
  },
  (app) => {
    // Volta ao estado anterior: OS sem delete. O prompt não é revertido porque
    // só acrescentamos texto e não é possível saber o tamanho original aqui.
    $ai.agents.putTools(app, 'assistente-comercial', [
      {
        collection: 'service_orders',
        perms: { list: true, read: true, create: true, update: true },
      },
    ])
  },
)
