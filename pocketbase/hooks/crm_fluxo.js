/// <reference path="../pb_data/types.d.ts" />

/**
 * MOTOR DAS INTERLIGAÇÕES DO ROTA (08/12/2026 · v2 com feriados e OS de serviço).
 *
 * TRÊS LIGAÇÕES, cada uma numa rota:
 *
 *  1. POST /backend/v1/crm/orcamento-enviado
 *     "ao criar uma negociação, se um orçamento for criado, ele automaticamente
 *      deve ir para o campo de orçamento enviado"
 *
 *  2. POST /backend/v1/crm/venda-producao
 *     - INSTALAÇÃO: cria a OP de fabricação (4 dias úteis por equipamento, na
 *       fila de OP) e a OS de instalação na fila de OS, com o dia seguinte
 *       reservado.
 *     - SERVIÇO (preventiva / corretiva / laudo): cria SÓ a OS de serviço, com
 *       a capacidade do dia seguindo o tipo.
 *
 *  3. GET /backend/v1/crm/fluxo-estado — o que a tela da negociação mostra.
 *
 * ============================================================
 * AS REGRAS DE AGENDA DO DONO (08/12/2026)
 * ============================================================
 *  - "Precisa contar sim feriados" → feriado NACIONAL não é dia útil; ponto
 *    facultativo (Carnaval, Corpus Christi) É dia útil, porque a Perferro
 *    atende cliente aberto.
 *  - "OS de instalação precisa do dia seguinte como reserva" → a instalação
 *    ocupa o dia e reserva o seguinte: nada mais é agendado nele.
 *  - "OS de preventiva apenas o dia todo" → uma preventiva por dia.
 *  - "OS corretiva, meio dia, podendo ter duas corretivas em um mesmo dia" →
 *    duas corretivas por dia.
 *
 * A conta é em MEIOS-DIAS (dia = 2). Instalação não entra na conta: toma o dia
 * e bloqueia o próximo.
 *
 * POR QUE A CONTA É FEITA AQUI E NÃO NA TELA
 * Duas pessoas agendando ao mesmo tempo marcariam o mesmo meio-dia. E o
 * assistente comercial usa as ferramentas, não a tela: a regra precisa valer
 * para todo caminho.
 *
 * NADA DE ESPERA: o JSVM roda os hooks numa thread só; laço de espera congela
 * o sistema inteiro (foi o "o sistema parou" de 08/12). Aqui só há conta e
 * gravação.
 */

// ---------------------------------------------------------------------------
// CÓPIA DA REGRA (o JSVM não enxerga função de outro arquivo — ver o comentário
// no topo de fila_agenda.js). Se mudar, mudar lá e no crm_fluxo_gatilho.js.
// ---------------------------------------------------------------------------

routerAdd(
  'POST',
  '/backend/v1/crm/orcamento-enviado',
  (e) => {
    if (!e.auth?.id) return e.unauthorizedError('auth required')

    const body = e.requestInfo().body || {}
    const negociacaoId = String(body.negociacao_id || '')
    if (!negociacaoId) return e.json(400, { error: 'Informe a negociação.' })

    let prop = null
    try {
      prop = $app.findRecordById('crm_propostas', String(body.proposta_id || ''))
    } catch (_) {
      try {
        const achados = $app.findRecordsByFilter(
          'crm_propostas',
          'negociacao_id = {:n}',
          'versao',
          1,
          0,
          { n: negociacaoId },
        )
        if (achados.length) prop = achados[0]
      } catch (_) {}
    }
    if (!prop) {
      return e.json(400, { error: 'Orçamento não encontrado para esta negociação.' })
    }

    const numero = prop.getString('numero') || ''
    const statusAtual = prop.getString('status')
    if (statusAtual === 'rascunho' || statusAtual === '') {
      prop.set('status', 'enviada')
      prop.set('enviada_em', new Date().toISOString())
      try {
        $app.save(prop)
      } catch (_) {}
    }

    let neg = null
    try {
      neg = $app.findRecordById('crm_negociacoes', negociacaoId)
    } catch (_) {
      return e.json(404, { error: 'Negociação não encontrada.' })
    }

    neg.set('proposta_id', prop.id)
    neg.set('proposta_numero', numero)

    // Só AVANÇA a etapa, nunca retrocede.
    const etapaAtualId = neg.getString('etapa_id')
    let etapaAtualOrdem = 999
    let etapaAtualGanha = false
    let etapaAtualPerdida = false
    if (etapaAtualId) {
      try {
        const at = $app.findRecordById('crm_etapas', etapaAtualId)
        etapaAtualOrdem = Number(at.get('ordem') || 999)
        etapaAtualGanha = at.getBool('eh_ganho')
        etapaAtualPerdida = at.getBool('eh_perdido')
      } catch (_) {}
    }

    let destino = null
    try {
      const etapas = $app.findRecordsByFilter('crm_etapas', 'id != ""', 'ordem', 100, 0)
      for (let i = 0; i < etapas.length; i++) {
        if (etapas[i].getString('nome').toLowerCase() === 'orçamento enviado') {
          destino = etapas[i]
          break
        }
      }
    } catch (_) {}

    let moveu = false
    if (
      destino &&
      !etapaAtualGanha &&
      !etapaAtualPerdida &&
      etapaAtualOrdem < Number(destino.get('ordem') || 0)
    ) {
      neg.set('etapa_id', destino.id)
      moveu = true
      try {
        const colI = $app.findCollectionByNameOrId('crm_interacoes')
        const inter = new Record(colI)
        inter.set('negociacao_id', neg.id)
        inter.set('tipo', 'etapa')
        inter.set(
          'texto',
          'Orçamento ' +
            numero +
            ' enviado — etapa movida automaticamente para ' +
            destino.getString('nome'),
        )
        inter.set('autor_id', e.auth.id)
        inter.set('autor_nome', e.auth.getString('name') || e.auth.email())
        inter.set('quando', new Date().toISOString())
        $app.save(inter)
      } catch (_) {}
    }

    neg.set('ultima_interacao', new Date().toISOString())
    try {
      $app.save(neg)
    } catch (err) {
      return e.json(400, { error: 'Não foi possível atualizar a negociação: ' + String(err) })
    }

    return e.json(200, {
      ok: true,
      proposta_numero: numero,
      etapa_movida: moveu,
      etapa_nome: destino ? destino.getString('nome') : '',
    })
  },
  $apis.requireAuth(),
)

/**
 * VENDA → (OP de fabricação + OS de instalação) OU (OS de serviço).
 *
 * Idempotente: pode ser chamada várias vezes sem duplicar OP nem OS.
 */
routerAdd(
  'POST',
  '/backend/v1/crm/venda-producao',
  (e) => {
    if (!e.auth?.id) return e.unauthorizedError('auth required')
    const body = e.requestInfo().body || {}
    const negociacaoId = String(body.negociacao_id || '')
    if (!negociacaoId) return e.json(400, { error: 'Informe a negociação.' })

    let neg = null
    try {
      neg = $app.findRecordById('crm_negociacoes', negociacaoId)
    } catch (_) {
      return e.json(404, { error: 'Negociação não encontrada.' })
    }

    const tipoCru = String(neg.getString('tipo_servico') || '').toLowerCase()
    const ehInstalacao = tipoCru === 'instalacao' || tipoCru === 'instalação'

    // ---------- utilidades de data ----------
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
    const hojeIso = isoDe(Date.now())

    // ---------- FERIADOS NACIONAIS ----------
    //
    // Só `nacional` bloqueia. Facultativo (Carnaval, Corpus Christi) é dia
    // útil para a Perferro: o comércio atende e o técnico vai.
    const feriados = {}
    try {
      const regs = $app.findRecordsByFilter('feriados', 'id != ""', 'data', 2000, 0)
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
      if (isNaN(ms)) ms = msDe(hojeIso)
      while (!ehUtil(ms)) ms = ms + 86400000
      return isoDe(ms)
    }
    const somarUteis = function (iso, dias) {
      let ms = msDe(iso)
      if (isNaN(ms)) ms = msDe(hojeIso)
      let restantes = dias
      while (restantes > 0) {
        ms = ms + 86400000
        if (ehUtil(ms)) restantes--
      }
      return isoDe(ms)
    }

    // ---------- tipo da negociação no vocabulário da fila ----------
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
        ? 'preventiva'
        : tipoCru === 'corretiva'
          ? 'corrective'
          : tipoCru === 'laudo'
            ? 'inspection'
            : 'preventiva'

    // ---------- OCUPAÇÃO DA AGENDA ----------
    //
    // Cada dia de cada técnico tem 2 meios-dias. Tudo que já está agendado
    // consome; instalação toma o dia e bloqueia o seguinte.
    const ocupacao = {}
    const bloqueados = {}
    try {
      const todas = $app.findRecordsByFilter(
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

        // Instalação reserva o dia seguinte.
        if (consome === 2 && (t === 'installation' || t === 'instalacao' || t === 'instalação')) {
          const proximo = somarUteis(dia, 1)
          bloqueados[tec + '|' + proximo] = true
        }
      }
    } catch (_) {}

    const tecnicoId = neg.getString('responsavel_id') || ''

    /**
     * Primeiro dia que comporta o serviço, a partir de uma data.
     *  instalacao → dia livre E o dia seguinte livre (reserva)
     *  preventiva → dia com 2 meios-dias livres
     *  corretiva/inspeção → dia com 1 meio-dia livre (cabem duas)
     *  peça → 0,5 (encaixa quase sempre)
     */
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
              // Consome o dia e bloqueia o seguinte.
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

    // ---------- quantidade e modelo, do orçamento ----------
    let quantidade = 1
    let modelo = ''
    const descricaoNeg = neg.getString('titulo')
    try {
      const propostas = $app.findRecordsByFilter(
        'crm_propostas',
        'negociacao_id = {:n}',
        'versao',
        1,
        0,
        { n: negociacaoId },
      )
      if (propostas.length) {
        const itens = propostas[0].get('itens')
        let lista = []
        if (Array.isArray(itens)) lista = itens
        else if (typeof itens === 'string' && itens) {
          try {
            lista = JSON.parse(itens)
          } catch (_) {}
        }
        let soma = 0
        for (let i = 0; i < lista.length; i++) {
          const it = lista[i] || {}
          soma += Number(it.quantidade || 0)
          if (!modelo) modelo = String(it.descricao || '').trim()
        }
        if (soma > 0) quantidade = Math.ceil(soma)
      }
    } catch (_) {}

    const clienteId = neg.getString('client_id')

    // ---------- equipamentos da negociação ----------
    const equipamentos = []
    try {
      const regs = $app.findRecordsByFilter(
        'crm_negociacao_equipamentos',
        'negociacao_id = {:n}',
        '',
        50,
        0,
        { n: negociacaoId },
      )
      for (let i = 0; i < regs.length; i++) {
        const eq = regs[i].getString('equipment_id')
        if (eq) equipamentos.push(eq)
      }
    } catch (_) {}

    // =======================================================================
    // INSTALAÇÃO: OP de fabricação + OS de instalação
    // =======================================================================
    if (ehInstalacao) {
      const ordemExistente = neg.getString('producao_ordem_id')
      const osExistente = neg.getString('os_instalacao_id')
      if (ordemExistente && osExistente) {
        return e.json(200, {
          ok: true,
          aplicavel: true,
          ja_existia: true,
          producao_ordem_id: ordemExistente,
          os_id: osExistente,
        })
      }

      // FILA DE OP
      let ultimoFim = ''
      try {
        const opsBling = $app.findRecordsByFilter('bling_ops', 'fim_real = ""', '', 500, 0)
        for (let i = 0; i < opsBling.length; i++) {
          const pf = opsBling[i].getString('prev_fim')
          if (pf && pf > ultimoFim) ultimoFim = pf
        }
      } catch (_) {}
      try {
        const opsRota = $app.findRecordsByFilter('producao_ordens', 'fim_real = ""', '', 500, 0)
        for (let i = 0; i < opsRota.length; i++) {
          const st = opsRota[i].getString('status')
          if (st === 'cancelada' || st === 'finalizada') continue
          const pf = opsRota[i].getString('prev_fim')
          if (pf && pf > ultimoFim) ultimoFim = pf
        }
      } catch (_) {}

      const dias = quantidade * 4
      const baseFab = ultimoFim && ultimoFim > hojeIso ? ultimoFim : hojeIso
      const inicioFabrica = proximoUtil(baseFab)
      const fimFabrica = somarUteis(inicioFabrica, dias - 1)

      let ordem = null
      if (ordemExistente) {
        try {
          ordem = $app.findRecordById('producao_ordens', ordemExistente)
        } catch (_) {}
      }
      if (!ordem) {
        try {
          const colP = $app.findCollectionByNameOrId('producao_ordens')
          ordem = new Record(colP)

          let maior = 0
          try {
            const todas = $app.findRecordsByFilter('producao_ordens', 'id != ""', '-id', 1000, 0)
            for (let i = 0; i < todas.length; i++) {
              const n = parseInt(String(todas[i].getString('numero')).replace(/\D/g, ''), 10)
              if (!isNaN(n) && n > maior) maior = n
            }
          } catch (_) {}

          ordem.set('numero', 'OP-' + String(maior + 1).padStart(4, '0'))
          ordem.set('origem', 'rota')
          ordem.set('status', 'aberta')
          ordem.set('modelo', modelo)
          ordem.set('descricao', descricaoNeg)
          ordem.set('observacoes', neg.getString('descricao'))
          ordem.set('responsavel', neg.getString('responsavel_id'))
          ordem.set('qtd', quantidade)
          ordem.set('dias', dias)
          ordem.set('prev_inicio', inicioFabrica)
          ordem.set('prev_fim', fimFabrica)
          ordem.set('criado_por_nome', e.auth.getString('name') || e.auth.email())
          ordem.set('negociacao_id', neg.id)
          if (clienteId) ordem.set('client_id', clienteId)
          ordem.set('origem_ref', 'negociacao:' + neg.id)
          $app.save(ordem)
        } catch (err) {
          return e.json(400, {
            error: 'Não foi possível criar a ordem de produção: ' + String(err),
          })
        }
      }

      // ---------- OS DE INSTALAÇÃO ----------
      let os = null
      if (osExistente) {
        try {
          os = $app.findRecordById('service_orders', osExistente)
        } catch (_) {}
      }
      let dataInstalacao = ''
      let diaReserva = ''
      if (!os) {
        try {
          // A instalação só pode acontecer depois do fim da fabricação e exige
          // o dia seguinte livre (regra do dono: "precisa do dia seguinte como
          // reserva").
          const escolhido = acharDia(proximoUtil(fimFabrica))
          dataInstalacao = escolhido.data
          diaReserva = escolhido.diaReserva

          const colOs = $app.findCollectionByNameOrId('service_orders')
          os = new Record(colOs)

          // Número gerado AQUI: `onRecordCreateRequest` não roda para gravação
          // feita por dentro de outro hook (armadilha de 08/12/2026).
          let numeroOs = ''
          try {
            const prefixoOs = 'OS-' + new Date().getFullYear() + '-'
            let maiorOs = 0
            const doAno = $app.findRecordsByFilter(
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
            numeroOs = prefixoOs + String(maiorOs + 1).padStart(4, '0')
          } catch (_) {
            numeroOs = 'OS-' + new Date().getFullYear() + '-' + String(Date.now()).slice(-4)
          }

          os.set('order_number', numeroOs)
          os.set('title', 'Instalação — ' + (modelo || descricaoNeg))
          if (clienteId) os.set('client_id', clienteId)
          os.set('scheduled_date', dataInstalacao)
          os.set('scheduled_time', '09:00')
          os.set('service_type', 'installation')
          os.set('status', 'open')
          os.set('priority', 'medium')
          os.set(
            'description',
            'Instalação do equipamento fabricado na OP ' +
              ordem.getString('numero') +
              '. Venda: ' +
              descricaoNeg +
              '.',
          )
          os.set('notes', neg.getString('descricao'))
          os.set('criado_por_nome', e.auth.getString('name') || e.auth.email())
          if (e.auth) os.set('criado_por', e.auth.id)
          if (equipamentos.length) os.set('equipment_ids', equipamentos)
          // Nasce aguardando produção: aparece na agenda, mas não é firme.
          os.set('aguarda_producao', true)
          $app.save(os)

          ordem.set('os_id', os.id)
          $app.save(ordem)
        } catch (err) {
          // Salva o vínculo da OP antes de responder o erro: sem isso a OP fica
          // órfã e a próxima tentativa criaria outra.
          try {
            neg.set('producao_ordem_id', ordem.id)
            neg.set('fluxo_em', new Date().toISOString())
            $app.save(neg)
          } catch (_) {}
          return e.json(400, {
            error:
              'A ordem de produção ' +
              ordem.getString('numero') +
              ' foi criada, mas a OS de instalação falhou: ' +
              String(err),
            producao_ordem_id: ordem.id,
          })
        }
      }

      neg.set('producao_ordem_id', ordem.id)
      if (os) neg.set('os_instalacao_id', os.id)
      neg.set('fluxo_em', new Date().toISOString())
      neg.set('ultima_interacao', new Date().toISOString())
      try {
        $app.save(neg)
      } catch (_) {}

      try {
        const colI = $app.findCollectionByNameOrId('crm_interacoes')
        const inter = new Record(colI)
        inter.set('negociacao_id', neg.id)
        inter.set('tipo', 'sistema')
        inter.set(
          'texto',
          'Venda de instalação: OP ' +
            ordem.getString('numero') +
            ' na fila de fabricação (' +
            inicioFabrica +
            ' a ' +
            fimFabrica +
            ', ' +
            String(dias) +
            ' dias úteis)' +
            (dataInstalacao
              ? ' · OS de instalação em ' +
                dataInstalacao +
                (diaReserva ? ' (reserva ' + diaReserva + ')' : '')
              : '') +
            '.',
        )
        inter.set('autor_id', e.auth.id)
        inter.set('autor_nome', e.auth.getString('name') || e.auth.email())
        inter.set('quando', new Date().toISOString())
        $app.save(inter)
      } catch (_) {}

      return e.json(200, {
        ok: true,
        aplicavel: true,
        tipo: 'instalacao',
        producao_ordem_id: ordem.id,
        producao_numero: ordem.getString('numero'),
        fabricacao_inicio: inicioFabrica,
        fabricacao_fim: fimFabrica,
        dias: dias,
        quantidade: quantidade,
        os_id: os ? os.id : '',
        os_numero: os ? os.getString('order_number') : '',
        instalacao_em: dataInstalacao,
        dia_reserva: diaReserva,
      })
    }

    // =======================================================================
    // SERVIÇO (preventiva / corretiva / laudo): SÓ a OS de serviço
    // =======================================================================
    const osServicoExistente = neg.getString('os_id')
    if (osServicoExistente) {
      try {
        $app.findRecordById('service_orders', osServicoExistente)
        return e.json(200, {
          ok: true,
          aplicavel: true,
          ja_existia: true,
          os_id: osServicoExistente,
        })
      } catch (_) {}
    }

    try {
      // Capacidade do dia, conforme o tipo (ver regras no topo).
      const escolhido = acharDia(hojeIso)

      const colOs = $app.findCollectionByNameOrId('service_orders')
      const os = new Record(colOs)

      let numeroOs = ''
      try {
        const prefixoOs = 'OS-' + new Date().getFullYear() + '-'
        let maiorOs = 0
        const doAno = $app.findRecordsByFilter(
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
        numeroOs = prefixoOs + String(maiorOs + 1).padStart(4, '0')
      } catch (_) {
        numeroOs = 'OS-' + new Date().getFullYear() + '-' + String(Date.now()).slice(-4)
      }

      const rotulo = {
        preventiva: 'Manutenção preventiva',
        corretiva: 'Manutenção corretiva',
        inspecao: 'Visita técnica',
        peca: 'Serviço',
      }
      // HORÁRIO: a corretiva ocupa meio dia. Duas no mesmo dia precisam pegar
      // horários diferentes — no teste de 08/12 as duas caíram às 13:00, o que
      // na prática é o mesmo compromisso duas vezes. Aqui o horário é o
      // primeiro período LIVRE do dia (manhã 08:00, tarde 13:00).
      let hora = '08:00'
      if (tipoFila === 'corretiva' || tipoFila === 'inspecao') {
        let manhaOcupada = false
        let tardeOcupada = false
        try {
          const noDia = $app.findRecordsByFilter(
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
      os.set('order_number', numeroOs)
      os.set('title', (rotulo[tipoFila] || 'Serviço') + ' — ' + descricaoNeg)
      if (clienteId) os.set('client_id', clienteId)
      os.set('scheduled_date', escolhido.data)
      os.set('scheduled_time', hora)
      os.set('service_type', tipoOs)
      os.set('status', 'open')
      os.set('priority', tipoFila === 'corretiva' ? 'high' : 'medium')
      os.set('description', 'Venda: ' + descricaoNeg + (modelo ? ' — ' + modelo : '') + '.')
      os.set('notes', neg.getString('descricao'))
      os.set('criado_por_nome', e.auth.getString('name') || e.auth.email())
      if (e.auth) os.set('criado_por', e.auth.id)
      if (equipamentos.length) os.set('equipment_ids', equipamentos)
      $app.save(os)

      neg.set('os_id', os.id)
      neg.set('fluxo_em', new Date().toISOString())
      neg.set('ultima_interacao', new Date().toISOString())
      try {
        $app.save(neg)
      } catch (_) {}

      try {
        const colI = $app.findCollectionByNameOrId('crm_interacoes')
        const inter = new Record(colI)
        inter.set('negociacao_id', neg.id)
        inter.set('tipo', 'os')
        inter.set(
          'texto',
          'Venda de serviço: OS ' +
            os.getString('order_number') +
            ' (' +
            (rotulo[tipoFila] || tipoFila) +
            ') agendada para ' +
            escolhido.data +
            ' na fila de OS.',
        )
        inter.set('autor_id', e.auth.id)
        inter.set('autor_nome', e.auth.getString('name') || e.auth.email())
        inter.set('quando', new Date().toISOString())
        $app.save(inter)
      } catch (_) {}

      return e.json(200, {
        ok: true,
        aplicavel: true,
        tipo: tipoFila,
        os_id: os.id,
        os_numero: os.getString('order_number'),
        os_data: escolhido.data,
        meios_dias: escolhido.meioDias,
      })
    } catch (err) {
      return e.json(400, { error: 'Não foi possível criar a OS de serviço: ' + String(err) })
    }
  },
  $apis.requireAuth(),
)

/** O que a tela da negociação precisa saber para mostrar o fluxo. */
routerAdd(
  'GET',
  '/backend/v1/crm/fluxo-estado',
  (e) => {
    if (!e.auth?.id) return e.unauthorizedError('auth required')
    const negociacaoId = e.request.url.query().get('negociacao_id') || ''
    if (!negociacaoId) return e.json(400, { error: 'Informe a negociação.' })

    let neg = null
    try {
      neg = $app.findRecordById('crm_negociacoes', negociacaoId)
    } catch (_) {
      return e.json(404, { error: 'Negociação não encontrada.' })
    }

    const saida = {
      orcamento: { numero: neg.getString('proposta_numero'), id: neg.getString('proposta_id') },
      producao: null,
      os: null,
    }

    const prodId = neg.getString('producao_ordem_id')
    if (prodId) {
      try {
        const p = $app.findRecordById('producao_ordens', prodId)
        saida.producao = {
          id: p.id,
          numero: p.getString('numero'),
          status: p.getString('status'),
          modelo: p.getString('modelo'),
          prev_inicio: p.getString('prev_inicio'),
          prev_fim: p.getString('prev_fim'),
          ini_real: p.getString('ini_real'),
          fim_real: p.getString('fim_real'),
          qtd: p.get('qtd') || 0,
          dias: p.get('dias') || 0,
        }
      } catch (_) {}
    }

    // A OS pode ser a de instalação (os_instalacao_id) ou a de serviço (os_id).
    const osId = neg.getString('os_instalacao_id') || neg.getString('os_id')
    if (osId) {
      try {
        const o = $app.findRecordById('service_orders', osId)
        saida.os = {
          id: o.id,
          numero: o.getString('order_number'),
          data: o.getString('scheduled_date'),
          hora: o.getString('scheduled_time'),
          status: o.getString('status'),
          tipo: o.getString('service_type'),
          aguarda_producao: o.getBool('aguarda_producao'),
        }
      } catch (_) {}
    }

    return e.json(200, saida)
  },
  $apis.requireAuth(),
)
