/// <reference path="../pb_data/types.d.ts" />

/**
 * REGRAS DO CONSERTO INTERNO — numeração e transições de etapa.
 *
 * POR QUE NO SERVIDOR
 * A etapa manda em quem vê o cartão: `concerto_finalizado` e `sem_concerto` são
 * invisíveis para o vendedor (regra da coleção). Se a tela decidisse a
 * transição, qualquer chamada à API pularia a regra e o vendedor veria o que o
 * dono pediu para esconder. Regra que vale é regra no servidor.
 *
 * O QUE ESTE HOOK GARANTE
 *  1. NÚMERO: `C-0001` sequencial pelo MAIOR existente — nunca pela contagem,
 *     que colide quando há ordem apagada no meio.
 *  2. DATA DE ENTRADA: preenchida na criação, para o cartão poder mostrar
 *     "há N dias na bancada".
 *  3. QUEM ASSINA: `criado_por` sai do usuário logado.
 *  4. TRANSIÇÕES COERENTES (só quando o status MUDA, nunca na edição comum):
 *       em_avaliacao → avaliacao_finalizada   exige valor preenchido
 *       avaliacao_finalizada → pronto_retirada exige o diagnóstico
 *       pronto_retirada → concerto_finalizado preenche `entregue_em`
 *       qualquer → sem_concerto               exige motivo
 *     Sem isso o cartão anda vazio e o vendedor envia ao cliente um orçamento
 *     sem preço.
 */
onRecordCreateRequest((e) => {
  const r = e.record

  // ---------- número ----------
  if (!r.getString('numero')) {
    let maior = 0
    try {
      const todos = $app.findRecordsByFilter('consertos', 'id != ""', '', 2000, 0)
      for (let i = 0; i < todos.length; i++) {
        const n = parseInt(String(todos[i].getString('numero')).replace(/\D/g, ''), 10)
        if (!isNaN(n) && n > maior) maior = n
      }
    } catch (_) {}
    r.set('numero', 'C-' + String(maior + 1).padStart(4, '0'))
  }

  // ---------- etapa inicial ----------
  if (!r.getString('status')) r.set('status', 'em_avaliacao')

  // ---------- datas e autor ----------
  if (!r.getString('entrada_em')) r.set('entrada_em', new Date().toISOString().slice(0, 10))
  if (e.auth) {
    if (!r.getString('criado_por')) r.set('criado_por', e.auth.id)
    if (!r.getString('criado_por_nome')) {
      r.set('criado_por_nome', e.auth.getString('name') || e.auth.email())
    }
  }

  e.next()
}, 'consertos')

/**
 * TRANSIÇÕES — roda na atualização por HTTP e também no `$app.save()`.
 *
 * Leio o registro ANTES (`findRecordById`) porque o `e.record` traz o valor
 * novo; comparar os dois é o único jeito de saber se a etapa mudou de fato.
 * Sem isso, toda edição de texto passaria pela validação de transição.
 *
 * ⚠ `e.next()` em todo caminho que deve gravar: em hook de registro a escrita
 * acontece DENTRO dele. Recusar é `throw`, nunca `return` vazio.
 */
onRecordUpdate((e) => {
  const novo = e.record
  let anterior = null
  try {
    anterior = $app.findRecordById('consertos', novo.id)
  } catch (_) {
    anterior = null
  }

  const de = anterior ? anterior.getString('status') : ''
  const para = novo.getString('status')
  const mudou = de && para && de !== para

  if (mudou) {
    /**
     * AVALIAÇÃO FINALIZADA exige VALOR.
     * É o orçamento que o vendedor vai mandar ao cliente. Sem número, o
     * cartão chega no vendedor vazio e ele tem que voltar no técnico.
     */
    if (para === 'avaliacao_finalizada') {
      if (!(Number(novo.get('valor')) > 0)) {
        throw new BadRequestError(
          'Para finalizar a avaliação, informe o valor do conserto. É esse número que o vendedor envia ao cliente.',
        )
      }
      if (!novo.getString('avaliado_em')) {
        novo.set('avaliado_em', new Date().toISOString().slice(0, 10))
      }
    }

    /**
     * PRONTO PARA RETIRADA exige o DIAGNÓSTICO.
     * "Pronto" sem dizer o que foi feito é o cartão que ninguém consegue
     * explicar ao cliente depois.
     */
    if (para === 'pronto_retirada') {
      const diag = novo.getString('diagnostico') + novo.getString('servicos_realizados')
      if (!diag.trim()) {
        throw new BadRequestError(
          'Antes de marcar como pronto, descreva o problema e o serviço realizado. É o que o vendedor explica ao cliente.',
        )
      }
    }

    // ENTREGUE: a data marca o encerramento de verdade.
    if (para === 'concerto_finalizado' && !novo.getString('entregue_em')) {
      novo.set('entregue_em', new Date().toISOString().slice(0, 10))
    }

    /**
     * SEM CONCERTO exige MOTIVO — decisão do dono não, decisão de produto:
     * é a frase que o cliente ouve ao buscar o aparelho. "Sem conserto" sem
     * motivo vira discussão no balcão.
     */
    if (para === 'sem_concerto' && !novo.getString('motivo_sem_concerto').trim()) {
      throw new BadRequestError(
        'Informe o motivo de não ter conserto (peça inexistente, custo maior que o aparelho etc.).',
      )
    }

    $app
      .logger()
      .info('conserto mudou de etapa', 'numero', novo.getString('numero'), 'de', de, 'para', para)
  }

  if (!novo.getString('entrada_em')) {
    novo.set('entrada_em', new Date().toISOString().slice(0, 10))
  }

  e.next()
}, 'consertos')

/**
 * LISTA DO FUNIL — `GET /backend/v1/consertos/lista`
 *
 * Uma chamada devolve tudo o que o funil precisa: os consertos com o nome do
 * cliente e do técnico já resolvidos, o total por etapa e os indicadores.
 *
 * POR QUE NÃO LER A COLEÇÃO DIRETO DA TELA
 * O vendedor não pode ler `users` (regra da coleção), então `expand` do técnico
 * voltaria nulo — o mesmo problema que o cartão de OS teve. Aqui o nome é
 * resolvido no servidor e a tela recebe pronto.
 *
 * A REGRA DE QUEM VÊ está aplicada: o vendedor não recebe as etapas finais.
 * Ela já está na coleção, mas repetir aqui é barato e evita depender de a tela
 * filtrar.
 */
routerAdd(
  'GET',
  '/backend/v1/consertos/lista',
  (e) => {
    if (!e.auth?.id) return e.unauthorizedError('auth required')

    const papel = e.auth.getString('role')
    const ehAdmin = papel === 'admin'
    const ehVendedor = papel === 'sales'
    if (!ehAdmin && !ehVendedor) {
      // Técnico não tem o funil (decisão do dono). Ele recebe o trabalho por
      // outro caminho; aqui respondemos vazio em vez de erro, para a tela não
      // quebrar se um técnico abrir o endereço.
      return e.json(200, { itens: [], por_etapa: {}, etapas: [], pode: false })
    }

    let registros = []
    try {
      registros = $app.findRecordsByFilter('consertos', 'id != ""', '-id', 500, 0)
    } catch (_) {
      registros = []
    }

    // Nomes resolvidos em memória: o JSVM não tem join.
    const nomesCliente = {}
    const nomesTecnico = {}
    const itens = []

    const ocultas = ['concerto_finalizado', 'sem_concerto']
    const contaEtapa = {}

    for (let i = 0; i < registros.length; i++) {
      const r = registros[i]
      const st = r.getString('status') || 'em_avaliacao'

      // O vendedor não recebe as etapas finais — nem para contar.
      if (!ehAdmin && ocultas.indexOf(st) >= 0) continue

      const clId = r.getString('client_id')
      const tcId = r.getString('tecnico_id')

      let cliente = r.getString('cliente_nome')
      if (!cliente && clId) {
        if (nomesCliente[clId] === undefined) {
          try {
            nomesCliente[clId] = $app.findRecordById('clients', clId).getString('name')
          } catch (_) {
            nomesCliente[clId] = ''
          }
        }
        cliente = nomesCliente[clId]
      }

      let tecnico = r.getString('tecnico_nome')
      if (!tecnico && tcId) {
        if (nomesTecnico[tcId] === undefined) {
          try {
            nomesTecnico[tcId] = $app.findRecordById('users', tcId).getString('name')
          } catch (_) {
            nomesTecnico[tcId] = ''
          }
        }
        tecnico = nomesTecnico[tcId]
      }

      contaEtapa[st] = (contaEtapa[st] || 0) + 1

      itens.push({
        id: r.id,
        numero: r.getString('numero'),
        status: st,
        cliente: cliente,
        cliente_telefone: r.getString('cliente_telefone'),
        equipamento: r.getString('equipamento'),
        marca_modelo: r.getString('marca_modelo'),
        numero_serie: r.getString('numero_serie'),
        problema_cliente: r.getString('problema_cliente'),
        relato_recebimento: r.getString('relato_recebimento'),
        diagnostico: r.getString('diagnostico'),
        servicos_realizados: r.getString('servicos_realizados'),
        pecas_utilizadas: r.getString('pecas_utilizadas'),
        valor: r.get('valor') || 0,
        motivo_sem_concerto: r.getString('motivo_sem_concerto'),
        tecnico: tecnico,
        tecnico_id: tcId,
        criado_por_nome: r.getString('criado_por_nome'),
        entrada_em: r.getString('entrada_em'),
        avaliado_em: r.getString('avaliado_em'),
        aprovado_em: r.getString('aprovado_em'),
        entregue_em: r.getString('entregue_em'),
        fotos_antes: r.getStringSlice('fotos_antes'),
        fotos_depois: r.getStringSlice('fotos_depois'),
      })
    }

    return e.json(200, {
      itens: itens,
      por_etapa: contaEtapa,
      pode: true,
      total: itens.length,
    })
  },
  $apis.requireAuth(),
)
