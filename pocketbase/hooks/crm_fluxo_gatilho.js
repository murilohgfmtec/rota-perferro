/// <reference path="../pb_data/types.d.ts" />

/**
 * GATILHOS DO FLUXO COMERCIAL (08/12/2026).
 *
 * PEDIDO DO DONO:
 *  1. "Ao criar uma negociação, se um orçamento for criado, ele automaticamente
 *      deve ir para o campo de orçamento enviado."
 *  2. "Ao entrar em venda finalizada, se for instalação, precisa abrir uma OP
 *      dentro do rota ... e abrir uma OS para instalação"
 *
 * POR QUE O GATILHO FICA AQUI E NÃO SÓ NA TELA
 * A tela do funil move a negociação pela rota `/crm/negociacoes/{id}/mover`, e
 * o assistente comercial também move (por ferramenta). Se a automação morasse
 * na tela, o assistente venderia sem gerar OP nem OS — e a instalação
 * simplesmente não existiria na agenda. Aqui vale para os dois caminhos.
 *
 * POR QUE `onRecordAfterUpdateSuccess`
 * É depois do commit: se a criação da OP falhar, a mudança de etapa não é
 * desfeita (ela já aconteceu e é legítima), e o erro fica no log em vez de
 * derrubar a resposta para o vendedor. Também é o único lugar seguro para
 * gravar OUTROS registros.
 *
 * ARMADILHAS DO JSVM RESPEITADAS
 *  - nada de função de topo: toda a lógica dentro do callback;
 *  - `e.next()` sempre, inclusive no erro (senão a cadeia de hooks trava);
 *  - nada de `while` de espera: o motor é uma thread só e a espera congela
 *    TODAS as requisições do sistema (foi o "sistema parou" de 08/12).
 */
onRecordAfterUpdateSuccess((e) => {
  try {
    const neg = e.record
    const tipo = String(neg.getString('tipo_servico') || '').toLowerCase()
    const ehInstalacao = tipo === 'instalacao' || tipo === 'instalação'

    // Sem cliente ou sem instalação, não há o que produzir.
    if (!ehInstalacao || !neg.getString('client_id')) {
      return
    }

    // ---------- já processada? ----------
    if (neg.getString('producao_ordem_id') && neg.getString('os_instalacao_id')) {
      return
    }

    // ---------- só quando a negociação ENTRA em ganho ----------
    //
    // A condição é o status/etapa ATUAIS, não a transição. Motivo: o vendedor
    // pode marcar como ganha pela tela (que grava status) ou o assistente pode
    // mover para a etapa de ganho (que também grava status). Exigir "mudou de
    // aberta para ganha" perderia o caso em que a negociação já nasceu ganha
    // por importação.
    if (neg.getString('status') !== 'ganha') {
      return
    }

    // ---------- o que já existe ----------
    let ordem = null
    const ordemId = neg.getString('producao_ordem_id')
    if (ordemId) {
      try {
        ordem = $app.findRecordById('producao_ordens', ordemId)
      } catch (_) {
        ordem = null
      }
    }
    let os = null
    const osId = neg.getString('os_instalacao_id')
    if (osId) {
      try {
        os = $app.findRecordById('service_orders', osId)
      } catch (_) {
        os = null
      }
    }
    if (ordem && os) return

    // ---------- utilidades de data em texto ISO ----------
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
    const ehUtil = function (ms) {
      const dow = new Date(ms).getUTCDay()
      return dow !== 0 && dow !== 6
    }
    const somarUteis = function (isoBase, dias) {
      let ms = msDe(isoBase)
      if (isNaN(ms)) ms = Date.now()
      let restantes = dias
      while (restantes > 0) {
        ms = ms + 86400000
        if (ehUtil(ms)) restantes--
      }
      return isoDe(ms)
    }
    const proximoUtil = function (iso) {
      let ms = msDe(iso)
      if (isNaN(ms)) return isoDe(Date.now())
      while (!ehUtil(ms)) ms = ms + 86400000
      return isoDe(ms)
    }

    const hoje = isoDe(Date.now())

    // ---------- quantidade e modelo, do orçamento ----------
    let quantidade = 1
    let modelo = ''
    let descricao = neg.getString('titulo')
    try {
      const propostas = $app.findRecordsByFilter(
        'crm_propostas',
        'negociacao_id = {:n}',
        'versao',
        1,
        0,
        { n: neg.id },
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

    const dias = quantidade * 4

    // ---------- FILA DE OP ----------
    let ultimoFim = ''
    try {
      const bling = $app.findRecordsByFilter('bling_ops', 'fim_real = ""', '', 500, 0)
      for (let i = 0; i < bling.length; i++) {
        const pf = bling[i].getString('prev_fim')
        if (pf && pf > ultimoFim) ultimoFim = pf
      }
    } catch (_) {}
    try {
      const rota = $app.findRecordsByFilter('producao_ordens', 'fim_real = ""', '', 500, 0)
      for (let i = 0; i < rota.length; i++) {
        const st = rota[i].getString('status')
        if (st === 'cancelada' || st === 'finalizada') continue
        const pf = rota[i].getString('prev_fim')
        if (pf && pf > ultimoFim) ultimoFim = pf
      }
    } catch (_) {}

    const inicioFabrica = proximoUtil(ultimoFim && ultimoFim > hoje ? ultimoFim : hoje)
    let msFab = msDe(inicioFabrica)
    let restantes = dias - 1
    while (restantes > 0) {
      msFab = msFab + 86400000
      if (ehUtil(msFab)) restantes--
    }
    const fimFabrica = isoDe(msFab)

    // ---------- cria a OP ----------
    if (!ordem) {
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
      ordem.set('descricao', descricao)
      ordem.set('observacoes', neg.getString('descricao'))
      ordem.set('responsavel', neg.getString('responsavel_id'))
      ordem.set('qtd', quantidade)
      ordem.set('dias', dias)
      ordem.set('prev_inicio', inicioFabrica)
      ordem.set('prev_fim', fimFabrica)
      ordem.set('criado_por_nome', 'Venda ' + neg.getString('titulo'))
      ordem.set('negociacao_id', neg.id)
      ordem.set('client_id', neg.getString('client_id'))
      ordem.set('origem_ref', 'negociacao:' + neg.id)
      $app.save(ordem)
    }

    // ---------- cria a OS de instalação, na fila de OS ----------
    let dataInstalacao = ''
    if (!os) {
      let dia = proximoUtil(fimFabrica)
      for (let tentativa = 0; tentativa < 60; tentativa++) {
        let ocupadas = 0
        try {
          const noDia = $app.findRecordsByFilter(
            'service_orders',
            'scheduled_date = {:d} && status != {:c}',
            '',
            10,
            0,
            { d: dia, c: 'canceled' },
          )
          ocupadas = noDia.length
        } catch (_) {}
        if (ocupadas < 2) break
        dia = somarUteis(dia, 1)
      }
      dataInstalacao = dia

      const colOs = $app.findCollectionByNameOrId('service_orders')
      os = new Record(colOs)
      os.set('order_number', '') // o hook de regras gera o sequencial
      os.set('title', 'Instalação — ' + (modelo || descricao || neg.getString('titulo')))
      os.set('client_id', neg.getString('client_id'))
      os.set('scheduled_date', dia)
      os.set('scheduled_time', '09:00')
      os.set('service_type', 'installation')
      os.set('status', 'open')
      os.set('priority', 'medium')
      os.set(
        'description',
        'Instalação do equipamento da OP ' +
          ordem.getString('numero') +
          '. Venda: ' +
          neg.getString('titulo') +
          '.',
      )
      os.set('notes', neg.getString('descricao'))
      os.set('criado_por_nome', 'Venda ' + neg.getString('titulo'))
      os.set('aguarda_producao', true)
      $app.save(os)

      ordem.set('os_id', os.id)
      $app.save(ordem)
    }

    // ---------- liga as pontas ----------
    neg.set('producao_ordem_id', ordem.id)
    if (os) neg.set('os_instalacao_id', os.id)
    neg.set('fluxo_em', new Date().toISOString())
    $app.save(neg)

    // ---------- histórico legível na negociação ----------
    try {
      const colI = $app.findCollectionByNameOrId('crm_interacoes')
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
          (dataInstalacao ? ' · OS de instalação em ' + dataInstalacao : '') +
          '.',
      )
      inter.set('autor_nome', 'Rota')
      inter.set('quando', new Date().toISOString())
      $app.save(inter)
    } catch (_) {}

    $app
      .logger()
      .info(
        'fluxo: venda de instalacao gerou producao',
        'negociacao',
        neg.id,
        'op',
        ordem.getString('numero'),
        'os',
        os ? os.getString('order_number') : '',
      )
  } catch (err) {
    // O erro fica registrado, mas NUNCA impede a mudança de etapa que o
    // vendedor já fez — e nunca trava a resposta.
    $app.logger().error('fluxo: falha ao gerar OP/OS da venda', 'erro', String(err))
  } finally {
    e.next()
  }
}, 'crm_negociacoes')
