/// <reference path="../pb_data/types.d.ts" />

/**
 * LEITURA DAS ORDENS DE PRODUÇÃO (07/12/2026 · unificada em 08/12/2026).
 *
 * DUAS ORIGENS, UM PAINEL
 *  - `bling_ops`      → espelho do Bling (só leitura; a sincronização manda)
 *  - `producao_ordens`→ OP criadas no Rota (manual ou pela venda de instalação)
 *
 * ESTA ROTA NÃO FALA COM O BLING. Lê só o banco: responde em milissegundos e
 * continua de pé com o Bling fora do ar — que é justamente quando alguém quer
 * olhar a produção.
 *
 * FILTRO POR EMPRESA (dono, 18/12/2026): "aplique o filtro em todas as telas."
 *
 * REGRA DO DONO: "apenas o bling da perferro é usado para gerar OP". Medido:
 * 2 OP do Rota + 105 do Bling = 107, TODAS na Perferro. Então nas empresas GF o
 * painel fica VAZIO — e é o correto: não existe produção lá. A tela recebe
 * vazio com aviso, em vez de o módulo sumir: se o painel desaparecesse, ninguém
 * saberia se está vazio ou quebrado.
 */

routerAdd(
  'GET',
  '/backend/v1/producao/ops',
  (e) => {
    if (!e.auth || !e.auth.id) return e.unauthorizedError('auth required')
    if (e.auth.getString('role') !== 'admin') {
      return e.forbiddenError('Apenas o administrador vê as ordens de produção.')
    }

    const q = e.request.url.query()
    const de = q.get('de') || ''
    const ate = q.get('ate') || ''
    const empresaQ = q.get('empresa') || ''

    const limpaData = function (v) {
      const s = String(v || '')
      if (s.length < 10) return ''
      if (s.indexOf('0000') === 0) return ''
      return s.slice(0, 10)
    }

    /**
     * NOME DO RESPONSÁVEL.
     *
     * As OP criadas no Rota guardam `responsavel` como ID de usuário, porque o
     * formulário grava o id para poder vincular depois. O painel imprimia esse
     * id no cartão — o dono via um código no lugar de quem está com a ordem.
     *
     * Só tento resolver quando o valor PARECE um id (15 caracteres, minúsculas
     * e números): as OP do Bling guardam texto livre ("ELIZEU", "JULIANO E
     * VICENTE") e não devem pagar consulta nenhuma.
     */
    const nomesUsuario = {}
    const nomeDoUsuario = function (valor) {
      const v = String(valor || '').trim()
      if (!v) return ''
      if (!/^[a-z0-9]{15}$/.test(v)) return v
      if (nomesUsuario[v] !== undefined) return nomesUsuario[v]
      try {
        nomesUsuario[v] = $app.findRecordById('users', v).getString('name') || v
      } catch (_) {
        nomesUsuario[v] = v
      }
      return nomesUsuario[v]
    }

    /**
     * SITUAÇÃO LIMPA.
     *
     * O Bling prefixa a situação com quem executa: "ELIZEU NÃO INICIADO",
     * "GABRIELLY  EM PRODUÇÃO", "JULIANO EM PRODUÇÃO". No cartão isso competia
     * com o campo responsável e repetia a mesma pessoa duas vezes.
     *
     * Uso `lastIndexOf` porque o nome pode conter a etapa ("VICENTE EM
     * PRODUÇÃO" — o nome é VICENTE): o que interessa é a ÚLTIMA ocorrência.
     */
    const etapasSituacao = ['não iniciado', 'em produção', 'finalizado', 'cancelado', 'pausado']
    const separaSituacao = function (situacao, responsavel) {
      const bruto = String(situacao || '').trim()
      if (!bruto) return { situacao: '', responsavel: responsavel }
      const baixa = bruto.toLowerCase()
      for (let i = 0; i < etapasSituacao.length; i++) {
        const etapa = etapasSituacao[i]
        const pos = baixa.lastIndexOf(etapa)
        if (pos > 0) {
          const quem = bruto.slice(0, pos).trim()
          const nomeEtapa = bruto.slice(pos).trim()
          return {
            situacao: nomeEtapa.charAt(0).toUpperCase() + nomeEtapa.slice(1),
            responsavel: responsavel || quem,
          }
        }
        if (pos === 0) {
          return { situacao: bruto, responsavel: responsavel }
        }
      }
      return { situacao: bruto, responsavel: responsavel }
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

      // FILTRO POR EMPRESA: OP de outra empresa não entra na contagem nem na lista.
      if (empresaQ && r.getString('empresa_id') !== empresaQ) continue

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

      const limpa = separaSituacao(
        r.getString('situacao'),
        nomeDoUsuario(r.getString('responsavel')),
      )

      ops.push({
        id: r.id,
        origem: 'bling',
        editavel: false,
        bling_id: r.getString('bling_id'),
        numero: r.get('numero') || 0,
        numero_label: String(r.get('numero') || ''),
        situacao: limpa.situacao,
        grupo: grupo,
        responsavel: limpa.responsavel,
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

      // FILTRO POR EMPRESA (mesmo critério do espelho do Bling).
      if (empresaQ && r.getString('empresa_id') !== empresaQ) continue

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

      const carimboRota = r.getString('prev_inicio') || ''
      const rotulo = {
        aberta: 'Aberta',
        em_producao: 'Em produção',
        finalizada: 'Finalizada',
        cancelada: 'Cancelada',
      }

      /**
       * CLIENTE DA OP DO ROTA.
       *
       * Saía sempre vazio (`cliente: ''`) mesmo com o `client_id` preenchido —
       * a OP-0001 tem cliente vinculado e o cartão não mostrava. Resolvo pelo
       * cadastro, que é a fonte certa. Se a OP não tiver vínculo direto, tento
       * pela negociação que a originou.
       */
      let clienteDaOp = r.getString('cliente')
      if (!clienteDaOp) {
        const clId = r.getString('client_id')
        if (clId) {
          try {
            clienteDaOp = $app.findRecordById('clients', clId).getString('name')
          } catch (_) {}
        }
      }
      if (!clienteDaOp) {
        const negId = r.getString('negociacao_id')
        if (negId) {
          try {
            const neg = $app.findRecordById('crm_negociacoes', negId)
            const clId2 = neg.getString('client_id')
            if (clId2) clienteDaOp = $app.findRecordById('clients', clId2).getString('name')
          } catch (_) {}
        }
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
        // O formulário guarda o ID do usuário; o cartão mostra o nome.
        responsavel: nomeDoUsuario(r.getString('responsavel')),
        cliente: clienteDaOp,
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
        detalhe_em: carimboRota,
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

    /**
     * Só as ordens ATIVAS sem detalhe: finalizada não é enriquecida de
     * propósito. Ordem ativa SEM CLIENTE também conta: é justamente a que
     * ainda precisa de uma visita ao Bling (ver `producao_detalhe.js`).
     */
    let semDetalhe = 0
    for (let i = 0; i < ops.length; i++) {
      if (
        ops[i].origem === 'bling' &&
        (!ops[i].detalhe_em || !ops[i].cliente) &&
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
