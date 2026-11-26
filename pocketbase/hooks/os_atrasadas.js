/// <reference path="../pb_data/types.d.ts" />

/**
 * "ATRASADA" É CALCULADA, NÃO DIGITADA.
 *
 * REGRA DO DONO (26/11/2026)
 *
 * "Quando uma OS for agendada para algum dia anterior ao dia atual:
 *  - se ela NÃO foi aberta, pode continuar nesse estado [Aberto];
 *  - se ela foi aberta e pausada, pode continuar nesse estado [Pausado];
 *  - agora, se ela sair de pausada para executando, OU foi iniciada e não
 *    finalizada nem pausada, essa OS deveria entrar como ATRASADA, contando
 *    logo depois do primeiro dia passado."
 *
 * Lendo como regra de negócio, o que pesa é uma coisa só: **o técnico mexeu na
 * OS e o dia passou sem ele terminar**. Quem não tocou (Aberto) ou quem parou
 * de propósito (Pausado) continua como está — é situação legítima de agenda.
 * Quem começou e largou é atraso.
 *
 * Antes disso o status `delayed` existia na coleção e na legenda, mas NADA
 * nunca o atribuía: só aparecia se alguém escolhesse na mão no filtro.
 *
 * ARMADILHA DO JSVM (custou um build vermelho): função declarada no TOPO do
 * arquivo NÃO é visível dentro do callback — o PocketBase executa callbacks em
 * outro pool de VM. Toda a lógica precisa ficar inline. Por isso a mesma
 * sequência de regras aparece repetida nos dois callbacks abaixo, e de novo no
 * cron (`os_atrasadas_cron.js`): não é descuido, é exigência do ambiente.
 */

// ---------------------------------------------------------------------------
// 1) LISTAGEM: o status devolvido já vem corrigido.
//
// Por que aqui e não só num cron: se dependesse apenas do cron, uma OS que
// venceu ontem só apareceria atrasada no dia seguinte ao vencimento, e quem
// abrisse a lista de manhã veria "Executando" numa OS de anteontem.
// ---------------------------------------------------------------------------
onRecordListRequest((e) => {
  const hoje = new Date().toISOString().slice(0, 10)

  try {
    for (let i = 0; i < e.records.length; i++) {
      const r = e.records[i]
      const status = r.getString('status')

      // Finalizada e cancelada são definitivas; pausada é pausa consciente.
      if (status === 'finished' || status === 'canceled' || status === 'paused') continue

      const data = r.getString('scheduled_date')
      if (!data) continue

      let novo = null
      // Comparação de texto ISO ordena igual a data. Hoje não é atraso:
      // atraso começa no dia SEGUINTE, como o dono pediu.
      if (data < hoje) {
        // Dia já passou: aberta continua aberta; iniciada vira ATRASADA.
        if (status === 'in_progress') novo = 'delayed'
      } else if (data > hoje) {
        // Reagendada para o futuro: quem estava atrasada volta a aberta,
        // senão o rótulo mentiria.
        if (status === 'delayed') novo = 'open'
      }

      if (novo) {
        r.set('status', novo)
        // Grava também, para o PDF, o relatório e a busca por status verem o
        // mesmo valor. Falha aqui não derruba a listagem.
        try {
          $app.save(r)
        } catch (_) {}
      }
    }
  } catch (_) {}

  e.next()
}, 'service_orders')

// ---------------------------------------------------------------------------
// 2) LEITURA de uma OS: mesma regra, para quem abre o detalhe direto.
// ---------------------------------------------------------------------------
onRecordViewRequest((e) => {
  const hoje = new Date().toISOString().slice(0, 10)

  try {
    const r = e.record
    const status = r.getString('status')

    if (status !== 'finished' && status !== 'canceled' && status !== 'paused') {
      const data = r.getString('scheduled_date')
      if (data) {
        let novo = null
        if (data < hoje && status === 'in_progress') novo = 'delayed'
        if (data > hoje && status === 'delayed') novo = 'open'
        if (novo) {
          r.set('status', novo)
          try {
            $app.save(r)
          } catch (_) {}
        }
      }
    }
  } catch (_) {}

  e.next()
}, 'service_orders')
