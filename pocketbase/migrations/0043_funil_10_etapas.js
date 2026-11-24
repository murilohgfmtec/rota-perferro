/// <reference path="../pb_data/types.d.ts" />

/**
 * 0043 — Funil com as 10 etapas definidas pelo dono (19/11/2026).
 *
 * Antes eram 8:
 *   Chamado recebido · Visita / laudo agendado · Diagnóstico pronto ·
 *   Proposta enviada · Ganha — criar OS · OS executada · Contrato ativo · Perdida
 *
 * Agora são 10, com dois nomes novos e a etapa de FECHAMENTO separada da VENDA:
 *   Novo contato · Em contato · Qualificado · Orçamento enviado · Negociação ·
 *   Fechamento · Venda Realizada · OS agendada · Finalizado · Perdido
 *
 * O QUE A MIGRAÇÃO FAZ, EM ORDEM
 *
 * 1. RENOMEIA as etapas existentes (mesmo registro, novo nome). Renomear em vez
 *    de apagar e criar de novo é o que preserva a negociação que já está na
 *    etapa — se eu criasse registros novos, toda negociação existente perderia
 *    a etapa e o histórico de movimentação apontaria para um id que não existe.
 * 2. ACRESCENTA "Negociação" e "Fechamento" e reordena.
 * 3. Move "Perdido" para o fim (ordem 10).
 *
 * CORREÇÃO DE UM DEFEITO ANTIGO: antes só a etapa "Ganha" tinha
 * `eh_ganho = true`. Agora "Venda Realizada" é a etapa que marca a negociação
 * como GANHA — é ela que fecha o negócio. "Finalizado" vem depois, quando a OS
 * é concluída, e não muda o status para ganha de novo (já está).
 *
 * A coluna do funil usa `eh_perdido` para exigir motivo; só "Perdido" tem.
 *
 * REVERSÍVEL: a down devolve os 8 nomes e apaga as duas etapas novas — desde
 * que estejam vazias. Se houver negociação nelas, a down não apaga nada e
 * apenas as desativa, para não perder dado.
 */
migrate(
  (app) => {
    // ordem, nome novo, nome antigo (se existia), eh_ganho, eh_perdido, prob, alerta, cor
    const plano = [
      {
        ordem: 1,
        novo: 'Novo contato',
        antigo: 'Chamado recebido',
        ganho: false,
        perdido: false,
        prob: 10,
        alerta: 3,
        cor: 'sky',
      },
      {
        ordem: 2,
        novo: 'Em contato',
        antigo: 'Visita / laudo agendado',
        ganho: false,
        perdido: false,
        prob: 20,
        alerta: 5,
        cor: 'sky',
      },
      {
        ordem: 3,
        novo: 'Qualificado',
        antigo: 'Diagnóstico pronto',
        ganho: false,
        perdido: false,
        prob: 35,
        alerta: 5,
        cor: 'amber',
      },
      {
        ordem: 4,
        novo: 'Orçamento enviado',
        antigo: 'Proposta enviada',
        ganho: false,
        perdido: false,
        prob: 55,
        alerta: 7,
        cor: 'amber',
      },
      {
        ordem: 5,
        novo: 'Negociação',
        antigo: null,
        ganho: false,
        perdido: false,
        prob: 70,
        alerta: 7,
        cor: 'amber',
      },
      {
        ordem: 6,
        novo: 'Fechamento',
        antigo: null,
        ganho: false,
        perdido: false,
        prob: 85,
        alerta: 5,
        cor: 'emerald',
      },
      {
        ordem: 7,
        novo: 'Venda Realizada',
        antigo: 'Ganha — criar OS',
        ganho: true,
        perdido: false,
        prob: 100,
        alerta: 2,
        cor: 'emerald',
      },
      {
        ordem: 8,
        novo: 'OS agendada',
        antigo: 'OS executada',
        ganho: false,
        perdido: false,
        prob: 100,
        alerta: 7,
        cor: 'emerald',
      },
      {
        ordem: 9,
        novo: 'Finalizado',
        antigo: 'Contrato ativo',
        ganho: false,
        perdido: false,
        prob: 100,
        alerta: 30,
        cor: 'emerald',
      },
      {
        ordem: 10,
        novo: 'Perdido',
        antigo: 'Perdida',
        ganho: false,
        perdido: true,
        prob: 0,
        alerta: 0,
        cor: 'slate',
      },
    ]

    const col = app.findCollectionByNameOrId('crm_etapas')

    // ---------- 1. localiza cada registro pelo nome ANTIGO ----------
    // Guarda o registro por ordem nova. As duas etapas novas ainda não existem.
    const porOrdem = {}
    for (let i = 0; i < plano.length; i++) {
      const p = plano[i]
      if (!p.antigo) continue
      let reg = null
      try {
        reg = app.findFirstRecordByFilter('crm_etapas', 'nome = {:n}', { n: p.antigo })
      } catch (_) {
        reg = null
      }
      // Se a migração já rodou uma vez, o nome antigo não existe mais: procura
      // pelo nome novo para não duplicar etapa.
      if (!reg) {
        try {
          reg = app.findFirstRecordByFilter('crm_etapas', 'nome = {:n}', { n: p.novo })
        } catch (_) {
          reg = null
        }
      }
      if (reg) porOrdem[p.ordem] = reg
    }

    // ---------- 2. grava nomes e ordem ----------
    // Duas passadas: primeiro tira todo mundo do lugar com ordem negativa,
    // senão dois registros disputam a mesma ordem no índice único.
    const paraSalvar = []
    for (let i = 0; i < plano.length; i++) {
      const p = plano[i]
      const reg = porOrdem[p.ordem]
      if (!reg) continue
      reg.set('ordem', -p.ordem)
      paraSalvar.push({ reg: reg, p: p })
      try {
        app.save(reg)
      } catch (_) {}
    }
    for (let i = 0; i < paraSalvar.length; i++) {
      const par = paraSalvar[i]
      const p = par.p
      par.reg.set('nome', p.novo)
      par.reg.set('ordem', p.ordem)
      par.reg.set('cor', p.cor)
      par.reg.set('probabilidade', p.prob)
      par.reg.set('dias_alerta', p.alerta)
      par.reg.set('eh_ganho', p.ganho)
      par.reg.set('eh_perdido', p.perdido)
      par.reg.set('ativo', true)
      app.save(par.reg)
    }

    // ---------- 3. cria as duas etapas novas ----------
    for (let i = 0; i < plano.length; i++) {
      const p = plano[i]
      if (p.antigo) continue
      let existe = null
      try {
        existe = app.findFirstRecordByFilter('crm_etapas', 'nome = {:n}', { n: p.novo })
      } catch (_) {
        existe = null
      }
      if (existe) continue
      const reg = new Record(col)
      reg.set('nome', p.novo)
      reg.set('ordem', p.ordem)
      reg.set('cor', p.cor)
      reg.set('probabilidade', p.prob)
      reg.set('dias_alerta', p.alerta)
      reg.set('eh_ganho', p.ganho)
      reg.set('eh_perdido', p.perdido)
      reg.set('ativo', true)
      reg.set('descricao', '')
      app.save(reg)
    }
  },
  (app) => {
    // ---------- volta para os 8 nomes ----------
    const volta = [
      { ordem: 1, nome: 'Chamado recebido' },
      { ordem: 2, nome: 'Visita / laudo agendado' },
      { ordem: 3, nome: 'Diagnóstico pronto' },
      { ordem: 4, nome: 'Proposta enviada' },
      { ordem: 5, nome: 'Ganha — criar OS' },
      { ordem: 6, nome: 'OS executada' },
      { ordem: 7, nome: 'Contrato ativo' },
      { ordem: 8, nome: 'Perdida' },
    ]
    const novos = [
      'Novo contato',
      'Em contato',
      'Qualificado',
      'Orçamento enviado',
      'Negociação',
      'Fechamento',
      'Venda Realizada',
      'OS agendada',
      'Finalizado',
      'Perdido',
    ]

    // As duas etapas que não existiam antes: apaga só se estiverem vazias.
    const sobraram = ['Negociação', 'Fechamento']
    for (let i = 0; i < sobraram.length; i++) {
      let reg = null
      try {
        reg = app.findFirstRecordByFilter('crm_etapas', 'nome = {:n}', { n: sobraram[i] })
      } catch (_) {
        reg = null
      }
      if (!reg) continue
      let emUso = []
      try {
        emUso = app.findRecordsByFilter('crm_negociacoes', 'etapa_id = {:e}', '', 1, 0, {
          e: reg.id,
        })
      } catch (_) {
        emUso = []
      }
      if (emUso.length) {
        reg.set('ativo', false)
        app.save(reg)
      } else {
        app.delete(reg)
      }
    }

    // Devolve os nomes, tirando a ordem de cena antes para não colidir.
    const pares = []
    for (let i = 0; i < novos.length; i++) {
      let reg = null
      try {
        reg = app.findFirstRecordByFilter('crm_etapas', 'nome = {:n}', { n: novos[i] })
      } catch (_) {
        reg = null
      }
      if (reg) {
        reg.set('ordem', -(i + 1))
        try {
          app.save(reg)
        } catch (_) {}
        pares.push(reg)
      }
    }
    for (let i = 0; i < volta.length && i < pares.length; i++) {
      pares[i].set('nome', volta[i].nome)
      pares[i].set('ordem', volta[i].ordem)
      app.save(pares[i])
    }
  },
)
