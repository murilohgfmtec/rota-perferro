migrate(
  (app) => {
    const users = app.findCollectionByNameOrId('users')
    const clientsCol = app.findCollectionByNameOrId('clients')
    const catalogCol = app.findCollectionByNameOrId('catalog_items')
    const equipmentsCol = app.findCollectionByNameOrId('equipments')
    const stockCol = app.findCollectionByNameOrId('stock_items')
    const serviceOrdersCol = app.findCollectionByNameOrId('service_orders')
    const reportsCol = app.findCollectionByNameOrId('service_reports')

    // 1. Seed Admin
    let adminRecord
    try {
      adminRecord = app.findAuthRecordByEmail('users', 'contato@climatizadoresperferro.com.br')
    } catch (_) {
      adminRecord = new Record(users)
      adminRecord.setEmail('contato@climatizadoresperferro.com.br')
      adminRecord.setPassword('Skip@Pass')
      adminRecord.setVerified(true)
      adminRecord.set('name', 'Administrador Perferro')
      adminRecord.set('role', 'admin')
      adminRecord.set('phone', '(11) 98765-4321')
      app.save(adminRecord)
    }

    // 2. Seed Technicians
    let tech1, tech2
    try {
      tech1 = app.findAuthRecordByEmail('users', 'carlos.tecnico@climatizadoresperferro.com.br')
    } catch (_) {
      tech1 = new Record(users)
      tech1.setEmail('carlos.tecnico@climatizadoresperferro.com.br')
      tech1.setPassword('Skip@Pass')
      tech1.setVerified(true)
      tech1.set('name', 'Carlos Mendes')
      tech1.set('role', 'technician')
      tech1.set('vehicle', 'Fiat Strada - Placa BRA-2E19 (Furgão 01)')
      tech1.set('phone', '(11) 99123-4567')
      app.save(tech1)
    }

    try {
      tech2 = app.findAuthRecordByEmail('users', 'lucas.silva@climatizadoresperferro.com.br')
    } catch (_) {
      tech2 = new Record(users)
      tech2.setEmail('lucas.silva@climatizadoresperferro.com.br')
      tech2.setPassword('Skip@Pass')
      tech2.setVerified(true)
      tech2.set('name', 'Lucas Silva')
      tech2.set('role', 'technician')
      tech2.set('vehicle', 'VW Saveiro - Placa SPK-9J42 (Furgão 02)')
      tech2.set('phone', '(11) 98456-7890')
      app.save(tech2)
    }

    // 3. Seed Catalog (Produtos, Peças, Serviços)
    const existingCatalog = app.findRecordsByFilter('catalog_items', '', '', 1, 0)
    let itemFiltro, itemGas, itemCapacitor, itemLimpeza, itemCargaGas

    if (existingCatalog.length === 0) {
      const i1 = new Record(catalogCol)
      i1.set('name', 'Filtro de Ar Antibactéria Split')
      i1.set('type', 'part')
      i1.set('unit', 'un')
      i1.set('price', 45.0)
      i1.set('cost_price', 18.0)
      i1.set('code', 'PEC-001')
      i1.set('description', 'Elemento filtrante de alta retenção para evaporadoras')
      app.save(i1)
      itemFiltro = i1

      const i2 = new Record(catalogCol)
      i2.set('name', 'Gás Refrigerante R410A (Carga por kg)')
      i2.set('type', 'product')
      i2.set('unit', 'kg')
      i2.set('price', 95.0)
      i2.set('cost_price', 42.0)
      i2.set('code', 'GAS-410')
      i2.set('description', 'Fluido refrigerante ecológico para sistemas inverter')
      app.save(i2)
      itemGas = i2

      const i3 = new Record(catalogCol)
      i3.set('name', 'Capacitor Duplo 35+5 uF 440V')
      i3.set('type', 'part')
      i3.set('unit', 'un')
      i3.set('price', 65.0)
      i3.set('cost_price', 24.0)
      i3.set('code', 'PEC-042')
      i3.set('description', 'Capacitor permanente para compressor e motor ventilador')
      app.save(i3)
      itemCapacitor = i3

      const i4 = new Record(catalogCol)
      i4.set('name', 'Higienização e Manutenção Preventiva PMOC')
      i4.set('type', 'service')
      i4.set('unit', 'serv')
      i4.set('price', 280.0)
      i4.set('cost_price', 80.0)
      i4.set('code', 'SRV-PMOC')
      i4.set('description', 'Higienização química com bactericida e conferência elétrica completa')
      app.save(i4)
      itemLimpeza = i4

      const i5 = new Record(catalogCol)
      i5.set('name', 'Recarga de Gás e Teste de Estanqueidade')
      i5.set('type', 'service')
      i5.set('unit', 'serv')
      i5.set('price', 350.0)
      i5.set('cost_price', 110.0)
      i5.set('code', 'SRV-GAS')
      i5.set('description', 'Detecção de vazamento com nitrogênio e recarga por balança digital')
      app.save(i5)
      itemCargaGas = i5
    } else {
      itemFiltro = existingCatalog[0]
    }

    // 4. Seed Clientes
    const existingClients = app.findRecordsByFilter('clients', '', '', 1, 0)
    let c1, c2, c3
    if (existingClients.length === 0) {
      c1 = new Record(clientsCol)
      c1.set('name', 'Hospital Santa Clara - Unidade Jardins')
      c1.set('company_name', 'Rede Hospitalar Santa Clara Ltda')
      c1.set('document', '45.123.890/0001-12')
      c1.set('phone', '(11) 3321-7700')
      c1.set('email', 'facilities@santaclara.med.br')
      c1.set('address', 'Av. Brigadeiro Luís Antônio, 2800')
      c1.set('neighborhood', 'Jardins')
      c1.set('city', 'São Paulo')
      c1.set('state', 'SP')
      c1.set('postal_code', '01402-000')
      c1.set('notes', 'Acesso pela portaria de serviço / exigir identificação e crachá.')
      app.save(c1)

      c2 = new Record(clientsCol)
      c2.set('name', 'TechVentures Hub São Paulo')
      c2.set('company_name', 'TechVentures Coworking S/A')
      c2.set('document', '18.654.321/0001-90')
      c2.set('phone', '(11) 4004-9880')
      c2.set('email', 'operacoes@techventures.com.br')
      c2.set('address', 'Rua Funchal, 418 - 8º Andar')
      c2.set('neighborhood', 'Vila Olímpia')
      c2.set('city', 'São Paulo')
      c2.set('state', 'SP')
      c2.set('postal_code', '04551-060')
      c2.set('notes', 'Horário preferencial de barulho antes das 09h ou após as 18h.')
      app.save(c2)

      c3 = new Record(clientsCol)
      c3.set('name', 'Supermercado Bom Preço Matriz')
      c3.set('company_name', 'Comercial Bom Preço de Alimentos Eireli')
      c3.set('document', '09.876.543/0001-44')
      c3.set('phone', '(11) 2200-5511')
      c3.set('email', 'manutencao@bomprecosuper.com.br')
      c3.set('address', 'Av. Cupecê, 1420')
      c3.set('neighborhood', 'Cidade Ademar')
      c3.set('city', 'São Paulo')
      c3.set('state', 'SP')
      c3.set('postal_code', '04366-000')
      c3.set('notes', 'Setor de câmara fria e salão comercial principal.')
      app.save(c3)
    } else {
      c1 = existingClients[0]
    }

    // 5. Seed Equipamentos
    const existingEquip = app.findRecordsByFilter('equipments', '', '', 1, 0)
    let eq1, eq2, eq3, eq4
    if (existingEquip.length === 0 && c1) {
      eq1 = new Record(equipmentsCol)
      eq1.set('code', 'EQ-HSC-01')
      eq1.set('name', 'Cassete 4 Vias Sala de Tomografia')
      eq1.set('type', 'Cassete')
      eq1.set('brand', 'Daikin')
      eq1.set('model', 'FCQ36TAVJU')
      eq1.set('serial_number', 'DK-88492019-B')
      eq1.set('capacity_btu', '36.000 BTU/h')
      eq1.set('location_area', 'Térreo - Sala Exames 02')
      eq1.set('client_id', c1.id)
      eq1.set('installation_date', '2023-04-10')
      eq1.set('notes', 'Filtro requer limpeza mensal rigorosa conforme protocolo hospitalar')
      app.save(eq1)

      eq2 = new Record(equipmentsCol)
      eq2.set('code', 'EQ-HSC-02')
      eq2.set('name', 'Split Hi-Wall Farmácia Central')
      eq2.set('type', 'Hi-Wall Inverter')
      eq2.set('brand', 'Carrier')
      eq2.set('model', '42XQC12C5')
      eq2.set('serial_number', 'CR-992310-SP')
      eq2.set('capacity_btu', '12.000 BTU/h')
      eq2.set('location_area', '1º Andar - Depósito de Medicamentos')
      eq2.set('client_id', c1.id)
      eq2.set('installation_date', '2023-08-15')
      eq2.set('notes', 'Temperatura controlada entre 18°C e 22°C permanente')
      app.save(eq2)

      if (c2) {
        eq3 = new Record(equipmentsCol)
        eq3.set('code', 'EQ-TVH-01')
        eq3.set('name', 'Sistema VRF Evaporadora Sala Multiuso')
        eq3.set('type', 'VRF Duto')
        eq3.set('brand', 'LG')
        eq3.set('model', 'ARNU48GB4A4')
        eq3.set('serial_number', 'LG-VRF-554201')
        eq3.set('capacity_btu', '48.000 BTU/h')
        eq3.set('location_area', '8º Andar - Sala de Treinamentos')
        eq3.set('client_id', c2.id)
        eq3.set('installation_date', '2022-11-20')
        eq3.set('notes', 'Acesso pelo alçapão do teto de gesso')
        app.save(eq3)
      }

      if (c3) {
        eq4 = new Record(equipmentsCol)
        eq4.set('code', 'EQ-BOM-01')
        eq4.set('name', 'Piso Teto Salão de Caixas')
        eq4.set('type', 'Piso Teto')
        eq4.set('brand', 'Midea')
        eq4.set('model', 'Carrier Space 60K')
        eq4.set('serial_number', 'MD-6002-PT')
        eq4.set('capacity_btu', '60.000 BTU/h')
        eq4.set('location_area', 'Térreo - Entrada Principal')
        eq4.set('client_id', c3.id)
        eq4.set('installation_date', '2021-05-18')
        eq4.set('notes', 'Condensadora na cobertura do galpão')
        app.save(eq4)
      }
    }

    // 6. Seed Estoques (Estoque Central/Equipe e Estoque de Técnicos)
    const existingStock = app.findRecordsByFilter('stock_items', '', '', 1, 0)
    if (existingStock.length === 0 && itemFiltro && itemGas && itemCapacitor) {
      // Estoque Central da Empresa
      const s1 = new Record(stockCol)
      s1.set('catalog_item_id', itemFiltro.id)
      s1.set('stock_type', 'team')
      s1.set('team_name', 'Estoque Geral - Galpão Principal')
      s1.set('quantity', 30)
      s1.set('min_quantity', 5)
      s1.set('location_notes', 'Prateleira A2 - Peças de Reposição')
      app.save(s1)

      const s2 = new Record(stockCol)
      s2.set('catalog_item_id', itemGas.id)
      s2.set('stock_type', 'team')
      s2.set('team_name', 'Estoque Geral - Galpão Principal')
      s2.set('quantity', 50)
      s2.set('min_quantity', 10)
      s2.set('location_notes', 'Área de cilindros ventilada')
      app.save(s2)

      // Estoque do Técnico Carlos
      if (tech1) {
        const st1 = new Record(stockCol)
        st1.set('catalog_item_id', itemFiltro.id)
        st1.set('stock_type', 'technician')
        st1.set('technician_id', tech1.id)
        st1.set('quantity', 6)
        st1.set('min_quantity', 2)
        st1.set('location_notes', 'Gaveteiro 1 - Furgão Carlos')
        app.save(st1)

        const st2 = new Record(stockCol)
        st2.set('catalog_item_id', itemGas.id)
        st2.set('stock_type', 'technician')
        st2.set('technician_id', tech1.id)
        st2.set('quantity', 8)
        st2.set('min_quantity', 2)
        st2.set('location_notes', 'Cilindro portátil no veículo')
        app.save(st2)

        const st3 = new Record(stockCol)
        st3.set('catalog_item_id', itemCapacitor.id)
        st3.set('stock_type', 'technician')
        st3.set('technician_id', tech1.id)
        st3.set('quantity', 4)
        st3.set('min_quantity', 1)
        st3.set('location_notes', 'Maleta de elétrica')
        app.save(st3)
      }

      // Estoque do Técnico Lucas
      if (tech2) {
        const st4 = new Record(stockCol)
        st4.set('catalog_item_id', itemFiltro.id)
        st4.set('stock_type', 'technician')
        st4.set('technician_id', tech2.id)
        st4.set('quantity', 4)
        st4.set('min_quantity', 1)
        st4.set('location_notes', 'Caixa de ferramentas Saveiro')
        app.save(st4)

        const st5 = new Record(stockCol)
        st5.set('catalog_item_id', itemCapacitor.id)
        st5.set('stock_type', 'technician')
        st5.set('technician_id', tech2.id)
        st5.set('quantity', 3)
        st5.set('min_quantity', 1)
        st5.set('location_notes', 'Maleta de componentes')
        app.save(st5)
      }
    }

    // 7. Seed Ordens de Serviço
    const existingOrders = app.findRecordsByFilter('service_orders', '', '', 1, 0)
    if (existingOrders.length === 0 && c1 && eq1 && tech1) {
      const today = new Date().toISOString().slice(0, 10)
      // Calcular datas para hoje, ontem, amanha e depois
      const dObj = new Date()
      dObj.setDate(dObj.getDate() + 1)
      const tomorrow = dObj.toISOString().slice(0, 10)
      dObj.setDate(dObj.getDate() - 3)
      const pastDate = dObj.toISOString().slice(0, 10)
      dObj.setDate(dObj.getDate() + 4)
      const inTwoDays = dObj.toISOString().slice(0, 10)

      // OS 1: Finalizada com relatório completo
      const so1 = new Record(serviceOrdersCol)
      so1.set('order_number', 'OS-2025-0101')
      so1.set('title', 'Higienização Preventiva e Limpeza de Serpentina')
      so1.set('service_type', 'preventive')
      so1.set('status', 'finished')
      so1.set('client_id', c1.id)
      so1.set('equipment_id', eq1.id)
      so1.set('technician_id', tech1.id)
      so1.set('scheduled_date', pastDate)
      so1.set('scheduled_time', '09:00')
      so1.set('priority', 'medium')
      so1.set('description', 'Manutenção preventiva mensal do sistema cassete da Tomografia')
      app.save(so1)

      // Relatório da OS 1
      const r1 = new Record(reportsCol)
      r1.set('service_order_id', so1.id)
      r1.set('technician_id', tech1.id)
      r1.set('started_at', `${pastDate} 09:15`)
      r1.set('completed_at', `${pastDate} 11:30`)
      r1.set(
        'checklist_data',
        JSON.stringify([
          {
            question: 'Estado da bandeja e dreno de condensado',
            answer: 'Limpo e sem obstruções',
            isOk: true,
          },
          {
            question: 'Verificação da pressão do gás refrigerante',
            answer: '125 PSI - Normal (R410A)',
            isOk: true,
          },
          {
            question: 'Inspeção de ruídos anormais ou vibrações',
            answer: 'Equipamento em operação suave',
            isOk: true,
          },
          {
            question: 'Troca ou limpeza de elemento filtrante',
            answer: 'Substituído filtro antibactéria',
            isOk: true,
          },
          {
            question: 'Medição de corrente do compressor',
            answer: '11.2 A (conforme placa)',
            isOk: true,
          },
        ]),
      )
      r1.set(
        'items_used',
        JSON.stringify([
          {
            name: 'Filtro de Ar Antibactéria Split',
            quantity: 1,
            unit: 'un',
            price: 45.0,
            deductedFromStock: true,
          },
        ]),
      )
      r1.set(
        'technical_summary',
        'Limpeza química das aletas do evaporador realizada com bactericida neutro. Dreno testado com 2L de água, vazão normal. Filtro substituído. Sistema entregue em perfeito funcionamento com diferencial de temperatura de 12°C entre insuflamento e retorno.',
      )
      r1.set('customer_name', 'Dr. Marcos Alcantara (Coord. Operações)')
      r1.set('customer_document', '123.456.789-00')
      r1.set(
        'customer_signature',
        "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='300' height='100'><path d='M20,60 Q60,10 100,50 T180,40 T260,70' fill='none' stroke='%23314366' stroke-width='3'/><text x='30' y='90' font-family='sans-serif' font-size='12' fill='%23666'>Assinatura Digitalizada - Marcos Alcantara</text></svg>",
      )
      r1.set('rating', 5)
      app.save(r1)

      // OS 2: Em execução hoje (Carlos)
      const so2 = new Record(serviceOrdersCol)
      so2.set('order_number', 'OS-2025-0102')
      so2.set('title', 'Inspeção de Rendimento e Troca de Filtro')
      so2.set('service_type', 'corrective')
      so2.set('status', 'in_progress')
      so2.set('client_id', c1.id)
      so2.set('equipment_id', eq2 ? eq2.id : eq1.id)
      so2.set('technician_id', tech1.id)
      so2.set('scheduled_date', today)
      so2.set('scheduled_time', '14:00')
      so2.set('priority', 'high')
      so2.set(
        'description',
        'Equipamento apresentando menor vazão de ar na área de armazenamento térmico',
      )
      app.save(so2)

      // OS 3: Aberta agendada para amanhã (Lucas)
      if (c2) {
        const so3 = new Record(serviceOrdersCol)
        so3.set('order_number', 'OS-2025-0103')
        so3.set('title', 'Revisão Periódica PMOC - VRF')
        so3.set('service_type', 'preventive')
        so3.set('status', 'open')
        so3.set('client_id', c2.id)
        so3.set('equipment_id', eq3 ? eq3.id : null)
        so3.set('technician_id', tech2 ? tech2.id : tech1.id)
        so3.set('scheduled_date', tomorrow)
        so3.set('scheduled_time', '08:30')
        so3.set('priority', 'medium')
        so3.set(
          'description',
          'Revisão do sistema central de duto e verificação da central de automação',
        )
        app.save(so3)
      }

      // OS 4: Atrasada (data anterior)
      if (c3) {
        const so4 = new Record(serviceOrdersCol)
        so4.set('order_number', 'OS-2025-0099')
        so4.set('title', 'Diagnóstico de Ruído no Compressor')
        so4.set('service_type', 'corrective')
        so4.set('status', 'delayed')
        so4.set('client_id', c3.id)
        so4.set('equipment_id', eq4 ? eq4.id : null)
        so4.set('technician_id', tech2 ? tech2.id : tech1.id)
        so4.set('scheduled_date', pastDate)
        so4.set('scheduled_time', '16:00')
        so4.set('priority', 'urgent')
        so4.set(
          'description',
          'Cliente relatou estalos intermitentes na unidade condensadora externa',
        )
        app.save(so4)
      }
    }
  },
  (app) => {
    // down: idempotent seed, no reverse needed or remove specific records
  },
)
