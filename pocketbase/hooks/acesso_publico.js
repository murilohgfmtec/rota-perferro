/// <reference path="../pb_data/types.d.ts" />

/**
 * Bloqueia o login de usuário desativado e mantém a página pública de
 * histórico de equipamento funcionando sem login.
 *
 * 1) `active`: o campo existe e a tela de Configurações gerencia, mas nada
 *    conferia no login — desativar não bloqueava nada. Aqui o login é recusado
 *    com mensagem clara. O hook declara a coleção ('users') para não rodar no
 *    login do superusuário da plataforma, que não tem esse campo.
 *
 * 2) Rota pública do QR Code: `GET /backend/v1/publico/equipamento/{codigo}`
 *    devolve apenas o necessário para a página do histórico — código, nome,
 *    tipo, localização e as OS concluídas com data e resumo do serviço. Não
 *    expõe cliente, telefone, documento, valores nem dado de outro aparelho.
 *    Existe porque a coleção `equipments` deixou de ser pública (estava com 79
 *    equipamentos visíveis na internet).
 */

onRecordAuthWithPasswordRequest((e) => {
  if (e.record && e.record.get('active') === false) {
    throw new BadRequestError('Conta desativada. Fale com o administrador.')
  }
  return e.next()
}, 'users')

routerAdd('GET', '/backend/v1/publico/equipamento/{codigo}', (e) => {
  const codigo = (e.request.pathValue('codigo') || '').trim()
  if (!codigo) return e.badRequestError('codigo obrigatorio')

  let eq = null
  try {
    eq = $app.findFirstRecordByFilter('equipments', 'code = {:c}', { c: codigo })
  } catch (_) {
    eq = null
  }
  if (!eq) {
    try {
      eq = $app.findRecordById('equipments', codigo)
    } catch (_) {
      eq = null
    }
  }
  if (!eq) return e.notFoundError('Equipamento nao encontrado')

  // Histórico: OS do aparelho que já foram concluídas. Só o essencial.
  const historico = []
  try {
    const ordens = $app.findRecordsByFilter(
      'service_orders',
      'equipment_id = {:id} || equipment_ids ~ {:id}',
      '-scheduled_date',
      50,
      0,
      { id: eq.id },
    )
    for (let i = 0; i < ordens.length; i++) {
      const o = ordens[i]
      if (o.getString('status') !== 'finished') continue
      let resumo = ''
      try {
        const rep = $app.findFirstRecordByFilter('service_reports', 'service_order_id = {:o}', {
          o: o.id,
        })
        resumo = rep.getString('technical_summary') || ''
      } catch (_) {
        resumo = ''
      }
      historico.push({
        numero: o.getString('order_number'),
        data: o.getString('scheduled_date'),
        tipo: o.getString('service_type'),
        resumo: resumo.substring(0, 400),
      })
    }
  } catch (_) {
    // Sem histórico acessível: devolve o aparelho mesmo assim.
  }

  return e.json(200, {
    equipamento: {
      codigo: eq.getString('code'),
      nome: eq.getString('name'),
      tipo: eq.getString('type'),
      local: eq.getString('location_area'),
      vazao: eq.getString('capacity_btu'),
    },
    historico: historico,
  })
})
