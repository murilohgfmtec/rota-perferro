/// <reference path="../pb_data/types.d.ts" />

/**
 * GATILHO AUTOMÁTICO: VENDA → PRODUÇÃO/AGENDA (08/12/2026 · v2).
 *
 * PEDIDO DO DONO, completo:
 *  - instalação → OP de fabricação + OS de instalação (com feriados, fila de OP
 *    e regra de reserva do dia seguinte);
 *  - "Para negociações de serviço, ou seja apenas de OS, quando ela entra para
 *    venda realizada, precisa também criar a OS de serviço, seguindo suas
 *    informações e seu tipo (preventiva, corretiva, visita)."
 *
 * CAPACIDADE DA AGENDA, por técnico e por dia (dia = 2 meios-dias):
 *   instalação → toma o dia e RESERVA o seguinte
 *   preventiva → dia todo (1 por dia)
 *   corretiva  → meio dia (cabem 2 no mesmo dia)
 *   inspeção   → meio dia (visita é curta, mesma medida da corretiva)
 *
 * FERIADO: só `nacional` bloqueia. Facultativo (Carnaval, Corpus Christi) é dia
 * útil — a Perferro atende cliente que está aberto.
 *
 * POR QUE O GATILHO FICA NO BANCO
 * A tela move a negociação pela rota `/crm/negociacoes/{id}/mover`, e o
 * assistente comercial move por ferramenta. Regra só na tela deixaria o
 * assistente vender sem gerar nada.
 *
 * ARMADILHAS RESPEITADAS (todas já custaram caro neste projeto)
 *  - `order_number` NÃO é gerado pelo hook de regras quando a OS nasce dentro de
 *    outro hook (`onRecordCreateRequest` só roda em requisição HTTP) → número
 *    gerado aqui na mão.
 *  - nada de laço de espera: o motor é uma thread só.
 *  - `e.next()` sempre, inclusive no erro.
 *
 * ⚠ O QUE APRENDI EM 16/12/2026 (relato do dono: "a OS não foi criada
 * automaticamente" numa das duas vendas do Régis):
 *
 * O hook só gera OS quando `status = 'ganha'`. As duas negociações TÊM
 * `status = 'ganha'`, mas o campo `tipo_servico` estava VAZIO nas duas. Vazio cai
 * no ramo `ehServico = true`, então gerou OS — e de fato a do Mercado Tradição
 * (OS-2026-1206) nasceu na hora da venda.
 *
 * A do Vidroscape (que virou ganha em 15/12, antes deste hook existir) só ganhou
 * OS quando o registro foi salvo de novo em 16/12 — o gatilho é `AfterUpdate`,
 * então não há como gerar para uma venda antiga que nunca mais é tocada.
 *
 * LIÇÃO: venda antiga que não gerou OS precisa de UM save para destravar. Não
 * existe backfill automático, e inventar OS retroativa em massa geraria agenda
 * falsa.
 */
onRecordAfterUpdateSuccess((e) => {
  const gerar = (app) => {
    const neg = app.findRecordById('crm_negociacoes', e.record.id)
    if (neg.getString('status') !== 'ganha') return
    if (!neg.getString('client_id')) return

    /**
     * A OS APAGADA NÃO PODE VOLTAR (dono, 17/12/2026).
     *
     * RELATO: "tentei apagar uma OS duplicada no Rota, aparece a mensagem OS
     * apagada mas ela continua listando".
     *
     * CAUSA MEDIDA NOS LOGS do servidor (17/12, 13:05:03):
     *   13:05:03.905  — o servidor CRIA a OS zyu52jw963v4w1g (a gêmea)
     *   13:05:03.984  — 79 ms depois, o DELETE da OS que o dono apagou
     *
     * A sequência não é coincidência: quando a OS é apagada, o PocketBase ESVAZIA
     * o campo `os_id` desta negociação (a relação perde o alvo). Esse UPDATE na
     * negociação dispara `onRecordAfterUpdateSuccess`, que recomeça o fluxo —
     * encontra `status = 'ganha'`, encontra `os_id` VAZIO (acabou de ser
     * esvaziado) e cria uma OS NOVA. O resultado engana: a OS apagada some de
     * verdade, mas nasce outra idêntica na hora, e a lista continua mostrando
     * exatamente a mesma coisa.
     *
     * POR QUE `fluxo_em` RESOLVE: é o carimbo que o próprio fluxo grava
     * (`neg.set('fluxo_em', ...)`) sempre que gera OS ou OP com sucesso. Se ele
     * já tem valor, a automação JÁ RODOU para esta venda — e rodar de novo só
     * pode fazer mal. Sem isso, qualquer UPDATE futuro na negociação (trocar uma
     * observação, mover etapa) recriaria a OS outra vez.
     *
     * O QUE NÃO SE PERDE: esta trava é só para o fluxo de GERAÇÃO. O que o
     * vendedor faz na negociação (etapa, orçamento, tarefas) continua normal.
     */
    if (neg.getString('fluxo_em')) {
      return
    }

    // CRM inline: lerOrcamento, garantirOp
    function lerOrcamento(app, negociacao) {
      const proposta = orcamentoAtual(app, negociacao)
      const bruto = proposta?.getString('itens')
      const itens = bruto ? JSON.parse(bruto) : []
      return (Array.isArray(itens) ? itens : []).map((linha) => {
        const item = linha || {}
        const catalogo = catalogoDoItem(app, item)
        return {
          catalogo: catalogo?.id || '',
          nome: String(
            item.descricao || catalogo?.getString('name') || item.modelo || 'Item sem nome',
          ),
          tipo: catalogo?.getString('type') || classificarPorTexto(item),
          quantidade: Number(item.quantidade),
        }
      })
    }

    function orcamentoAtual(app, negociacao) {
      const [proposta] = app.findRecordsByFilter(
        'crm_propostas',
        'negociacao_id = {:id}',
        '-versao,-criado_em',
        1,
        0,
        { id: negociacao.id },
      )
      return proposta
    }

    function catalogoDoItem(app, item) {
      if (item.catalog_item_id) {
        const regs = app.findRecordsByFilter('catalog_items', 'id = {:id}', '', 1, 0, {
          id: String(item.catalog_item_id),
        })
        if (regs.length) return regs[0]
      }
      const codigo = String(item.produto_codigo || item.codigo || '').trim()
      const nome = String(item.descricao || item.modelo || '').trim()
      if (!codigo && !nome) return null
      const regs = codigo
        ? app.findRecordsByFilter('catalog_items', 'code = {:valor}', '', 2, 0, { valor: codigo })
        : app.findRecordsByFilter('catalog_items', 'name = {:valor}', '', 2, 0, { valor: nome })
      return regs.length === 1 ? regs[0] : null
    }

    function classificarPorTexto(item) {
      const texto = String(item.descricao || item.modelo || item.descricao_completa || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim()

      if (
        /mao de obra|servico|visita|instalacao|manutencao|laudo|pmoc|relocacao|limpeza/.test(texto)
      ) {
        return 'service'
      }
      if (/^cp\s*-?\s*\d|cp1500|exaustor|^ex\s*-?\s*\d|climatizador|rack/.test(texto)) {
        return 'product'
      }
      if (
        /bomba|inversor|correia|rolamento|placa evaporativa|motor|helice|cubo|eixo|cabo|polia|swing/.test(
          texto,
        )
      ) {
        return 'part'
      }
      return ''
    }

    function garantirOp(app, negociacao, itens, datas) {
      const [existente] = app.findRecordsByFilter(
        'producao_ordens',
        'origem != "bling" && (negociacao_id = {:neg} || origem_ref = {:ref} || (id = {:id} && negociacao_id = ""))',
        '',
        1,
        0,
        {
          id: negociacao.getString('producao_ordem_id'),
          neg: negociacao.id,
          ref: 'negociacao:' + negociacao.id,
        },
      )
      if (existente) {
        const empresa = existente.getString('empresa_id')
        if (empresa && empresa !== negociacao.getString('empresa_id')) {
          throw new Error('A OP vinculada pertence a outra empresa.')
        }
        if (!empresa) {
          existente.set('empresa_id', negociacao.getString('empresa_id'))
          app.save(existente)
        }
        return existente
      }

      const prefixo = 'OP-' + new Date().getFullYear() + '-'
      const base = Date.now() % 1000000
      let numero = ''
      for (let tentativa = 0; tentativa < 20; tentativa++) {
        const candidato = prefixo + String((base + tentativa) % 1000000).padStart(6, '0')
        if (
          !app.findRecordsByFilter('producao_ordens', 'numero = {:n}', '', 1, 0, { n: candidato })
            .length
        ) {
          numero = candidato
          break
        }
      }
      if (!numero) throw new Error('Não foi possível atribuir um número à OP da venda.')

      const ordem = new Record(app.findCollectionByNameOrId('producao_ordens'))
      ordem.set('numero', numero)
      ordem.set('origem', 'rota')
      ordem.set('status', 'aberta')
      ordem.set('modelo', itens[0].nome)
      ordem.set('descricao', negociacao.getString('titulo'))
      ordem.set('observacoes', itens.map((item) => item.quantidade + ' × ' + item.nome).join('\n'))
      ordem.set(
        'qtd',
        itens.reduce((soma, item) => soma + item.quantidade, 0),
      )
      ordem.set('empresa_id', negociacao.getString('empresa_id'))
      ordem.set('client_id', negociacao.getString('client_id'))
      ordem.set('negociacao_id', negociacao.id)
      ordem.set('origem_ref', 'negociacao:' + negociacao.id)
      if (datas) {
        ordem.set('prev_inicio', datas.inicio)
        ordem.set('prev_fim', datas.fim)
      }
      app.save(ordem)
      return ordem
    }
    // Fim CRM inline
    const itens = lerOrcamento(app, neg).filter((item) => item.quantidade > 0)
    const mercadorias = itens.filter((item) => item.tipo === 'part' || item.tipo === 'product')
    const ehServico = itens.some((item) => item.tipo === 'service')
    const tipoCru = neg.getString('tipo_servico').toLowerCase()
    const ehInstalacao = ehServico && (tipoCru === 'instalacao' || tipoCru === 'instalação')
    const instalacaoComOp = ehInstalacao && mercadorias.length > 0
    const osExistente = neg.getString('os_id') || neg.getString('os_instalacao_id')
    if (!ehServico && !mercadorias.length) return

    if (mercadorias.length && (!instalacaoComOp || osExistente)) {
      const ordem = garantirOp(app, neg, mercadorias)
      neg.set('producao_ordem_id', ordem.id)
    }
    if (!ehServico || osExistente) {
      neg.set('fluxo_em', new Date().toISOString())
      app.save(neg)
      return
    }

    // ---------- datas ----------
    const isoDe = function (ms) {
      const d = new Date(ms)
      return (
        d.getUTCFullYear() +
        '-' +
        String(d.getUTCMonth() + 1).padStart(2, '0') +
        '-' +
        String(d.getUTCDate()).padStart(2, '0')
      )
    }
    const msDe = function (iso) {
      const p = String(iso || '')
        .slice(0, 10)
        .split('-')
      if (p.length !== 3) return NaN
      return Date.UTC(Number(p[0]), Number(p[1]) - 1, Number(p[2]))
    }

    // ---------- feriados nacionais ----------
    const feriados = {}
    try {
      const regs = app.findRecordsByFilter('feriados', 'id != ""', 'data', 2000, 0)
      for (let i = 0; i < regs.length; i++) {
        if (regs[i].getString('tipo') !== 'nacional') continue
        feriados[regs[i].getString('data')] = true
      }
    } catch (_) {}

    const ehUtil = function (ms) {
      const d = new Date(ms)
      const dow = d.getUTCDay()
      if (dow === 0 || dow === 6) return false
      return !feriados[isoDe(ms)]
    }
    const proximoUtil = function (iso) {
      let ms = msDe(iso)
      if (isNaN(ms)) ms = msDe(isoDe(Date.now()))
      while (!ehUtil(ms)) ms = ms + 86400000
      return isoDe(ms)
    }
    const somarUteis = function (iso, dias) {
      let ms = msDe(iso)
      if (isNaN(ms)) ms = msDe(isoDe(Date.now()))
      let restantes = dias
      while (restantes > 0) {
        ms = ms + 86400000
        if (ehUtil(ms)) restantes--
      }
      return isoDe(ms)
    }
    const hojeIso = isoDe(Date.now())

    // ---------- tipo ----------
    const tipoFila = ehInstalacao
      ? 'instalacao'
      : tipoCru === 'preventiva'
        ? 'preventiva'
        : tipoCru === 'corretiva'
          ? 'corretiva'
          : tipoCru === 'laudo'
            ? 'inspecao'
            : 'peca'
    const tipoOs = ehInstalacao
      ? 'installation'
      : tipoCru === 'preventiva'
        ? 'preventive'
        : tipoCru === 'corretiva'
          ? 'corrective'
          : tipoCru === 'laudo'
            ? 'inspection'
            : 'corrective'

    // ---------- ocupação da agenda ----------
    const ocupacao = {}
    const bloqueados = {}
    try {
      const todas = app.findRecordsByFilter(
        'service_orders',
        'scheduled_date != "" && status != {:c}',
        '',
        3000,
        0,
        { c: 'canceled' },
      )
      for (let i = 0; i < todas.length; i++) {
        const o = todas[i]
        const dia = String(o.getString('scheduled_date')).slice(0, 10)
        if (!dia) continue
        const tec = o.getString('technician_id') || ''
        const k = tec + '|' + dia
        const t = String(o.getString('service_type') || '').toLowerCase()
        let consome = 1
        if (t === 'installation' || t === 'instalacao' || t === 'instalação') consome = 2
        else if (t === 'preventiva' || t === 'preventive') consome = 2
        ocupacao[k] = Number(ocupacao[k] || 0) + consome
        if (consome === 2 && (t === 'installation' || t === 'instalacao' || t === 'instalação')) {
          bloqueados[tec + '|' + somarUteis(dia, 1)] = true
        }
      }
    } catch (_) {}

    /**
     * TÉCNICO DAS VENDAS (dono, 16/12/2026).
     *
     * PEDIDO: "O único técnico efetivo é o ADRIANO GOMES FERREIRA, logo se uma
     * negociação o vendedor não colocar [técnico], pode colocar o adriano como
     * técnico e abrir a OS."
     *
     * ANTES: a OS nascia com `technician_id` vazio porque o `responsavel_id` da
     * negociação é o VENDEDOR, que fecha mas não executa. O dono respondeu:
     * quem executa é o técnico padrão.
     *
     * POR QUE RESOLVO AQUI, ANTES DA AGENDA: o cálculo de ocupação é POR TÉCNICO
     * e por dia. Usando o vendedor, a conta era feita no calendário de quem não
     * vai ao cliente — e a vaga do técnico real não era considerada, então duas
     * vendas podiam cair no mesmo dia dele.
     *
     * SE O PADRÃO ESTIVER VAZIO OU INATIVO: cai no `responsavel_id` (comporta-
     * mento antigo) e a OS nasce sem técnico com aviso no texto. A venda NUNCA
     * falha por causa disso — venda perdida é pior que OS sem técnico.
     *
     * O TÉCNICO PADRÃO VEM DA COLEÇÃO `empresa` (migration 0118), não do código:
     * o técnico efetivo muda, e id fixo no hook mandaria visita para quem já
     * saiu da empresa sem ninguém ligar o defeito ao código.
     */
    let tecnicoPadrao = ''
    let nomeTecnicoPadrao = ''
    try {
      const empresa = app.findRecordById('empresa', neg.getString('empresa_id'))
      tecnicoPadrao = String(empresa.getString('tecnico_padrao_id') || '')
      // Confiro se a pessoa ainda existe e está ativa: id órfão faria a criação
      // da OS falhar por relação inexistente.
      if (tecnicoPadrao) {
        const pessoa = app.findRecordById('users', tecnicoPadrao)
        if (pessoa.getBool('active')) nomeTecnicoPadrao = pessoa.getString('name')
        else tecnicoPadrao = ''
      }
    } catch (_) {
      tecnicoPadrao = ''
      nomeTecnicoPadrao = ''
    }

    const tecnicoId = tecnicoPadrao || neg.getString('responsavel_id') || ''

    const acharDia = function (aPartirDe) {
      let meioDias = 1
      let reserva = false
      if (tipoFila === 'instalacao') {
        meioDias = 2
        reserva = true
      } else if (tipoFila === 'preventiva') {
        meioDias = 2
      } else if (tipoFila === 'corretiva' || tipoFila === 'inspecao') {
        meioDias = 1
      } else {
        meioDias = 0.5
      }

      let ms = msDe(aPartirDe)
      if (isNaN(ms)) ms = msDe(hojeIso)

      for (let tentativa = 0; tentativa < 400; tentativa++) {
        const dia = isoDe(ms)
        if (ehUtil(ms)) {
          const k = tecnicoId + '|' + dia
          const usado = Number(ocupacao[k] || 0)
          if (!bloqueados[k] && usado + meioDias <= 2) {
            if (reserva) {
              let proxMs = ms + 86400000
              while (!ehUtil(proxMs)) proxMs = proxMs + 86400000
              const kp = tecnicoId + '|' + isoDe(proxMs)
              if (bloqueados[kp] || Number(ocupacao[kp] || 0) > 0) {
                ms = ms + 86400000
                continue
              }
              ocupacao[k] = usado + meioDias
              bloqueados[kp] = true
              return { data: dia, diaReserva: isoDe(proxMs), meioDias: meioDias }
            }
            ocupacao[k] = usado + meioDias
            return { data: dia, diaReserva: '', meioDias: meioDias }
          }
        }
        ms = ms + 86400000
      }
      return { data: isoDe(ms), diaReserva: '', meioDias: meioDias }
    }

    // ---------- quantidade e modelo ----------
    const modelo = itens[0]?.nome || ''
    const descricaoNeg = neg.getString('titulo')

    // ---------- equipamentos ----------
    const equipamentos = []
    try {
      const regs = app.findRecordsByFilter(
        'crm_negociacao_equipamentos',
        'negociacao_id = {:n}',
        '',
        50,
        0,
        { n: neg.id },
      )
      for (let i = 0; i < regs.length; i++) {
        const eq = regs[i].getString('equipment_id')
        if (eq) equipamentos.push(eq)
      }
    } catch (_) {}

    // gerador de número da OS (ver comentário do topo)
    const novoNumeroOs = function () {
      try {
        const prefixoOs = 'OS-' + new Date().getFullYear() + '-'
        let maiorOs = 0
        const doAno = app.findRecordsByFilter(
          'service_orders',
          'order_number ~ {:p}',
          '',
          2000,
          0,
          { p: prefixoOs },
        )
        for (let i2 = 0; i2 < doAno.length; i2++) {
          const nOs = parseInt(
            String(doAno[i2].getString('order_number')).slice(prefixoOs.length),
            10,
          )
          if (!isNaN(nOs) && nOs > maiorOs) maiorOs = nOs
        }
        return prefixoOs + String(maiorOs + 1).padStart(4, '0')
      } catch (_) {
        return 'OS-' + new Date().getFullYear() + '-' + String(Date.now()).slice(-4)
      }
    }

    // =====================================================================
    // INSTALAÇÃO (OP + OS de instalação)
    // =====================================================================
    if (instalacaoComOp) {
      const diasFabrica = 20
      const inicioFabrica = proximoUtil(hojeIso)
      const fimFabrica = somarUteis(inicioFabrica, diasFabrica)

      const ordem = garantirOp(app, neg, mercadorias, {
        inicio: inicioFabrica,
        fim: fimFabrica,
      })

      let os = null
      const osIdInst = neg.getString('os_instalacao_id')
      if (osIdInst) {
        try {
          os = app.findRecordById('service_orders', osIdInst)
        } catch (_) {}
      }
      let dataInstalacao = ''
      let diaReserva = ''
      if (!os) {
        const escolhido = acharDia(proximoUtil(fimFabrica))
        dataInstalacao = escolhido.data
        diaReserva = escolhido.diaReserva

        const colOs = app.findCollectionByNameOrId('service_orders')
        os = new Record(colOs)
        os.set('order_number', novoNumeroOs())
        os.set('title', 'Instalação — ' + (modelo || descricaoNeg))
        os.set('client_id', neg.getString('client_id'))
        os.set('scheduled_date', dataInstalacao)
        os.set('scheduled_time', '09:00')
        os.set('service_type', 'installation')
        os.set('status', 'open')
        os.set('priority', 'medium')
        os.set(
          'description',
          'Instalação do equipamento da OP ' +
            ordem.getString('numero') +
            '. Venda: ' +
            descricaoNeg +
            '.',
        )
        os.set('notes', neg.getString('descricao'))
        os.set('criado_por_nome', 'Venda ' + descricaoNeg)
        // EMPRESA DA OS = empresa da NEGOCIAÇÃO (18/12/2026).
        // Sem isto a OS nascia SEM EMPRESA e desaparecia das listas filtradas:
        // foi o que aconteceu na venda de teste da GF em 18/12.
        const empresaOsInstalacao = neg.getString('empresa_id')
        if (empresaOsInstalacao) os.set('empresa_id', empresaOsInstalacao)
        // Técnico padrão também na instalação (dono, 16/12/2026): sem isso a
        // instalação nasce sem responsável e não aparece na agenda de ninguém.
        if (tecnicoPadrao) os.set('technician_id', tecnicoPadrao)
        if (equipamentos.length) os.set('equipment_ids', equipamentos)
        os.set('aguarda_producao', true)
        app.save(os)

        ordem.set('os_id', os.id)
        app.save(ordem)
      }

      neg.set('producao_ordem_id', ordem.id)
      if (os) neg.set('os_instalacao_id', os.id)
      neg.set('fluxo_em', new Date().toISOString())
      app.save(neg)

      try {
        const colI = app.findCollectionByNameOrId('crm_interacoes')
        const inter = new Record(colI)
        inter.set('negociacao_id', neg.id)
        inter.set('tipo', 'sistema')
        inter.set(
          'texto',
          'Instalação: OP ' +
            ordem.getString('numero') +
            ' na fila (' +
            inicioFabrica +
            ' a ' +
            fimFabrica +
            ')' +
            (dataInstalacao ? ' · OS de instalação em ' : ' · OS de instalação já existente') +
            (dataInstalacao || '') +
            (diaReserva ? ' (dia ' + diaReserva + ' reservado)' : '') +
            '.' +
            (tecnicoPadrao
              ? ' Técnico: ' + (nomeTecnicoPadrao || 'padrão da empresa') + '.'
              : ' Sem técnico atribuído.'),
        )
        inter.set('autor_nome', 'Rota')
        inter.set('quando', new Date().toISOString())
        app.save(inter)
      } catch (_) {}

      app
        .logger()
        .info(
          'fluxo: venda de instalacao gerou producao',
          'negociacao',
          neg.id,
          'op',
          ordem.getString('numero'),
        )
      return
    }

    // =====================================================================
    // SERVIÇO (só OS)
    // =====================================================================
    if (ehServico) {
      const escolhido = acharDia(hojeIso)
      const colOs = app.findCollectionByNameOrId('service_orders')
      const os = new Record(colOs)

      const rotulo = {
        instalacao: 'Instalação',
        preventiva: 'Manutenção preventiva',
        corretiva: 'Manutenção corretiva',
        inspecao: 'Visita técnica',
        peca: 'Serviço',
      }
      // HORÁRIO: a corretiva ocupa meio dia. Duas no mesmo dia precisam pegar
      // horários diferentes. Aqui o horário é o primeiro período LIVRE do dia
      // (manhã 08:00, tarde 13:00).
      let hora = '08:00'
      if (tipoFila === 'corretiva' || tipoFila === 'inspecao') {
        let manhaOcupada = false
        let tardeOcupada = false
        try {
          const noDia = app.findRecordsByFilter(
            'service_orders',
            'scheduled_date = {:d} && status != {:c}',
            '',
            50,
            0,
            { d: escolhido.data, c: 'canceled' },
          )
          for (let i3 = 0; i3 < noDia.length; i3++) {
            const hh = String(noDia[i3].getString('scheduled_time') || '')
            if (hh && hh < '12:00') manhaOcupada = true
            if (hh && hh >= '12:00') tardeOcupada = true
          }
        } catch (_) {}
        hora = !manhaOcupada ? '08:00' : !tardeOcupada ? '13:00' : '08:00'
      } else if (tipoFila === 'preventiva') {
        hora = '08:00'
      } else {
        hora = '09:00'
      }

      os.set('order_number', novoNumeroOs())
      os.set('title', (rotulo[tipoFila] || 'Serviço') + ' — ' + descricaoNeg)
      os.set('client_id', neg.getString('client_id'))
      os.set('scheduled_date', escolhido.data)
      os.set('scheduled_time', hora)
      os.set('service_type', tipoOs)
      os.set('status', 'open')
      os.set('priority', tipoFila === 'corretiva' ? 'high' : 'medium')
      /**
       * TÉCNICO na OS: o padrão da empresa (hoje o Adriano).
       *
       * O aviso "definir técnico" no texto só aparece quando NÃO existe padrão
       * configurado — avisar isso numa OS que já tem técnico confundiria quem lê.
       */
      if (tecnicoPadrao) os.set('technician_id', tecnicoPadrao)
      os.set(
        'description',
        'Venda: ' +
          descricaoNeg +
          (modelo ? ' — ' + modelo : '') +
          (tecnicoPadrao
            ? '.'
            : '. ATENÇÃO: definir o técnico responsável — esta OS veio de uma venda ' +
              'e não tem técnico atribuído.'),
      )
      os.set('notes', neg.getString('descricao'))
      os.set('criado_por_nome', 'Venda ' + descricaoNeg)
      // EMPRESA DA OS = empresa da NEGOCIAÇÃO (18/12/2026).
      // Este é o caminho da OS de SERVIÇO. A instalação tem o seu, acima.
      // Sem empresa a OS some das listas filtradas — medido em 18/12.
      const empresaOsServico = neg.getString('empresa_id')
      if (empresaOsServico) os.set('empresa_id', empresaOsServico)
      if (equipamentos.length) os.set('equipment_ids', equipamentos)
      app.save(os)

      neg.set(ehInstalacao ? 'os_instalacao_id' : 'os_id', os.id)
      neg.set('fluxo_em', new Date().toISOString())
      app.save(neg)

      try {
        const colI = app.findCollectionByNameOrId('crm_interacoes')
        const inter = new Record(colI)
        inter.set('negociacao_id', neg.id)
        inter.set('tipo', 'os')
        inter.set(
          'texto',
          'Venda de serviço: OS ' +
            os.getString('order_number') +
            ' (' +
            (rotulo[tipoFila] || tipoFila) +
            ') em ' +
            escolhido.data +
            '.' +
            (tecnicoPadrao
              ? ' Técnico: ' + (nomeTecnicoPadrao || 'padrão da empresa') + '.'
              : ' Falta definir o técnico responsável.'),
        )
        inter.set('autor_nome', 'Rota')
        inter.set('quando', new Date().toISOString())
        app.save(inter)
      } catch (_) {}

      app
        .logger()
        .info(
          'fluxo: venda de servico gerou OS',
          'negociacao',
          neg.id,
          'os',
          os.getString('order_number'),
        )
    }
  }
  try {
    if (e.record.getString('status') === 'ganha' && !e.record.getString('fluxo_em')) {
      e.app.runInTransaction(gerar)
    }
  } catch (err) {
    // Registra, mas NUNCA impede a mudança de etapa que o vendedor já fez.
    e.app.logger().error('fluxo: falha ao gerar OP/OS da venda', 'erro', String(err))
  } finally {
    e.next()
  }
}, 'crm_negociacoes')
