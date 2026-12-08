/// <reference path="../pb_data/types.d.ts" />

/**
 * CRUD DAS ORDENS DE PRODUÇÃO DO ROTA (08/12/2026).
 *
 * PEDIDO DO DONO: "Na aba de Produção, quero também ter a possibilidade de
 * criar, editar ou apagar ordens de produção".
 *
 * POR QUE ROTA E NÃO A COLEÇÃO DIRETO
 * A coleção já tem regra de acesso (só admin) e o PocketBase aceitaria o CRUD
 * direto. Mas três coisas precisam acontecer no SERVIDOR, e a tela não é lugar
 * de garanti-las:
 *  1. NUMERAÇÃO — `OP-0001` sequencial pelo maior existente, nunca pela
 *     contagem (contagem colide quando há ordem apagada no meio).
 *  2. FILA — a data de início é calculada olhando o fim da última OP da fila,
 *     e o fim é `dias` dias ÚTEIS depois. Se a tela decidisse, duas pessoas
 *     criando ao mesmo tempo marcariam o mesmo período.
 *  3. ESTADO — a data real de início/fim é preenchida pelo status, não digitada
 *     (senão vira dado que ninguém mantém).
 *
 * A ROTA DE MÉDIA
 * `GET /producao/media` calcula o tempo médio de produção a partir dos dados
 * REAIS (OP de verdade com início e fim registrados), não de estimativa. É
 * recalculada a cada leitura — por isso "atualizada constantemente" sem cron.
 */
routerAdd(
  'POST',
  '/backend/v1/producao/ordem',
  (e) => {
    if (!e.auth?.id) return e.unauthorizedError('auth required')
    if (e.auth.getString('role') !== 'admin') {
      return e.forbiddenError('Apenas o administrador cria ordens de produção.')
    }

    const body = e.requestInfo().body || {}
    const modelo = String(body.modelo || '').trim()
    const descricao = String(body.descricao || '').trim()
    if (!modelo && !descricao) {
      return e.json(400, { error: 'Informe o modelo ou a descrição do que será produzido.' })
    }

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
      const p = String(iso || '').split('-')
      if (p.length !== 3) return NaN
      return Date.UTC(Number(p[0]), Number(p[1]) - 1, Number(p[2]))
    }
    const ehUtil = function (ms) {
      const dow = new Date(ms).getUTCDay()
      return dow !== 0 && dow !== 6
    }

    let quantidade = Math.max(1, Math.floor(Number(body.qtd || 1) || 1))
    // "4 dias para fabricar 1 equipamento" — o padrão do dono. Pode ser
    // sobrescrito quando alguém digitou os dias na mão (peça simples, por ex.).
    const diasPedido = Number(body.dias || 0)
    const dias = diasPedido > 0 ? Math.floor(diasPedido) : quantidade * 4

    // ---------- início: o pedido, ou o fim da fila ----------
    let inicio = String(body.prev_inicio || '').trim()
    if (!inicio) {
      let ultimoFim = ''
      try {
        const abertas = $app.findRecordsByFilter('producao_ordens', 'fim_real = ""', '', 500, 0)
        for (let i = 0; i < abertas.length; i++) {
          const st = abertas[i].getString('status')
          if (st === 'cancelada' || st === 'finalizada') continue
          const pf = abertas[i].getString('prev_fim')
          if (pf && pf > ultimoFim) ultimoFim = pf
        }
      } catch (_) {}
      const hoje = isoDe(Date.now())
      inicio = ultimoFim && ultimoFim > hoje ? ultimoFim : hoje
    }

    // Primeiro dia útil a partir do início.
    let msIni = msDe(inicio)
    if (isNaN(msIni)) msIni = msDe(isoDe(Date.now()))
    while (!ehUtil(msIni)) msIni = msIni + 86400000
    inicio = isoDe(msIni)

    // Fim: (dias - 1) dias úteis depois do início.
    let msFim = msIni
    let restantes = dias - 1
    while (restantes > 0) {
      msFim = msFim + 86400000
      if (ehUtil(msFim)) restantes--
    }
    const fim = isoDe(msFim)

    try {
      const col = $app.findCollectionByNameOrId('producao_ordens')
      const rec = new Record(col)

      let maior = 0
      try {
        const todas = $app.findRecordsByFilter('producao_ordens', 'id != ""', '-id', 1000, 0)
        for (let i = 0; i < todas.length; i++) {
          const n = parseInt(String(todas[i].getString('numero')).replace(/\D/g, ''), 10)
          if (!isNaN(n) && n > maior) maior = n
        }
      } catch (_) {}

      rec.set('numero', 'OP-' + String(maior + 1).padStart(4, '0'))
      rec.set('origem', 'rota')
      rec.set('status', 'aberta')
      rec.set('modelo', modelo)
      rec.set('descricao', descricao)
      rec.set('observacoes', String(body.observacoes || ''))
      rec.set('responsavel', String(body.responsavel || ''))
      rec.set('qtd', quantidade)
      rec.set('dias', dias)
      rec.set('prev_inicio', inicio)
      rec.set('prev_fim', fim)
      rec.set('criado_por_nome', e.auth.getString('name') || e.auth.email())
      if (body.client_id) rec.set('client_id', String(body.client_id))
      if (body.negociacao_id) rec.set('negociacao_id', String(body.negociacao_id))
      $app.save(rec)

      return e.json(200, {
        ok: true,
        ordem: {
          id: rec.id,
          numero: rec.getString('numero'),
          prev_inicio: inicio,
          prev_fim: fim,
          dias: dias,
          qtd: quantidade,
        },
      })
    } catch (err) {
      return e.json(400, { error: 'Não foi possível criar a ordem: ' + String(err) })
    }
  },
  $apis.requireAuth(),
)

routerAdd(
  'PATCH',
  '/backend/v1/producao/ordem/{id}',
  (e) => {
    if (!e.auth?.id) return e.unauthorizedError('auth required')
    if (e.auth.getString('role') !== 'admin') {
      return e.forbiddenError('Apenas o administrador altera ordens de produção.')
    }

    const id = e.request.pathValue('id')
    let rec = null
    try {
      rec = $app.findRecordById('producao_ordens', id)
    } catch (_) {
      return e.json(404, { error: 'Ordem de produção não encontrada.' })
    }

    const body = e.requestInfo().body || {}
    const hoje = new Date().toISOString().slice(0, 10)

    if (body.modelo !== undefined) rec.set('modelo', String(body.modelo || '').trim())
    if (body.descricao !== undefined) rec.set('descricao', String(body.descricao || '').trim())
    if (body.observacoes !== undefined) rec.set('observacoes', String(body.observacoes || ''))
    if (body.responsavel !== undefined) rec.set('responsavel', String(body.responsavel || ''))
    if (body.qtd !== undefined) rec.set('qtd', Math.max(1, Math.floor(Number(body.qtd) || 1)))
    if (body.dias !== undefined) rec.set('dias', Math.max(1, Math.floor(Number(body.dias) || 1)))
    if (body.prev_inicio !== undefined) rec.set('prev_inicio', String(body.prev_inicio || ''))
    if (body.prev_fim !== undefined) rec.set('prev_fim', String(body.prev_fim || ''))

    if (body.status !== undefined) {
      const novo = String(body.status || '')
      const permitidos = ['aberta', 'em_producao', 'finalizada', 'cancelada']
      if (permitidos.indexOf(novo) < 0) {
        return e.json(400, { error: 'Situação inválida: ' + novo })
      }
      const anterior = rec.getString('status')
      rec.set('status', novo)

      // As datas reais seguem o status: é o que dá sentido à média de produção
      // (sem isso, a média sairia do que alguém lembrasse de digitar).
      if (novo === 'em_producao' && !rec.getString('ini_real')) rec.set('ini_real', hoje)
      if (novo === 'finalizada') {
        if (!rec.getString('ini_real')) rec.set('ini_real', hoje)
        if (!rec.getString('fim_real')) rec.set('fim_real', hoje)
      }
      // Voltar para aberta limpa o início real; voltar de finalizada limpa o fim.
      if (novo === 'aberta') {
        rec.set('ini_real', '')
        rec.set('fim_real', '')
      }
      if (novo !== 'finalizada' && anterior === 'finalizada') rec.set('fim_real', '')
    }

    try {
      $app.save(rec)
      return e.json(200, { ok: true, status: rec.getString('status') })
    } catch (err) {
      return e.json(400, { error: 'Não foi possível salvar: ' + String(err) })
    }
  },
  $apis.requireAuth(),
)

routerAdd(
  'DELETE',
  '/backend/v1/producao/ordem/{id}',
  (e) => {
    if (!e.auth?.id) return e.unauthorizedError('auth required')
    if (e.auth.getString('role') !== 'admin') {
      return e.forbiddenError('Apenas o administrador apaga ordens de produção.')
    }
    const id = e.request.pathValue('id')
    try {
      const rec = $app.findRecordById('producao_ordens', id)
      // Não cascateia: se a OP já virou OS de instalação, apagar deixaria a OS
      // apontando para o nada. Aqui a decisão é explícita.
      const osId = rec.getString('os_id')
      if (osId) {
        let osExiste = false
        try {
          $app.findRecordById('service_orders', osId)
          osExiste = true
        } catch (_) {}
        if (osExiste) {
          return e.json(400, {
            error:
              'Esta OP gerou a OS de instalação ' +
              osId +
              '. Cancele a OP em vez de apagá-la, para a OS não ficar órfã.',
            tem_os: true,
          })
        }
      }
      $app.delete(rec)
      return e.json(200, { ok: true })
    } catch (err) {
      return e.json(400, { error: 'Não foi possível apagar: ' + String(err) })
    }
  },
  $apis.requireAuth(),
)

/**
 * TEMPO MÉDIO DE PRODUÇÃO — calculado na hora, sempre atualizado.
 *
 * O dono pediu "um contador para mostrar o tempo médio de produção, quero que
 * esse cálculo fique atualizado constantemente".
 *
 * Como é conta sobre registros que já existem, não há o que agendar: cada
 * leitura recalcula. O painel busca ao abrir e a cada 2 minutos enquanto aberto.
 *
 * TRÊS FONTES, MEDIDAS SEPARADAMENTE (misturar esconde o problema)
 *  - `rota`:   OP com `ini_real` e `fim_real` preenchidos (as que o Rota criou)
 *  - `bling`:  OP do espelho com dataInicio e dataFim
 *  - ambos entram no número principal, e a tela mostra os dois
 *
 * A conta é em DIAS CORRIDOS entre início e fim — é como o dono mede ("saiu em
 * 2 dias"). Dias úteis ficam para a previsão; para medir o que aconteceu, o
 * relógio de parede é o certo.
 */
routerAdd(
  'GET',
  '/backend/v1/producao/media',
  (e) => {
    if (!e.auth?.id) return e.unauthorizedError('auth required')
    if (e.auth.getString('role') !== 'admin') {
      return e.forbiddenError('Apenas o administrador vê os indicadores de produção.')
    }

    const msDe = function (iso) {
      const p = String(iso || '')
        .slice(0, 10)
        .split('-')
      if (p.length !== 3) return NaN
      return Date.UTC(Number(p[0]), Number(p[1]) - 1, Number(p[2]))
    }

    const duracoes = []
    const porResponsavel = {}
    let abertasAtrasadas = 0
    const hoje = new Date().toISOString().slice(0, 10)
    let somaRota = 0
    let qtdRota = 0
    let somaBling = 0
    let qtdBling = 0
    const meses = {}

    // ---------- OP do Rota ----------
    try {
      const ops = $app.findRecordsByFilter('producao_ordens', 'id != ""', '-id', 1000, 0)
      for (let i = 0; i < ops.length; i++) {
        const o = ops[i]
        if (o.getString('status') === 'cancelada') continue
        const ini = o.getString('ini_real')
        const fim = o.getString('fim_real')
        if (ini && fim) {
          const d = (msDe(fim) - msDe(ini)) / 86400000
          if (!isNaN(d) && d >= 0) {
            duracoes.push(d)
            somaRota += d
            qtdRota++
            const resp = o.getString('responsavel') || 'sem responsável'
            if (!porResponsavel[resp]) porResponsavel[resp] = { soma: 0, qtd: 0 }
            porResponsavel[resp].soma += d
            porResponsavel[resp].qtd++
            const mes = String(fim).slice(0, 7)
            if (!meses[mes]) meses[mes] = { soma: 0, qtd: 0 }
            meses[mes].soma += d
            meses[mes].qtd++
          }
        } else if (o.getString('status') === 'aberta' || o.getString('status') === 'em_producao') {
          const pf = o.getString('prev_fim')
          if (pf && pf < hoje) abertasAtrasadas++
        }
      }
    } catch (_) {}

    // ---------- espelho do Bling ----------
    try {
      const ops = $app.findRecordsByFilter('bling_ops', 'id != ""', '-id', 1000, 0)
      for (let i = 0; i < ops.length; i++) {
        const o = ops[i]
        const ini = o.getString('ini_real')
        const fim = o.getString('fim_real')
        if (ini && fim) {
          const d = (msDe(fim) - msDe(ini)) / 86400000
          if (!isNaN(d) && d >= 0) {
            duracoes.push(d)
            somaBling += d
            qtdBling++
            const resp = o.getString('responsavel') || 'sem responsável'
            if (!porResponsavel[resp]) porResponsavel[resp] = { soma: 0, qtd: 0 }
            porResponsavel[resp].soma += d
            porResponsavel[resp].qtd++
            const mes = String(fim).slice(0, 7)
            if (!meses[mes]) meses[mes] = { soma: 0, qtd: 0 }
            meses[mes].soma += d
            meses[mes].qtd++
          }
        } else {
          const sit = String(o.getString('situacao')).toLowerCase()
          if (sit.indexOf('finaliz') < 0 && sit.indexOf('cancel') < 0) {
            const pf = o.getString('prev_fim')
            if (pf && pf < hoje) abertasAtrasadas++
          }
        }
      }
    } catch (_) {}

    const media = duracoes.length
      ? duracoes.reduce(function (a, b) {
          return a + b
        }, 0) / duracoes.length
      : null

    // Mediana: com 3 ordens, uma de 19 dias distorce a média. A mediana mostra
    // o dia a dia real, e é o número que o dono reconhece ("normalmente 2 dias").
    let mediana = null
    if (duracoes.length) {
      const ord = duracoes.slice().sort(function (a, b) {
        return a - b
      })
      const meio = Math.floor(ord.length / 2)
      mediana = ord.length % 2 === 0 ? (ord[meio - 1] + ord[meio]) / 2 : ord[meio]
    }

    const responsaveis = []
    for (const k in porResponsavel) {
      responsaveis.push({
        nome: k,
        media: porResponsavel[k].soma / porResponsavel[k].qtd,
        qtd: porResponsavel[k].qtd,
      })
    }
    responsaveis.sort(function (a, b) {
      return b.qtd - a.qtd
    })

    const serie = []
    const nomesMeses = Object.keys(meses).sort()
    for (let i = 0; i < nomesMeses.length; i++) {
      const m = nomesMeses[i]
      serie.push({ mes: m, media: meses[m].soma / meses[m].qtd, qtd: meses[m].qtd })
    }

    return e.json(200, {
      ok: true,
      amostra: duracoes.length,
      media_dias: media === null ? null : Math.round(media * 10) / 10,
      mediana_dias: mediana === null ? null : Math.round(mediana * 10) / 10,
      rota: {
        amostra: qtdRota,
        media_dias: qtdRota ? Math.round((somaRota / qtdRota) * 10) / 10 : null,
      },
      bling: {
        amostra: qtdBling,
        media_dias: qtdBling ? Math.round((somaBling / qtdBling) * 10) / 10 : null,
      },
      abertas_atrasadas: abertasAtrasadas,
      por_responsavel: responsaveis.slice(0, 8),
      por_mes: serie,
      calculado_em: new Date().toISOString(),
    })
  },
  $apis.requireAuth(),
)
