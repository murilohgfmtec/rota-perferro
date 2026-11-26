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
 * Lendo como regra de negócio, o que pesa é uma coisa só: **o técnico mexeu
 * na OS e o dia passou sem ele terminar**. Quem não tocou (Aberto) ou quem
 * parou de propósito (Pausado) continua como está — é situação legítima de
 * agenda. Quem começou e largou é atraso.
 *
 * Antes disso o status "delayed" existia na coleção e na legenda, mas NADA
 * nunca o atribuía: só aparecia se alguém escolhesse na mão no filtro. Era uma
 * cor decorativa na legenda.
 *
 * O QUE CONTA COMO "TOCAR": a OS saiu de `open`. Ou seja, `in_progress` (foi
 * iniciada) ou `delayed` (já estava atrasada). `paused` sai da conta de
 * propósito, e `finished`/`canceled` nunca entram.
 *
 * QUANDO É CALCULADO: na leitura. Uma OS que vence hoje e não foi tocada hoje
 * vira atrasada amanhã sem ninguém abrir o sistema — porque a conta é feita
 * toda vez que a lista é carregada. Um cron diário também existe (mesma regra
 * em `atrasadas_cron.js`) para que o PDF, o relatório e o assistente vejam o
 * campo já gravado.
 */

/**
 * Devolve o status que o registro DEVE ter hoje, ou null se não muda nada.
 *
 * `hojeISO` é injetado para o mesmo código servir à rota e ao cron.
 */
function statusCorreto(registro, hojeISO) {
  const status = registro.getString('status')
  // Finalizada e cancelada são definitivas: nada a recalcular.
  if (status === 'finished' || status === 'canceled') return null
  // Pausada fica pausada: o dono quer assim, é pausa consciente.
  if (status === 'paused') return null

  const data = registro.getString('scheduled_date')
  if (!data) return null

  // Comparação de texto ISO funciona: 'YYYY-MM-DD' ordena igual a data.
  // Hoje não é atraso — atraso começa no dia SEGUINTE, como o dono pediu.
  if (data >= hojeISO) {
    // Voltou para o futuro (reagendada): quem estava atrasada por data volta a
    // ser Aberta, senão o rótulo mentiria.
    if (status === 'delayed' && data > hojeISO) return 'open'
    return null
  }

  // Daqui para baixo: o dia já passou.
  // Aberta continua aberta — o dono disse que pode ficar assim.
  if (status === 'open') return null
  // Iniciada e não terminada: ATRASADA.
  if (status === 'in_progress') return 'delayed'
  // Já atrasada continua atrasada.
  if (status === 'delayed') return null

  return null
}

// ---------------------------------------------------------------------------
// 1) PRESENTE: no momento de listar/ler, o status devolvido já vem corrigido.
//
// Por que no listRule e não num cron: se dependesse só do cron, uma OS que
// venceu ontem só apareceria atrasada depois da meia-noite seguinte, e quem
// abrisse a lista de manhã veria "Executando" numa OS de anteontem.
// ---------------------------------------------------------------------------
onRecordListRequest((e) => {
  const hoje = new Date().toISOString().slice(0, 10)
  try {
    for (let i = 0; i < e.records.length; i++) {
      const r = e.records[i]
      const novo = statusCorreto(r, hoje)
      if (novo) {
        r.set('status', novo)
        // Grava também: mantém o campo coerente para o PDF, o relatório e a
        // busca por status. Falha aqui não derruba a listagem.
        try {
          $app.save(r)
        } catch (_) {}
      }
    }
  } catch (_) {}
  e.next()
}, 'service_orders')

onRecordViewRequest((e) => {
  const hoje = new Date().toISOString().slice(0, 10)
  try {
    const novo = statusCorreto(e.record, hoje)
    if (novo) {
      e.record.set('status', novo)
      try {
        $app.save(e.record)
      } catch (_) {}
    }
  } catch (_) {}
  e.next()
}, 'service_orders')
