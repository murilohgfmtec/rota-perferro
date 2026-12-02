/// <reference path="../pb_data/types.d.ts" />

/**
 * 0085 — OS ATRASADA COM SERVIÇO FEITO NÃO PODE FICAR ABERTA.
 *
 * PROBLEMA (dono, 02/12/2026): "o técnico Adriano começou uma OS ontem, pausou
 * e hoje ela apareceu como atrasada. Ele iniciou, tirou as fotos do relatório,
 * mas só apareceu a opção de salvar o rascunho e não de finalizar."
 *
 * DUAS CAUSAS:
 *  1) TELA (corrigida em `ExecuteService.tsx`): o botão Finalizar só aparecia
 *     para `in_progress` ou `paused`. Com o status virando `delayed`, o técnico
 *     perdia o botão — e junto o de retomar. Sobrava "Salvar Rascunho".
 *  2) REGRA DE NEGÓCIO (esta migration): não havia nenhuma trava impedindo uma
 *     OS atrasada de ser finalizada, mas também nenhuma que IMPEDISSE a OS de
 *     continuar aparecendo como atrasada depois de finalizada.
 *
 * O QUE ESTA MIGRATION FAZ: normaliza OS que já foram executadas e ficaram
 * presas como atrasadas. Usa o RELATÓRIO como prova de execução — se existe
 * relatório com `completed_at` preenchido, o serviço foi feito, e manter a OS
 * como "atrasada" é mentir sobre o estado do trabalho.
 *
 * CASO REAL: a OS "GF" (instalação, 01/12, técnico Adriano) está `delayed` com
 * relatório salvo em 02/12 16:31 — trabalho feito, status errado.
 *
 * O QUE NÃO FAZ: não finaliza por conta própria. Finalizar baixa estoque e
 * fecha o documento; quem confirma isso é o técnico. Aqui o status volta para
 * `in_progress`, que devolve os botões de Retomar e Finalizar na tela.
 */
migrate(
  (app) => {
    let presas = []
    try {
      presas = app.findRecordsByFilter('service_orders', "status = 'delayed'", '-id', 500, 0)
    } catch (_) {
      presas = []
    }

    for (let i = 0; i < (presas || []).length; i++) {
      const os = presas[i]
      const osId = os.id

      // Relatório com started_at = o técnico abriu a OS e trabalhou nela.
      let relatorios = []
      try {
        relatorios = app.findRecordsByFilter(
          'service_reports',
          'service_order_id = {:s}',
          '-id',
          5,
          0,
          { s: osId },
        )
      } catch (_) {
        relatorios = []
      }
      if (!relatorios || !relatorios.length) continue

      let temTrabalho = false
      for (let r = 0; r < relatorios.length; r++) {
        const rep = relatorios[r]
        // Qualquer sinal de execução serve: início, conclusão, fotos ou
        // respostas de checklist.
        if (rep.getString('started_at')) temTrabalho = true
        if (rep.getString('completed_at')) temTrabalho = true
        try {
          const fotos = rep.getStringSlice('photos')
          if (fotos && fotos.length) temTrabalho = true
        } catch (_) {}
        try {
          const prep = rep.getStringSlice('preparation_photos')
          if (prep && prep.length) temTrabalho = true
        } catch (_) {}
        if (rep.getString('technical_summary')) temTrabalho = true
      }
      if (!temTrabalho) continue

      /**
       * Volta para `in_progress`, NÃO para `finished`.
       *
       * Finalizar é ato do técnico: baixa estoque e fecha o documento. O que a
       * regra garante é que ele tenha o botão — antes não tinha.
       *
       * E o hook `os_atrasadas` não desfaz: ele só marca `delayed` quando a
       * data já passou E o status é `in_progress`, então a OS pode voltar a
       * aparecer atrasada na listagem seguinte. É de propósito: atraso é
       * informação que o dono quer ver. O que não pode é ele ser um beco sem
       * saída.
       */
      try {
        os.set('status', 'in_progress')
        app.save(os)
      } catch (_) {}
    }
  },
  (app) => {
    // Não há o que reverter: o estado anterior (delayed) é recalculado pelo
    // hook de listagem a qualquer momento, a partir da data.
  },
)
