// 0007: Marca Perferro Climatizadores — adiciona tipo de serviço "Preventiva" (sem PMOC)
// e alinha seeds de catálogo/equipamentos ao vocabulário de climatizadores evaporativos.
migrate(
  (app) => {
    // 1. Adiciona a opção 'preventiva' ao select service_type (idempotente):
    // substitui o campo select inteiro (recriar o campo é o caminho suportado)
    const ordersCol = app.findCollectionByNameOrId('service_orders')
    const existingField = ordersCol.fields.getByName('service_type')
    const currentValues =
      existingField && existingField.values
        ? existingField.values
        : ['preventive', 'corrective', 'installation', 'inspection']
    if (currentValues.indexOf('preventiva') === -1) {
      currentValues.push('preventiva')
    }
    ordersCol.fields.removeByName('service_type')
    ordersCol.fields.add(
      new SelectField({
        name: 'service_type',
        required: true,
        maxSelect: 1,
        values: currentValues,
      }),
    )
    app.save(ordersCol)

    // 2. Catálogo: renomeia itens de ar-condicionado para produtos de climatizador evaporativo
    const catalogUpdates = [
      {
        code: 'PEC-001',
        name: 'Manta Evaporativa (Painel) 7090',
        description: 'Painel evaporativo/manta de celulose para reposição do climatizador',
      },
      {
        code: 'GAS-410',
        name: "Bomba d'água 110V para Climatizador",
        description: 'Bomba de recirculação de água do reservatório do climatizador evaporativo',
      },
      {
        code: 'PEC-042',
        name: 'Motor do Ventilador 110/220V',
        description: 'Motor elétrico do ventilador/axial do climatizador evaporativo',
      },
      {
        code: 'SRV-PMOC',
        name: 'Higienização e Manutenção Preventiva de Climatizador',
        description:
          'Limpeza do reservatório, coletor/distribuidor e troca de manta evaporativa com bactericida',
      },
      {
        code: 'SRV-GAS',
        name: 'Tratamento de Água e Higienização Completa',
        description: 'Drenagem do reservatório, limpeza do coletor e aplicação de bactericida',
      },
    ]
    for (const upd of catalogUpdates) {
      try {
        const recs = app.findRecordsByFilter('catalog_items', `code='${upd.code}'`, '', 1, 0)
        if (recs.length > 0) {
          recs[0].set('name', upd.name)
          recs[0].set('description', upd.description)
          app.save(recs[0])
        }
      } catch (_) {
        // registro ainda não existe — nada a fazer
      }
    }

    // 3. Equipamentos seed: troca tipos de ar-condicionado por tipos de climatizador
    const equipTypeMap = {
      Cassete: 'Climatizador Evaporativo',
      'Hi-Wall Inverter': 'Climatizador Evaporativo',
      'VRF Duto': 'Climatizador Evaporativo',
      'Piso Teto': 'Climatizador Evaporativo',
      'Split Hi-Wall': 'Climatizador Evaporativo',
      'Multi-Split': 'Climatizador Evaporativo',
      Chiller: 'Climatizador Evaporativo',
    }
    const equipUpdates = [
      {
        code: 'EQ-HSC-01',
        name: 'Climatizador Evaporativo Sala de Tomografia',
        notes: 'Manta evaporativa requer inspeção mensal conforme protocolo hospitalar',
      },
      {
        code: 'EQ-HSC-02',
        name: 'Climatizador Evaporativo Farmácia Central',
        notes: 'Inspeção de manta e reservatório a cada 30 dias',
      },
      {
        code: 'EQ-TVH-01',
        name: 'Climatizador Evaporativo Sala Multiuso',
        notes: 'Acesso pelo telhado — verificar coletor e distribuidor de água',
      },
      {
        code: 'EQ-BOM-01',
        name: 'Climatizador Evaporativo Salão de Caixas',
        notes: 'Reservatório e bomba d\u2019água na cobertura do galpão',
      },
    ]
    for (const upd of equipUpdates) {
      try {
        const recs = app.findRecordsByFilter('equipments', `code='${upd.code}'`, '', 1, 0)
        if (recs.length > 0) {
          recs[0].set('name', upd.name)
          const t = recs[0].getString('type')
          if (equipTypeMap[t]) recs[0].set('type', equipTypeMap[t])
          recs[0].set('notes', upd.notes)
          app.save(recs[0])
        }
      } catch (_) {
        // registro ainda não existe — nada a fazer
      }
    }

    // 4. Ordens de serviço seed: remove referências a PMOC / ar-condicionado
    try {
      const os = app.findRecordsByFilter('service_orders', "order_number='OS-2025-0103'", '', 1, 0)
      if (os.length > 0) {
        os[0].set('title', 'Revisão Periódica Preventiva — Climatizador')
        os[0].set(
          'description',
          'Revisão do climatizador: inspeção de manta, coletor e reservatório',
        )
        app.save(os[0])
      }
    } catch (_) {}

    try {
      const os1 = app.findRecordsByFilter('service_orders', "order_number='OS-2025-0101'", '', 1, 0)
      if (os1.length > 0) {
        os1[0].set('title', 'Higienização Preventiva e Troca de Manta')
        os1[0].set(
          'description',
          'Manutenção preventiva mensal do climatizador da Sala de Tomografia',
        )
        app.save(os1[0])
      }
    } catch (_) {}

    try {
      const os4 = app.findRecordsByFilter('service_orders', "order_number='OS-2025-0099'", '', 1, 0)
      if (os4.length > 0) {
        os4[0].set('title', 'Diagnóstico de Ruído no Ventilador')
        os4[0].set(
          'description',
          'Cliente relatou estalos intermitentes no ventilador do climatizador',
        )
        app.save(os4[0])
      }
    } catch (_) {}
  },
  (app) => {
    // down: idempotente — nada a reverter
  },
)
