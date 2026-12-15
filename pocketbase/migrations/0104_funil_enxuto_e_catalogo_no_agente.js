/// <reference path="../pb_data/types.d.ts" />

// 0104 - FUNIL ENXUTO (4 etapas) + o agente alcanca o catalogo e os equipamentos.
//
// PEDIDO DO DONO (15/12/2026): "Remova as etapas do funil de vendas:
// Em contato, Qualificado, Negociação, Fechamento, OS agendada, Finalizado."
//
// FICAM 4: Novo contato · Orçamento enviado · Venda Realizada · Perdido
//
// POR QUE DESATIVAR E NAO APAGAR: negociacao aponta para `etapa_id` por
// relacao. Apagar a etapa deixaria a negociacao com referencia morta e ela
// desapareceria do funil sem aviso. Desativada, ela continua legivel por quem
// ja esta nela e some das listas (tela e hooks filtram por `ativo`).
//
// UNICA NEGOCIACAO EM ETAPA QUE SAI (medido antes de escrever esta migration):
//   "Mercado Municipal - 8x Climatizador CP1500", R$ 200.000, em "Qualificado".
// Ela e a venda real do dono. Se eu so desativasse, ela ficaria apontando para
// uma etapa inativa e sumiria do funil. Se eu mandasse para "Novo contato",
// FARIA A VENDA RETROCEDER. Por isso vai para "Orçamento enviado", que e a
// etapa correta — ela ja tem orcamento ORC-2026-3086.
//
// ERROS DO AGENTE QUE ESTA MIGRATION TAMBEM CORRIGE:
//   (a) criou a negociacao em "Qualificado" quando ja existia orcamento —
//       agora o proprio banco poe em "Orçamento enviado" quem ganha proposta
//       (ver `crm_proposta_etapa.js`);
//   (b) escreveu o modelo do equipamento nas OBSERVACOES em vez de usar o item
//       do catalogo. Causa medida: ele NAO TINHA a colecao `catalog_items`
//       como ferramenta — nao tinha como escolher o produto certo. Recebe aqui.

migrate(
  (app) => {
    // ── 1) Localiza as etapas de destino ──
    let destinoOrcamento = null
    let destinoNovo = null
    try {
      const achadas = app.findRecordsByFilter('crm_etapas', 'nome ~ {:n}', 'ordem', 5, 0, {
        n: 'Orçamento enviado',
      })
      if (achadas.length) destinoOrcamento = achadas[0]
    } catch (_) {}
    try {
      const achadas = app.findRecordsByFilter('crm_etapas', 'nome ~ {:n}', 'ordem', 5, 0, {
        n: 'Novo contato',
      })
      if (achadas.length) destinoNovo = achadas[0]
    } catch (_) {}

    const REMOVER = [
      'Em contato',
      'Qualificado',
      'Negociação',
      'Fechamento',
      'OS agendada',
      'Finalizado',
    ]

    // Junta os registros das etapas que vao sair.
    const saindo = []
    for (let i = 0; i < REMOVER.length; i++) {
      try {
        const achadas = app.findRecordsByFilter('crm_etapas', 'nome = {:n}', '', 5, 0, {
          n: REMOVER[i],
        })
        for (let j = 0; j < achadas.length; j++) saindo.push(achadas[j])
      } catch (_) {}
    }

    // ── 2) Move quem estiver numa etapa de saida ──
    //
    // Regra: se a negociacao ja tem proposta, vai para "Orçamento enviado";
    // senao, para "Novo contato".
    let movidas = 0
    for (let i = 0; i < saindo.length; i++) {
      const etapaVelha = saindo[i]
      let ocupantes = []
      try {
        ocupantes = app.findRecordsByFilter('crm_negociacoes', 'etapa_id = {:e}', '', 500, 0, {
          e: etapaVelha.id,
        })
      } catch (_) {
        ocupantes = []
      }
      for (let j = 0; j < ocupantes.length; j++) {
        const neg = ocupantes[j]
        let temProposta = false
        try {
          const props = app.findRecordsByFilter('crm_propostas', 'negociacao_id = {:n}', '', 1, 0, {
            n: neg.id,
          })
          if (props.length) temProposta = true
        } catch (_) {}
        const destino = temProposta ? destinoOrcamento : destinoNovo
        if (!destino) continue
        neg.set('etapa_id', destino.id)
        try {
          app.save(neg)
          movidas++
          console.log(
            '0104: negociacao "' +
              neg.getString('titulo') +
              '" movida para ' +
              destino.getString('nome'),
          )
        } catch (err) {
          console.log('0104: falha ao mover negociacao ' + neg.id + ': ' + String(err))
        }
      }
    }
    console.log('0104: ' + movidas + ' negociacao(oes) movida(s) antes de desativar.')

    // ── 3) Desativar as 6 etapas ──
    let desativadas = 0
    for (let i = 0; i < saindo.length; i++) {
      const etapa = saindo[i]
      // Segurança: nunca desativar etapa que ainda tenha negociacao.
      let ainda = []
      try {
        ainda = app.findRecordsByFilter('crm_negociacoes', 'etapa_id = {:e}', '', 1, 0, {
          e: etapa.id,
        })
      } catch (_) {
        ainda = []
      }
      if (ainda.length) {
        console.log(
          '0104: etapa "' + etapa.getString('nome') + '" ainda tem negociacao, mantida ativa.',
        )
        continue
      }
      etapa.set('ativo', false)
      try {
        app.save(etapa)
        desativadas++
      } catch (err) {
        console.log('0104: falha ao desativar "' + etapa.getString('nome') + '": ' + String(err))
      }
    }
    console.log('0104: ' + desativadas + ' etapa(s) desativada(s).')

    // ── 4) Ferramentas que faltavam para o agente acertar o equipamento ──
    //
    // Sem `catalog_items` ele nao podia escolher o produto certo e escrevia o
    // modelo na mao — foi o que gerou orcamento sem ficha tecnica e sem foto.
    // `crm_negociacao_equipamentos` liga o aparelho a negociacao.
    try {
      $ai.agents.putTools(app, 'assistente-comercial', [
        { collection: 'catalog_items', perms: { list: true, read: true }, actAs: 'user' },
        {
          collection: 'crm_negociacao_equipamentos',
          perms: { list: true, read: true, create: true },
          actAs: 'user',
        },
      ])
      console.log('0104: tools catalog_items e crm_negociacao_equipamentos adicionadas.')
    } catch (err) {
      console.log('0104: falha ao adicionar tools: ' + String(err))
    }
  },
  (app) => {
    // Reativa as 6 etapas. Nao mexe em negociacao: mudar etapa e dado, nao
    // estrutura, e quem rodou a sub ja decidiu o destino.
    const nomes = [
      'Em contato',
      'Qualificado',
      'Negociação',
      'Fechamento',
      'OS agendada',
      'Finalizado',
    ]
    for (let i = 0; i < nomes.length; i++) {
      try {
        const achadas = app.findRecordsByFilter('crm_etapas', 'nome = {:n}', '', 5, 0, {
          n: nomes[i],
        })
        for (let j = 0; j < achadas.length; j++) {
          achadas[j].set('ativo', true)
          app.save(achadas[j])
        }
      } catch (_) {}
    }
  },
)
