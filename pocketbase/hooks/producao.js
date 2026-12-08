/// <reference path="../pb_data/types.d.ts" />

/**
 * LEITURA DAS ORDENS DE PRODUÇÃO (07/12/2026, ampliada em 08/12/2026).
 *
 * PEDIDO DO DONO: painel de OP no calendário, junto das OS e das atividades
 * comerciais, com abertas / em execução (com o responsável) / finalizadas, só
 * para administrador. Depois: "mais informações sobre a OP, como o modelo,
 * descrição e observações".
 *
 * ESTA ROTA NÃO FALA COM O BLING. Ela lê o espelho `bling_ops`, que a
 * sincronização mantém (producao_sync.js). Motivo: o calendário desenha um mês
 * inteiro de uma vez, e chamar o Bling a cada troca de mês, por cada usuário,
 * gastaria a cota da conta (3 req/s) e deixaria a tela lenta. Assim responde em
 * milissegundos e continua de pé com o Bling fora do ar.
 *
 * ARMADILHA DO JSVM: `findRecordsByFilter` com filtro vazio devolve lista
 * vazia FALSA — por isso `'id != ""'`. E sort só com campo real; a ordenação
 * por data é feita em memória.
 *
 * LIÇÃO DE 07/12/2026: um erro de sintaxe em qualquer ponto faz o PocketBase
 * descartar o arquivo inteiro e a rota responder 404 SEM log. Por isso cada
 * rota de OP vive no seu arquivo: um erro não derruba os outros.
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

    let regs = []
    try {
      regs = $app.findRecordsByFilter('bling_ops', 'id != ""', '-id', 500, 0)
    } catch (_) {
      regs = []
    }

    // Data do Bling vem como YYYY-MM-DD; às vezes '0000-00-00' quando não
    // preenchida — isso não é data, é ausência.
    const limpaData = function (v) {
      const s = String(v || '')
      if (s.length < 10) return ''
      if (s.indexOf('0000') === 0) return ''
      return s.slice(0, 10)
    }

    /**
     * Traduz a situação crua do Bling para os três grupos que o dono nomeou.
     * A conta tem 28 situações (20 delas com o estado no nome do colaborador);
     * o painel fala em aberta / em execução / finalizada.
     * `indexOf` em texto minúsculo, e não regex com acento: o motor do JSVM não
     * lida bem com classe de caracteres acentuada.
     */
    const grupoDe = function (situacao, iniReal, fimReal) {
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

    const ops = []
    let abertas = 0
    let execucao = 0
    let finalizadas = 0
    let pausadas = 0
    let canceladas = 0
    // A conferência mais VELHA é a que vale como "estado do espelho": é o
    // ponto mais antigo que ainda não foi reconferido no Bling.
    let maisAntiga = ''
    let maisNova = ''

    for (let i = 0; i < regs.length; i++) {
      const r = regs[i]
      const ini = limpaData(r.getString('ini_real'))
      const fim = limpaData(r.getString('fim_real'))
      const pIni = limpaData(r.getString('prev_inicio'))
      const pFim = limpaData(r.getString('prev_fim'))
      const grupo = grupoDe(r.getString('situacao'), ini, fim)
      const carimbo = r.getString('sincronizado_em') || ''

      if (carimbo) {
        if (!maisAntiga || carimbo < maisAntiga) maisAntiga = carimbo
        if (!maisNova || carimbo > maisNova) maisNova = carimbo
      }

      /**
       * A DATA que o calendário usa depende do estágio:
       *  - finalizada: o dia em que terminou (é o que se quer ver no mês);
       *  - em execução: o dia em que começou;
       *  - aberta: o início PREVISTO — senão ela não apareceria em quadradinho
       *    nenhum, que é o pior resultado possível.
       */
      let dataCal = ''
      if (grupo === 'finalizada') dataCal = fim || pFim
      else if (grupo === 'execucao') dataCal = ini || pIni
      else dataCal = pIni || pFim

      // Filtro de período: mantém se QUALQUER data da OP cair na janela. Uma
      // ordem que começou semana passada e terminou hoje aparece hoje.
      if (de && ate) {
        const datas = [ini, fim, pIni, pFim]
        let dentro = false
        for (let k = 0; k < datas.length; k++) {
          if (datas[k] && datas[k] >= de && datas[k] <= ate) dentro = true
        }
        if (!dentro) continue
      }

      if (grupo === 'aberta') abertas++
      else if (grupo === 'execucao') execucao++
      else if (grupo === 'finalizada') finalizadas++
      else if (grupo === 'pausada') pausadas++
      else if (grupo === 'cancelada') canceladas++

      ops.push({
        id: r.id,
        bling_id: r.getString('bling_id'),
        numero: r.get('numero') || 0,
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
        // Campos novos (08/12/2026): o que o Bling só manda no DETALHE, buscado
        // por producao_detalhe.js e guardado no espelho.
        modelo: r.getString('modelo') || '',
        modelo_codigo: r.getString('modelo_codigo') || '',
        modelo_descricao: r.getString('modelo_descricao') || '',
        detalhe_em: r.getString('detalhe_em') || '',
        sincronizado_em: carimbo,
      })
    }

    ops.sort(function (a, b) {
      const da = a.data || '9999-99-99'
      const db = b.data || '9999-99-99'
      if (da !== db) return da < db ? -1 : 1
      return (a.numero || 0) - (b.numero || 0)
    })

    /**
     * IDADE DO DADO, em minutos. O painel usa isso para avisar quando a
     * verificação automática não rodou — é o que impede o Rota de "parecer
     * atualizado" mostrando etapa de ontem, que é a preocupação do dono.
     */
    let idadeMin = null
    if (maisNova) {
      const quando = new Date(maisNova).getTime()
      if (!isNaN(quando)) idadeMin = Math.round((Date.now() - quando) / 60000)
    }

    // Quantas ORDENS ATIVAS ainda estão sem o detalhe (modelo/observação).
    //
    // Contar todas enganava: 84 de 100 apareciam "sem detalhe", mas a maioria
    // é de ordens JÁ FINALIZADAS, que por desenho não são enriquecidas (não
    // muda mais nada nelas). O número útil é o das que estão abertas ou em
    // execução — é nelas que falta informação para decidir o dia.
    let semDetalhe = 0
    for (let i = 0; i < ops.length; i++) {
      if (ops[i].detalhe_em) continue
      if (ops[i].grupo === 'aberta' || ops[i].grupo === 'execucao') semDetalhe++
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
