/// <reference path="../pb_data/types.d.ts" />

/**
 * 0032 — Semeia o funil real da Perferro + motivos de perda + origens.
 *
 * O CRM abre pronto para usar, sem "configurar antes". As etapas abaixo são o
 * processo que o dono descreveu em 18/11/2026:
 *
 *   reclamação → visita técnica/laudo → proposta → venda → OS → contrato
 *
 * Dois detalhes que o funil genérico não tem:
 *  - o salto da visita é permitido (corretiva e preventiva são vendidas sem
 *    laudo), por isso "Proposta enviada" não exige passar pela visita;
 *  - "Contrato ativo" não é o fim: é a etapa que gera receita recorrente e
 *    depois uma negociação de renovação.
 *
 * A cor NÃO é livre: são só 6, e cada uma tem significado fixo. Mais que isso
 * vira arco-íris ilegível — a mesma lição do calendário de feriados.
 */
migrate(
  (app) => {
    const etapas = [
      {
        nome: 'Chamado recebido',
        ordem: 1,
        cor: 'sky',
        probabilidade: 10,
        dias_alerta: 3,
        descricao: 'Cliente reclamou de algo ou pediu orçamento. Ainda não há visita.',
      },
      {
        nome: 'Visita / laudo agendado',
        ordem: 2,
        cor: 'sky',
        probabilidade: 25,
        dias_alerta: 5,
        descricao:
          'Técnico agendado para ver o problema. Etapa opcional: corretiva e preventiva podem ser vendidas sem passar aqui.',
      },
      {
        nome: 'Diagnóstico pronto',
        ordem: 3,
        cor: 'amber',
        probabilidade: 40,
        dias_alerta: 5,
        descricao: 'O técnico identificou o defeito. Falta montar e enviar a proposta.',
      },
      {
        nome: 'Proposta enviada',
        ordem: 4,
        cor: 'amber',
        probabilidade: 60,
        dias_alerta: 7,
        descricao: 'Orçamento na mão do cliente. Aguardando resposta.',
      },
      {
        nome: 'Ganha — criar OS',
        ordem: 5,
        cor: 'emerald',
        probabilidade: 100,
        eh_ganho: true,
        dias_alerta: 2,
        descricao: 'Cliente aceitou. Falta agendar a OS e faturar.',
      },
      {
        nome: 'OS executada',
        ordem: 6,
        cor: 'emerald',
        probabilidade: 100,
        dias_alerta: 7,
        descricao: 'Serviço feito e relatório assinado. Avaliar contrato de preventiva.',
      },
      {
        nome: 'Contrato ativo',
        ordem: 7,
        cor: 'emerald',
        probabilidade: 100,
        dias_alerta: 30,
        descricao:
          'Receita recorrente de preventiva. Aqui nasce a próxima visita e, no fim do período, a renovação.',
      },
      {
        nome: 'Perdida',
        ordem: 8,
        cor: 'slate',
        probabilidade: 0,
        eh_perdido: true,
        descricao: 'Negociação encerrada sem venda. O motivo é obrigatório.',
      },
    ]

    const colEtapas = app.findCollectionByNameOrId('crm_etapas')
    for (let i = 0; i < etapas.length; i++) {
      const e = etapas[i]
      let reg = null
      try {
        reg = app.findFirstRecordByFilter('crm_etapas', 'ordem = {:o}', { o: e.ordem })
      } catch (_) {
        reg = null
      }
      if (!reg) reg = new Record(colEtapas)
      reg.set('nome', e.nome)
      reg.set('ordem', e.ordem)
      reg.set('cor', e.cor)
      reg.set('probabilidade', e.probabilidade)
      reg.set('dias_alerta', e.dias_alerta)
      reg.set('eh_ganho', !!e.eh_ganho)
      reg.set('eh_perdido', !!e.eh_perdido)
      reg.set('ativo', true)
      reg.set('descricao', e.descricao)
      app.save(reg)
    }

    // Motivos de perda: os que realmente acontecem numa empresa de serviço.
    const motivos = [
      'Preço alto',
      'Fechou com o concorrente',
      'Cliente adiou a decisão',
      'Não era o problema que ele achava',
      'Peça indisponível',
      'Sem retorno do cliente',
      'Fora da área de atendimento',
    ]
    const colMotivos = app.findCollectionByNameOrId('crm_motivos_perda')
    for (let i = 0; i < motivos.length; i++) {
      let reg = null
      try {
        reg = app.findFirstRecordByFilter('crm_motivos_perda', 'nome = {:n}', { n: motivos[i] })
      } catch (_) {
        reg = null
      }
      if (!reg) reg = new Record(colMotivos)
      reg.set('nome', motivos[i])
      reg.set('ativo', true)
      app.save(reg)
    }

    // Origens: como o cliente chegou.
    const origens = [
      'Indicação',
      'Cliente antigo',
      'Telefone',
      'WhatsApp',
      'Site',
      'Visita ao cliente',
      'Contrato a renovar',
    ]
    const colOrigens = app.findCollectionByNameOrId('crm_origens')
    for (let i = 0; i < origens.length; i++) {
      let reg = null
      try {
        reg = app.findFirstRecordByFilter('crm_origens', 'nome = {:n}', { n: origens[i] })
      } catch (_) {
        reg = null
      }
      if (!reg) reg = new Record(colOrigens)
      reg.set('nome', origens[i])
      reg.set('ativo', true)
      app.save(reg)
    }
  },
  (app) => {
    // Não apaga nada: essas coleções são esvaziadas se a 0031 for revertida.
  },
)
