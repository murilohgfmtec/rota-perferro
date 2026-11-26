/// <reference path="../pb_data/types.d.ts" />

/**
 * Cron diário que grava o status "atrasada".
 *
 * Por que existe, se o hook de listagem já corrige na leitura:
 *  - o hook de listagem só roda quando alguém lista. PDF de relatório, o
 *    assistente e consulta por API direta pegam o campo como está gravado;
 *  - o cron deixa o dado coerente na origem, então qualquer consumidor vê o
 *    mesmo valor.
 *
 * A REGRA É A MESMA de `os_atrasadas.js` — de propósito. Duplicar a regra é
 * ruim, mas aqui é deliberado: o JSVM do PocketBase não permite importar um
 * hook de outro (cada arquivo roda isolado), e a alternativa seria uma rota
 * interna que o cron chama — mais peça para quebrar. Se a regra mudar, mudar
 * nos dois e nos testes.
 *
 * Roda às 03:10 (horário do servidor), depois da virada do dia, para que uma
 * OS que venceu ontem apareça atrasada antes do primeiro uso do sistema.
 */
cronAdd('os_atrasadas_diario', '10 3 * * *', () => {
  const hoje = new Date().toISOString().slice(0, 10)
  let alteradas = 0

  // Só as que podem mudar: iniciada com data anterior a hoje, ou já atrasada
  // com data que passou (para reagendamento, tratado abaixo).
  let candidatas = []
  try {
    candidatas = $app.findRecordsByFilter(
      'service_orders',
      "status = 'in_progress' || status = 'delayed'",
      '-id',
      2000,
      0,
    )
  } catch (_) {
    candidatas = []
  }

  for (let i = 0; i < candidatas.length; i++) {
    const r = candidatas[i]
    const status = r.getString('status')
    const data = r.getString('scheduled_date')
    if (!data) continue

    let novo = null
    // Iniciada cujo dia já passou -> atrasada.
    if (status === 'in_progress' && data < hoje) novo = 'delayed'
    // Atrasada reagendada para o futuro -> volta a aberta.
    if (status === 'delayed' && data > hoje) novo = 'open'

    if (novo) {
      try {
        r.set('status', novo)
        $app.save(r)
        alteradas++
      } catch (_) {}
    }
  }

  if (alteradas) {
    $app.logger().info('OS com status ajustado por data', 'os_atrasadas', String(alteradas))
  }
})
