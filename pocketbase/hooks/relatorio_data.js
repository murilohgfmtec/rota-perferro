/// <reference path="../pb_data/types.d.ts" />

/**
 * Data do relatório preenchida pelo SERVIDOR.
 *
 * O agente não preenche `criado_em` de forma confiável — foram três tentativas
 * (memória e prompt) e o campo continuou vazio nos testes. Quem sabe a hora é o
 * servidor, e aqui ela é gravada em toda criação de `crm_relatorios`.
 *
 * Sem esta data a tela não responde "qual é o mais recente" e o usuário vê um
 * documento antigo: foi o defeito em que o dono pediu relatório de OS e recebeu
 * o de negociações.
 */

onRecordCreateRequest((e) => {
  try {
    if (!e.record.getString('criado_em')) {
      // Formato do PocketBase: "2026-11-24 14:35:00.000Z"
      const agora = new Date()
      const iso = agora.toISOString().replace('T', ' ').replace('Z', '')
      e.record.set('criado_em', iso + 'Z')
    }
  } catch (_) {
    // Nunca derruba a gravação por causa da data: o relatório é mais
    // importante que o carimbo.
  }
  e.next()
}, 'crm_relatorios')
