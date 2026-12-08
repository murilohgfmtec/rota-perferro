/// <reference path="../pb_data/types.d.ts" />

/**
 * LEITURA DAS ORDENS DE PRODUÇÃO (07/12/2026 · unificada em 08/12/2026).
 *
 * PEDIDO DO DONO: painel de OP no calendário, junto das OS e das atividades
 * comerciais, com abertas / em execução (com o responsável) / finalizadas, só
 * para administrador. Depois: "mais informações sobre a OP, como o modelo,
 * descrição e observações" e "criar, editar ou apagar ordens de produção".
 *
 * DUAS ORIGENS, UM PAINEL (08/12/2026)
 *  - `bling_ops`      → espelho do Bling (só leitura; a sincronização manda)
 *  - `producao_ordens`→ OP criadas no Rota (manual ou pela venda de instalação)
 * Aqui as duas são convertidas para o MESMO formato e ordenadas juntas pela
 * data. O painel não precisa saber de onde veio; ele mostra a fábrica inteira.
 *
 * `origem` vai em cada item para a tela poder marcar o que veio do Bling e o que
 * nasceu aqui — e só oferecer editar/apagar nas do Rota (o espelho é do Bling;
 * editar aqui seria mentira, porque a próxima sincronização sobrescreve).
 *
 * ESTA ROTA NÃO FALA COM O BLING. Lê só o banco: responde em milissegundos e
 * continua de pé com o Bling fora do ar — que é justamente quando alguém quer
 * olhar a produção.
 */
routerAdd(
  'GET',
  '/backend/v1/producao/ops',
  (e) => {
    if (!e.auth?.id) return e.unauthorizedError('auth required')
    if (e.auth.getString('role') !== 'admin') {
      return e.forbiddenError('Apenas o administrador vê as ordens de produção.')
    }

    const q = e.request.url.query()
    const de = q.get('de') || ''
    const ate = q.get('ate') || ''

    const limpaData = function (v) {
      const s = String(v || '')
      if (s.length < 10) return ''
      if (s.indexOf('0000') === 0) return ''
      return s.slice(0, 10)
    }

    const ops = []
    let abertas = 0
    let execucao = 0
    let finalizadas = 0
    let pausadas = 0
    let canceladas = 0
    let maisAntiga = ''
    let maisNova = ''

    const dentroDoPeriodo = function (datas) {
      if (!de || !ate) return true
      for (let k = 0; k < datas.length; k++) {
        if (datas[k] && datas[k] >= de && datas[k] <= ate) return true
      }
      return false
    }

    // Traduz a situação crua do Bling para os grupos do painel. `indexOf` em
    // minúsculo, sem regex acentuada — o JSVM não lida bem com acento em classe.
    const grupoBling = function (situacao, iniReal, fimReal) {
      const s = String(situacao || '').toLowerCase()
      if (fimReal) return 'finalizada'
      if (s.indexOf('cancel') >= 0) return 'cancelada'
      if (s.indexOf('finaliz') >= 0) return 'finalizada'
      if (s.indexOf('paus') >= 0) return 'pausada'
      if (
        iniReal ||
        s.indexOf('produ') >= 0 ||
        s.indexOf('execu') >= 0 ||
        s.indexOf('fabric') >= 0 ||
        s.indexOf('montag') >= 0 ||
        s.indexOf('acabamento') >= 0
      ) {
        return 'execucao'
      }
      return 'aberta'
    }

    // ---------- 1. espelho do Bling ----------
    let regs = []
    try {
      regs = $app.findRecordsByFilter('bling_ops', 'id != ""', '-id', 500, 0)
    } catch (_) {
      regs = []
    }

    for (let i = 0; i < regs.length; i++) {
      const r = regs[i]
      const ini = limpaData(r.getString('ini_real'))
      const fim = limpaData(r.getString('fim_real'))
      const pIni = limpaData(r.getString('prev_inicio'))
      const pFim = limpaData(r.getString('prev_fim'))
      const grupo = grupoBling(r.getString('situacao'), ini, fim)
      const carimbo = r.getString('sincronizado_em') || ''

      if (carimbo) {
        if (!maisAntiga || carimbo < maisAntiga) maisAntiga = carimbo
        if (!maisNova || carimbo > maisNova) maisNova = carimbo
      }

      let dataCal = ''
      if (grupo === 'finalizada') dataCal = fim || pFim
      else if (grupo === 'execucao') dataCal = ini || pIni
      else dataCal = pIni || pFim

      if (!dentroDoPeriodo([ini, fim, pIni, pFim])) continue

      if (grupo === 'aberta') abertas++
      else if (grupo === 'execucao') execucao++
      else if (grupo === 'finalizada') finalizadas++
      else if (grupo === 'pausada') pausadas++
      else if (grupo === 'cancelada') canceladas++

      ops.push({
        id: r.id,
        origem: 'bling',
        editavel: false,
        bling_id: r.getString('bling_id'),
        numero: r.get('numero') || 0,
        numero_label: String(r.get('numero') || ''),
        situacao: r.getString('situacao'),
        grupo: grupo,
        responsavel: r.getString('responsavel'),
        cliente: r.getString('cliente'),
        data: dataCal,
        prev_inicio: pIni,
        prev_fim: pFim,
        ini_real: ini,
        fim_real: fim,
        qtd_itens: r.get('qtd_itens') || 0,
        observacoes: r.getString('observacoes'),
        modelo: r.getString('modelo') || '',
        modelo_codigo: r.getString('modelo_codigo') || '',
        modelo_descricao: r.getString('modelo_descricao') || '',
        detalhe_em: r.getString('detalhe_em') || '',
        sincronizado_em: carimbo,
      })
    }

    // ---------- 2. OP criadas no Rota ----------
    let rota = []
    try {
      rota = $app.findRecordsByFilter('producao_ordens', 'id != ""', '-id', 500, 0)
    } catch (_) {
      rota = []
    }

    for (let i = 0; i < rota.length; i++) {
      const r = rota[i]
      const st = r.getString('status') || 'aberta'
      let grupo = 'aberta'
      if (st === 'em_producao') grupo = 'execucao'
      else if (st === 'finalizada') grupo = 'finalizada'
      else if (st === 'cancelada') grupo = 'cancelada'

      const ini = limpaData(r.getString('ini_real'))
      const fim = limpaData(r.getString('fim_real'))
      const pIni = limpaData(r.getString('prev_inicio'))
      const pFim = limpaData(r.getString('prev_fim'))

      let dataCal = ''
      if (grupo === 'finalizada') dataCal = fim || pFim
      else if (grupo === 'execucao') dataCal = ini || pIni
      else dataCal = pIni || pFim

      if (!dentroDoPeriodo([ini, fim, pIni, pFim])) continue

      if (grupo === 'aberta') abertas++
      else if (grupo === 'execucao') execucao++
      else if (grupo === 'finalizada') finalizadas++
      else if (grupo === 'cancelada') canceladas++

      const carimbo = r.getString('prev_inicio') || ''
      const rotulo = {
        aberta: 'Aberta',
        em_producao: 'Em produção',
        finalizada: 'Finalizada',
        cancelada: 'Cancelada',
      }

      ops.push({
        id: r.id,
        origem: 'rota',
        editavel: true,
        bling_id: '',
        numero: 0,
        numero_label: r.getString('numero') || 'OP',
        situacao: rotulo[st] || st,
        grupo: grupo,
        responsavel: r.getString('responsavel'),
        cliente: '',
        data: dataCal,
        prev_inicio: pIni,
        prev_fim: pFim,
        ini_real: ini,
        fim_real: fim,
        qtd_itens: r.get('qtd') || 0,
        observacoes: r.getString('observacoes'),
        modelo: r.getString('modelo') || '',
        modelo_codigo: '',
        modelo_descricao: r.getString('descricao') || '',
        detalhe_em: carimbo,
        sincronizado_em: '',
        dias: r.get('dias') || 0,
      })
    }

    // Ordena pela data que o calendário usa; sem data, vai para o fim.
    ops.sort(function (a, b) {
      const da = a.data || '9999-99-99'
      const db = b.data || '9999-99-99'
      if (da !== db) return da < db ? -1 : 1
      return String(a.numero_label || '').localeCompare(String(b.numero_label || ''))
    })

    let idadeMin = null
    if (maisNova) {
      const quando = new Date(maisNova).getTime()
      if (!isNaN(quando)) idadeMin = Math.round((Date.now() - quando) / 60000)
    }

    // Só as ordens ATIVAS sem detalhe: finalizada não é enriquecida de propósito.
    let semDetalhe = 0
    for (let i = 0; i < ops.length; i++) {
      if (
        ops[i].origem === 'bling' &&
        !ops[i].detalhe_em &&
        (ops[i].grupo === 'aberta' || ops[i].grupo === 'execucao')
      ) {
        semDetalhe++
      }
    }

    return e.json(200, {
      total: ops.length,
      resumo: {
        abertas: abertas,
        execucao: execucao,
        finalizadas: finalizadas,
        pausadas: pausadas,
        canceladas: canceladas,
      },
      ultima_sincronizacao: maisNova,
      conferencia_mais_antiga: maisAntiga,
      idade_minutos: idadeMin,
      sem_detalhe: semDetalhe,
      ops: ops,
    })
  },
  $apis.requireAuth(),
)
