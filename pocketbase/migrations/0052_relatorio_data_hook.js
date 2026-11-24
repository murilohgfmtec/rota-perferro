/// <reference path="../pb_data/types.d.ts" />

/**
 * 0052 — O SERVIDOR preenche a data do relatório, não o agente.
 *
 * POR QUE ASSIM
 *
 * Pedi três vezes ao agente para preencher `criado_em`, por memória (0051) e
 * por prompt (0049/0051). Nos testes ele gravou o relatório e deixou o campo
 * vazio — ele não tem noção de "agora" confiável e não vai lembrar disso.
 *
 * Quem sabe a hora é o servidor. Um hook `onRecordCreateRequest` preenche
 * `criado_em` em toda gravação de `crm_relatorios`, venha de quem vier (agente,
 * tela ou script). A regra deixa de depender do comportamento do modelo.
 *
 * Efeito: o campo nunca fica vazio, e a tela consegue responder "qual é o mais
 * recente" — que era o defeito que fazia o dono pedir relatório de OS e ver o
 * de negociações.
 */
migrate(
  (app) => {
    // Sem mudança de estrutura: o campo já existe desde a 0050.
    // O preenchimento é feito em pocketbase/hooks/relatorio_data.js.
    void app
  },
  (app) => {
    void app
  },
)
