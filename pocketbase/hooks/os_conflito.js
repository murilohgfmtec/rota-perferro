/// <reference path="../pb_data/types.d.ts" />

/**
 * AVISO DE CONFLITO DE AGENDA — consulta, não bloqueio.
 *
 * CONTEXTO (02/12/2026): o dono liberou mais de uma OS no mesmo dia/horário do
 * mesmo técnico, pedindo apenas que a mensagem de conflito apareça.
 *
 * POR QUE UMA ROTA DE CONSULTA
 * Recusar com 400 significa não salvar. Se o pedido é "deixe salvar e mostre a
 * mensagem", a checagem precisa acontecer ANTES da gravação, com a tela
 * perguntando e a pessoa decidindo. Esta rota devolve exatamente o mesmo texto
 * que o bloqueio devolvia.
 *
 * SEGURANÇA: exige login (`$apis.requireAuth()`). Sem o terceiro parâmetro a
 * rota responde 404 em vez de erro de build — armadilha conhecida deste JSVM.
 *
 * ARMADILHAS DO JSVM respeitadas aqui: lógica toda dentro do callback (nada de
 * função de topo), filtro vazio evitado, `getString` para texto simples.
 */
routerAdd(
  'GET',
  '/backend/v1/os/conflito',
  (e) => {
    try {
      const tecnicoId = e.request.url.query().get('technician_id') || ''
      const data = e.request.url.query().get('date') || ''
      const hora = e.request.url.query().get('time') || ''
      const ignorarId = e.request.url.query().get('id') || ''

      // Sem técnico ou sem data/hora não existe agenda para checar.
      if (!tecnicoId || !data || !hora) {
        return e.json(200, { conflito: false, mensagem: '', quantidade: 0 })
      }

      let filtro =
        'technician_id = {:t} && scheduled_date = {:d} && scheduled_time = {:h} && status != {:c}'
      const params = { t: tecnicoId, d: data, h: hora, c: 'canceled' }

      // Ao EDITAR uma OS, ela não pode conflitar consigo mesma.
      if (ignorarId) {
        filtro = filtro + ' && id != {:id}'
        params.id = ignorarId
      }

      let achados = []
      try {
        achados = $app.findRecordsByFilter('service_orders', filtro, '', 5, 0, params)
      } catch (_) {
        achados = []
      }

      if (!achados.length) {
        return e.json(200, { conflito: false, mensagem: '', quantidade: 0 })
      }

      const numeros = []
      for (let i = 0; i < achados.length; i++) {
        numeros.push(achados[i].getString('order_number'))
      }

      const dataBonita = data.split('-').reverse().join('/')
      const mensagem =
        'Atenção: o técnico já tem ' +
        (numeros.length > 1 ? 'as OS ' + numeros.join(', ') : 'a OS ' + numeros[0]) +
        ' em ' +
        dataBonita +
        ' às ' +
        hora +
        '. A OS será salva assim mesmo — confira se é o que você quer.'

      return e.json(200, {
        conflito: true,
        mensagem: mensagem,
        quantidade: achados.length,
        os: numeros,
      })
    } catch (err) {
      // Diagnóstico nunca deve quebrar a tela: devolve "sem conflito".
      return e.json(200, {
        conflito: false,
        mensagem: '',
        quantidade: 0,
        erro: String(err),
      })
    }
  },
  $apis.requireAuth(),
)
