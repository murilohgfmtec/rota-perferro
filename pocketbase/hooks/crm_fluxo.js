/// <reference path="../pb_data/types.d.ts" />

/**
 * MOTOR DAS INTERLIGAÇÕES DO ROTA (08/12/2026).
 *
 * TRÊS LIGAÇÕES PEDIDAS PELO DONO, cada uma numa rota própria:
 *
 *  1. POST /backend/v1/crm/orcamento-enviado
 *     "Ao criar uma negociação, se um orçamento for criado, ele automaticamente
 *      deve ir para o campo de orçamento enviado."
 *     → grava o número do orçamento na negociação e move a etapa para
 *       "Orçamento enviado" (se ela ainda estiver antes disso).
 *
 *  2. POST /backend/v1/crm/venda-producao
 *     "Ao entrar em venda finalizada, se for instalação, precisa abrir uma OP
 *      ... com as informações contidas na negociação. E abrir uma OS para
 *      instalação desse equipamento considerando 4 dias para fabricar 1
 *      equipamento, e respeitando as filas de OS ... Essas ordens de produção
 *      também precisam seguir a fila de OP para agendamento"
 *     → cria a OP no fim da fila de fabricação (4 dias por equipamento), cria a
 *       OS de instalação no primeiro dia livre depois do fim da OP, e liga as
 *       três pontas (negociação ↔ OP ↔ OS).
 *
 *  3. GET /backend/v1/crm/fluxo-estado
 *     o que a tela da negociação mostra: se já tem orçamento, OP e OS.
 *
 * PRINCÍPIOS APLICADOS (aprendidos errando neste projeto)
 * - NÃO espera, NÃO bloqueia: hook que gira `while` congela o sistema inteiro
 *   (foi o "o sistema parou" de 08/12). Aqui tudo é uma consulta e uma gravação.
 * - IDEMPOTENTE: pode ser chamada duas vezes sem criar OP nem OS duplicada —
 *   a tela pode repetir a chamada sem medo.
 * - A FILA É SERVIDA, NÃO CLIENTE: as datas de início e fim são calculadas no
 *   servidor olhando o que já existe. A tela não decide data de fábrica.
 * - NADA É SOBRESCRITO EM SILÊNCIO: se a OP ou a OS já existirem, devolve o que
 *   existe em vez de criar outra.
 */

/** Sábado e domingo não são dia de fábrica, mas SÃO dia de agenda de serviço. */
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
      // Sem id, tenta achar o orçamento da negociação.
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

    // O orçamento passa a "enviada" — é o estado que o documento tem quando sai
    // para o cliente. Se já estava aceito/recusado, não volta atrás.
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

    // ---------- move a etapa para "Orçamento enviado" ----------
    //
    // Só AVANÇA, nunca retrocede: uma negociação que já está em "Negociação" ou
    // "Fechamento" não volta para "Orçamento enviado" só porque o orçamento foi
    // salvo de novo.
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
 * VENDA → OP DE FABRICAÇÃO → OS DE INSTALAÇÃO.
 *
 * REGRAS DO DONO, uma por uma:
 *  - "se for instalação" — só `tipo_servico = 'instalacao'` dispara. Preventiva,
 *    corretiva e laudo não fabricam nada.
 *  - "abrir uma OP ... com as informações contidas na negociação" — modelo,
 *    descrição, cliente, quantidade e observações vêm de lá.
 *  - "considerando 4 dias para fabricar 1 equipamento" — 4 dias por unidade,
 *    contando só dia útil (sábado e domingo não são dia de fábrica).
 *  - "essas ordens de produção também precisam seguir a fila de OP" — a OP não
 *    começa hoje se outra termina depois; começa no primeiro dia útil livre
 *    depois do fim da última OP da fila.
 *  - "respeitando as filas de OS" — a instalação vai para o primeiro dia com
 *    vaga depois do fim da fabricação, e não para o dia em que a fábrica
 *    entrega se a agenda já estiver tomada.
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

    const tipo = String(neg.getString('tipo_servico') || '').toLowerCase()
    const ehInstalacao = tipo === 'instalacao' || tipo === 'instalação'

    // Já processada? Devolve o que existe — a tela pode chamar de novo.
    const ordemExistente = neg.getString('producao_ordem_id')
    const osExistente = neg.getString('os_instalacao_id')
    if (!ehInstalacao) {
      return e.json(200, {
        ok: true,
        aplicavel: false,
        motivo: 'A negociação não é de instalação (tipo: ' + (tipo || 'não informado') + ').',
      })
    }
    if (ordemExistente && osExistente) {
      return e.json(200, {
        ok: true,
        aplicavel: true,
        ja_existia: true,
        producao_ordem_id: ordemExistente,
        os_id: osExistente,
      })
    }

    // ---------- utilidades de data (sem depender de fuso do servidor) ----------
    //
    // Data como TEXTO 'YYYY-MM-DD', que é o formato usado no projeto inteiro.
    // Comparar texto ISO ordena igual a comparar data — e evita o clássico
    // "voltou um dia" de `new Date()` com fuso.
    const isoDe = function (ms) {
      const d = new Date(ms)
      const y = d.getUTCFullYear()
      const m = String(d.getUTCMonth() + 1).padStart(2, '0')
      const dia = String(d.getUTCDate()).padStart(2, '0')
      return y + '-' + m + '-' + dia
    }
    const msDe = function (iso) {
      const p = String(iso || '').split('-')
      if (p.length !== 3) return NaN
      return Date.UTC(Number(p[0]), Number(p[1]) - 1, Number(p[2]))
    }
    const ehUtil = function (ms) {
      const dow = new Date(ms).getUTCDay() // 0 = domingo, 6 = sábado
      return dow !== 0 && dow !== 6
    }
    /** Soma N dias ÚTEIS a partir de uma data (a partir do dia seguinte). */
    const somarUteis = function (isoBase, dias) {
      let ms = msDe(isoBase)
      if (isNaN(ms))
        ms = Date.UTC(
          new Date().getUTCFullYear(),
          new Date().getUTCMonth(),
          new Date().getUTCDate(),
        )
      let restantes = dias
      while (restantes > 0) {
        ms = ms + 86400000
        if (ehUtil(ms)) restantes--
      }
      return isoDe(ms)
    }
    /** Primeiro dia útil >= iso. */
    const proximoUtil = function (iso) {
      let ms = msDe(iso)
      if (isNaN(ms)) return isoDe(Date.now())
      while (!ehUtil(ms)) ms = ms + 86400000
      return isoDe(ms)
    }
    const hojeIso = isoDe(Date.now())

    // ---------- fila de fabricação ----------
    //
    // Fim mais distante entre as OP que ainda não terminaram (espelho do Bling
    // + as do Rota). É desse ponto que a nova OP começa.
    let ultimoFimProducao = ''
    try {
      const opsBling = $app.findRecordsByFilter('bling_ops', 'fim_real = ""', '', 500, 0)
      for (let i = 0; i < opsBling.length; i++) {
        const pf = opsBling[i].getString('prev_fim')
        if (pf && pf > ultimoFimProducao) ultimoFimProducao = pf
      }
    } catch (_) {}
    try {
      const opsRota = $app.findRecordsByFilter('producao_ordens', 'fim_real = ""', '', 500, 0)
      for (let i = 0; i < opsRota.length; i++) {
        const st = opsRota[i].getString('status')
        if (st === 'cancelada' || st === 'finalizada') continue
        const pf = opsRota[i].getString('prev_fim')
        if (pf && pf > ultimoFimProducao) ultimoFimProducao = pf
      }
    } catch (_) {}

    const inicioFabrica = proximoUtil(
      ultimoFimProducao && ultimoFimProducao > hojeIso ? ultimoFimProducao : hojeIso,
    )

    // ---------- quantidade ----------
    //
    // A quantidade vem dos itens do orçamento quando ela existe; sem orçamento,
    // é 1 (uma instalação = um equipamento, salvo indicação em contrário).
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

    const dias = quantidade * 4
    // A fábrica começa no dia útil calculado e leva `dias` dias ÚTEIS. O fim é o
    // último dia de trabalho, não o dia seguinte.
    let fimFabrica = inicioFabrica
    if (dias > 0) {
      let ms = msDe(inicioFabrica)
      let restantes = dias - 1 // o primeiro dia já conta como dia 1
      while (restantes > 0) {
        ms = ms + 86400000
        if (ehUtil(ms)) restantes--
      }
      fimFabrica = isoDe(ms)
    }

    const clienteId = neg.getString('client_id')

    // ---------- cria a OP (se ainda não existir) ----------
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

        // Número sequencial próprio, pelo MAIOR existente (não pela contagem:
        // contar erra quando há ordem apagada no meio).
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
        ordem.set('criado_por_nome', e.auth.getString('name') || e.auth.email())
        ordem.set('negociacao_id', neg.id)
        if (clienteId) ordem.set('client_id', clienteId)
        ordem.set('origem_ref', 'negociacao:' + neg.id)
        $app.save(ordem)
      } catch (err) {
        return e.json(400, { error: 'Não foi possível criar a ordem de produção: ' + String(err) })
      }
    }

    // ---------- cria a OS de instalação (fila de OS) ----------
    let os = null
    if (osExistente) {
      try {
        os = $app.findRecordById('service_orders', osExistente)
      } catch (_) {}
    }
    let dataInstalacao = ''
    if (!os) {
      try {
        /**
         * FILA DE OS: o dia da instalação é o primeiro dia com vaga depois do
         * fim da fabricação. "Vaga" aqui é o dia que já tem menos de 2 OS — o
         * mesmo critério que o projeto usa para considerar um dia ocupado
         * (o dono liberou mais de uma OS por dia, mas duas já é agenda cheia).
         * Sábado e domingo ficam de fora: não se instala no fim de semana.
         */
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
        // NÚMERO DA OS GERADO AQUI, não pelo hook de regras.
        //
        // ACHADO NO TESTE DO PREVIEW (08/12/2026): `onRecordCreateRequest` só
        // roda quando a criação chega por REQUISIÇÃO HTTP. A OS criada por
        // dentro deste hook (`$app.save`) passa por fora dele — o campo
        // obrigatório ficava vazio e a criação caía com "order_number: cannot
        // be blank". Resultado: a OP era criada e a OS não, deixando o fluxo
        // pela metade. Aqui o número é gerado na mão, com a mesma regra.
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
        if (clienteId) os.set('client_id', clienteId)
        os.set('scheduled_date', dia)
        os.set('scheduled_time', '09:00')
        os.set('service_type', 'installation')
        os.set('status', 'open')
        os.set('priority', 'medium')
        os.set(
          'description',
          'Instalação do equipamento fabricado na OP ' +
            ordem.getString('numero') +
            '. Venda: ' +
            neg.getString('titulo') +
            '.',
        )
        os.set('notes', neg.getString('descricao'))
        os.set('criado_por_nome', e.auth.getString('name') || e.auth.email())
        if (e.auth) os.set('criado_por', e.auth.id)
        // Nasce "aguardando produção": aparece na agenda, mas não é compromisso
        // firme até a fábrica entregar.
        os.set('aguarda_producao', true)
        $app.save(os)

        // A OP aponta para a OS que ela vai atender.
        ordem.set('os_id', os.id)
        $app.save(ordem)
      } catch (err) {
        // Salva o vínculo da OP ANTES de responder o erro: sem isso a OP fica
        // órfã (criada, mas sem nenhuma negociação apontando para ela) e a
        // próxima tentativa criaria OUTRA OP.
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

    // ---------- liga as pontas na negociação ----------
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
          ' dias úteis para ' +
          String(quantidade) +
          ' equipamento(s))' +
          (dataInstalacao ? ' e OS de instalação agendada para ' + dataInstalacao + '.' : '.'),
      )
      inter.set('autor_id', e.auth.id)
      inter.set('autor_nome', e.auth.getString('name') || e.auth.email())
      inter.set('quando', new Date().toISOString())
      $app.save(inter)
    } catch (_) {}

    return e.json(200, {
      ok: true,
      aplicavel: true,
      producao_ordem_id: ordem.id,
      producao_numero: ordem.getString('numero'),
      fabricacao_inicio: inicioFabrica,
      fabricacao_fim: fimFabrica,
      dias: dias,
      quantidade: quantidade,
      os_id: os ? os.id : '',
      os_numero: os ? os.getString('order_number') : '',
      instalacao_em: dataInstalacao,
    })
  },
  $apis.requireAuth(),
)

/**
 * O que a tela da negociação precisa saber para mostrar o flow.
 */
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

    const osId = neg.getString('os_instalacao_id')
    if (osId) {
      try {
        const o = $app.findRecordById('service_orders', osId)
        saida.os = {
          id: o.id,
          numero: o.getString('order_number'),
          data: o.getString('scheduled_date'),
          hora: o.getString('scheduled_time'),
          status: o.getString('status'),
          aguarda_producao: o.getBool('aguarda_producao'),
        }
      } catch (_) {}
    }

    return e.json(200, saida)
  },
  $apis.requireAuth(),
)
