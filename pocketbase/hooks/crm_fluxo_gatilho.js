/// <reference path="../pb_data/types.d.ts" />

/**
 * GATILHO AUTOMÁTICO DO FLUXO COMERCIAL (08/12/2026).
 *
 * PEDIDO DO DONO: "Ao entrar em venda finalizada, se for instalação, precisa
 * abrir uma OP dentro do rota para fabricação desse equipamento, com as
 * informações contidas na negociação. E abrir uma OS para instalação desse
 * equipamento considerando 4 dias para fabricar 1 equipamento, e respeitando as
 * filas de OS ... Essas ordens de produção também precisam seguir a fila de OP"
 *
 * POR QUE AQUI E NÃO SÓ NA TELA
 * A tela do funil move a negociação pela rota `/crm/negociacoes/{id}/mover`, e
 * o assistente comercial também move (por ferramenta). Se a automação morasse
 * na tela, o assistente venderia sem gerar OP nem OS — e a instalação
 * simplesmente não existiria na agenda. Aqui vale para os dois caminhos.
 *
 * POR QUE `onRecordAfterUpdateSuccess`
 * É depois do commit: se a criação da OP falhar, a mudança de etapa não é
 * desfeita (ela já aconteceu e é legítima), e o erro fica no log em vez de
 * derrubar a resposta para o vendedor.
 *
 * DUAS ARMADILHAS QUE EU ENCONTREI AQUI (08/12/2026)
 *  1. NÚMERO DA OS: `onRecordCreateRequest` (o hook que gera o sequencial) só
 *     roda quando a criação chega por REQUISIÇÃO HTTP. A OS criada por dentro
 *     deste hook (`$app.save`) passa por fora dele — o campo obrigatório ficava
 *     vazio e a criação caía com "order_number: cannot be blank". Por isso o
 *     número é gerado aqui na mão, com a mesma regra (maior do ano + 1).
 *  2. NADA DE ESPERA: o motor roda os hooks numa thread só; um laço `while` de
 *     espera congela TODAS as requisições do sistema. Aqui só há conta de data
 *     e gravação.
 */
onRecordAfterUpdateSuccess((e) => {
  try {
    const neg = e.record
    const tipo = String(neg.getString('tipo_servico') || '').toLowerCase()
    const ehInstalacao = tipo === 'instalacao' || tipo === 'instalação'

    if (!ehInstalacao || !neg.getString('client_id')) return
    if (neg.getString('producao_ordem_id') && neg.getString('os_instalacao_id')) return
    if (neg.getString('status') !== 'ganha') return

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

    // ---------- datas em texto ISO (comparar texto ordena como data) ----------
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
    const descricao = neg.getString('titulo')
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

    // ---------- FILA DE OP: começa onde a última ainda ativa termina ----------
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
      // O dia da instalação é o primeiro dia útil depois do fim da fabricação
      // com menos de 2 OS. Sábado e domingo ficam de fora.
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

      // Número da OS gerado AQUI — o hook `onRecordCreateRequest` não roda
      // para gravação feita por dentro de outro hook (ver comentário do topo).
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
    // Registra, mas NUNCA impede a mudança de etapa que o vendedor já fez.
    $app.logger().error('fluxo: falha ao gerar OP/OS da venda', 'erro', String(err))
  } finally {
    e.next()
  }
}, 'crm_negociacoes')
