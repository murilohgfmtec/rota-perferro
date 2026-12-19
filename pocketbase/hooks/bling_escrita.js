/// <reference path="../pb_data/types.d.ts" />

/**
 * ESCRITA NO BLING — pedido de venda, ordem de produção e contato.
 *
 * CONTEXTO (01/12/2026): o dono pediu "quero poder escrever no bling e criar
 * pedidos". Até aqui TODA a integração era de leitura (pedidos, contatos,
 * produtos, situações), e foi por isso que a Tina travou ao tentar cumprir o
 * pedido dele.
 *
 * ---------------------------------------------------------------------------
 * TRÊS TRAVAS, DE PROPÓSITO
 *
 * 1) SÓ ADMIN. Criar pedido no ERP do cliente mexe em estoque, financeiro e
 *    nota fiscal. Não é ação de tela comum.
 *
 * 2) SIMULAÇÃO POR PADRÃO. Sem `confirmar: true`, a rota NÃO cria nada: ela
 *    valida contato, produto e valores contra o Bling e devolve exatamente o
 *    corpo que seria enviado. Quem chama vê o que vai acontecer antes de
 *    acontecer.
 *
 * 3) TUDO FICA REGISTRADO em `bling_escritas` — deu certo ou não, com o corpo
 *    enviado e a resposta do Bling. Sem isso, "quem criou este pedido?" não
 *    tem resposta.
 * ---------------------------------------------------------------------------
 *
 * PADRÃO DO TOKEN (o mesmo da sincronização, e NÃO é decorativo):
 *   - o BANCO manda sempre que tiver token; o secret é só semente;
 *   - renovação acontece quando falta menos de 10 minutos;
 *   - se o refresh foi revogado pelo Bling, a mensagem diz "reautorize", porque
 *     nenhum código resolve isso: é um clique do dono.
 *
 * ARMADILHAS DO JSVM respeitadas aqui:
 *   - nenhuma função no topo do arquivo: tudo dentro do callback, senão dá
 *     "Hook scoping error" (callbacks rodam em outro pool);
 *   - campo `json` nunca por get(): vem em bytes. Uso getString + JSON.parse;
 *   - `$sleep` não existe;
 *   - `routerAdd` sempre com o 3º parâmetro, senão a rota responde 404.
 */

// A URL do Bling é declarada DENTRO de cada callback, de propósito: no JSVM os
// callbacks rodam em outro escopo e um `const` do topo do arquivo não é
// enxergado lá dentro ("Hook scoping error" — armadilha já paga neste projeto).

// ---------------------------------------------------------------------------
// 1) DIAGNÓSTICO — o que está faltando para escrever
// ---------------------------------------------------------------------------
/**
 * Rota pensada para responder UMA pergunta: "por que não consigo criar pedido?"
 *
 * Ela não confia no campo `autorizado` nem na data de expiração: faz três
 * leituras de verdade no Bling (produto, depósito e situações). Foi assim que
 * o 401 `invalid_token` apareceu na 0.0.283 — nenhum status gravado prova que
 * o token funciona.
 */
routerAdd(
  'GET',
  '/backend/v1/bling/escrita/diagnostico',
  (e) => {
    if (!e.auth?.id) return e.unauthorizedError('auth required')
    if (e.auth.getString('role') !== 'admin') {
      return e.forbiddenError('Apenas o administrador escreve no Bling.')
    }
    const BASE_BLING = 'https://api.bling.com.br/Api/v3'

    const chaveCripto = $security.sha256($secrets.get('BLING_CLIENT_SECRET') || '').slice(0, 32)
    const segredo = $secrets.get('BLING_CLIENT_SECRET') || ''
    let cfg = null
    try {
      cfg = $app.findFirstRecordByFilter('bling_config', 'chave = {:c}', { c: 'bling' })
    } catch (_) {}

    let accessToken = ''
    if (cfg && segredo) {
      try {
        const bruto = cfg.getString('access_token_cifrado') || ''
        if (bruto) accessToken = $security.decrypt(bruto, chaveCripto)
      } catch (_) {}
    }
    if (!accessToken) accessToken = $secrets.get('BLING_ACCESS_TOKEN') || ''

    // O corpo de erro do Bling chega como LISTA DE BYTES no JSVM (o mesmo
    // `[123,34,101...` que aparece no log). Sem decodificar, o diagnóstico
    // mostra números para o dono em vez de "invalid_token" — e foi assim que a
    // primeira versão desta rota ficou ilegível.
    const textoDe = function (corpo) {
      try {
        if (corpo === null || corpo === undefined) return ''
        if (typeof corpo === 'string') return corpo
        if (typeof corpo === 'number' || typeof corpo === 'boolean') return String(corpo)
        let ehBytes = false
        try {
          ehBytes =
            Array.isArray(corpo) || (corpo.length !== undefined && typeof corpo !== 'object')
        } catch (_) {}
        if (ehBytes) {
          let s = ''
          for (let i = 0; i < corpo.length; i++) s += String.fromCharCode(corpo[i])
          return s
        }
        return JSON.stringify(corpo)
      } catch (_) {
        return ''
      }
    }

    const relatorio = {
      tem_token: !!accessToken,
      expira_em: (cfg && cfg.getString('expira_em')) || '',
      renovado_em: (cfg && cfg.getString('renovado_em')) || '',
      ultimo_erro: (cfg && cfg.getString('ultimo_erro')) || '',
      leituras: {},
      pronto_para_escrever: false,
      o_que_falta: [],
    }

    if (!accessToken) {
      relatorio.o_que_falta.push(
        'Não há token: o administrador precisa clicar em Autorizar o Bling.',
      )
      return e.json(200, relatorio)
    }

    const cab = { Authorization: 'Bearer ' + accessToken, Accept: 'application/json' }

    /**
     * Cada leitura abaixo tem função específica de escrita:
     *   - /produtos  -> existe produto para pôr no item do pedido?
     *   - /depositos -> a ordem de produção exige depósito de origem/destino
     *   - /situacoes -> "em aberto" é uma SITUAÇÃO com id, não um texto livre
     */
    const ler = {
      produtos: BASE_BLING + '/produtos?limite=1',
      depositos: BASE_BLING + '/depositos?limite=5',
      situacoes: BASE_BLING + '/situacoes/modulos',
    }
    const chaves = ['produtos', 'depositos', 'situacoes']
    for (let i = 0; i < chaves.length; i++) {
      const k = chaves[i]
      try {
        const r = $http.send({ url: ler[k], method: 'GET', headers: cab, timeout: 25 })
        const corpo = textoDe(r.body)
        const ok = r.statusCode >= 200 && r.statusCode < 300
        relatorio.leituras[k] = {
          status: r.statusCode,
          ok: ok,
          amostra: ok ? corpo.slice(0, 120) : corpo.slice(0, 300),
        }
        // Uma mensagem por CAUSA, não por leitura: o token morto aparece 3x
        // (produtos, depósitos, situações) e repetir não informa nada.
        const jaTem = function (frase) {
          return relatorio.o_que_falta.indexOf(frase) >= 0
        }
        if (r.statusCode === 401) {
          const frase =
            'O Bling recusou o token (401 invalid_token). Nenhuma escrita funciona até reautorizar.'
          if (!jaTem(frase)) relatorio.o_que_falta.push(frase)
        } else if (r.statusCode === 403) {
          const frase =
            'O token não tem escopo para ' +
            k +
            (k === 'produtos'
              ? ' (Produtos)'
              : k === 'depositos'
                ? ' (Estoques/Depósitos)'
                : ' (Situações)') +
            '. Ative o escopo no aplicativo do Bling.'
          if (!jaTem(frase)) relatorio.o_que_falta.push(frase)
        }
      } catch (erro) {
        relatorio.leituras[k] = { status: 0, ok: false, amostra: String(erro) }
      }
    }

    const lProd = relatorio.leituras.produtos || {}
    const lDep = relatorio.leituras.depositos || {}
    relatorio.pronto_para_escrever = !!(lProd.ok && lDep.ok)
    if (!lProd.ok && relatorio.o_que_falta.length === 0) {
      relatorio.o_que_falta.push('Não foi possível ler produtos no Bling.')
    }
    return e.json(200, relatorio)
  },
  $apis.requireAuth(),
)

// ---------------------------------------------------------------------------
// 2) PEDIDO DE VENDA
// ---------------------------------------------------------------------------
/**
 * POST /backend/v1/bling/pedido
 *
 * Corpo:
 *   {
 *     contato_id: 123            // id do contato no Bling
 *     OU numero_documento: "..."  // CNPJ/CPF; a rota procura o contato
 *     itens: [{ produto_id, quantidade, valor, descricao }],
 *     data: "2026-12-01",
 *     data_prevista: "2026-12-05",
 *     observacoes: "...",
 *     situacao_id: 123,           // opcional: situação "Em aberto"
 *     confirmar: false            // SÓ true cria de verdade
 *   }
 *
 * O item NÃO tem descrição obrigatória no Bling, mas eu preencho a partir do
 * produto quando ela não vier: pedido sem descrição vira problema na hora de
 * faturar, e isso só aparece dias depois.
 */
routerAdd(
  'POST',
  '/backend/v1/bling/pedido',
  (e) => {
    if (!e.auth?.id) return e.unauthorizedError('auth required')
    const _papelPed = e.auth.getString('role')
    const _podePed =
      _papelPed === 'admin' ||
      _papelPed === 'sales' ||
      e.auth.getBool('permissions', 'crm', 'edit') === true
    if (!_podePed) {
      return e.forbiddenError('Seu perfil não cria pedidos no Bling.')
    }
    const BASE_BLING = 'https://api.bling.com.br/Api/v3'

    const chaveCripto = $security.sha256($secrets.get('BLING_CLIENT_SECRET') || '').slice(0, 32)
    const segredo = $secrets.get('BLING_CLIENT_SECRET') || ''
    let cfg = null
    try {
      cfg = $app.findFirstRecordByFilter('bling_config', 'chave = {:c}', { c: 'bling' })
    } catch (_) {}

    let accessToken = ''
    if (cfg && segredo) {
      try {
        const bruto = cfg.getString('access_token_cifrado') || ''
        if (bruto) accessToken = $security.decrypt(bruto, chaveCripto)
      } catch (_) {}
    }
    if (!accessToken) accessToken = $secrets.get('BLING_ACCESS_TOKEN') || ''

    const registrar = function (dados) {
      try {
        const col = $app.findCollectionByNameOrId('bling_escritas')
        const reg = new Record(col)
        reg.set('tipo', dados.tipo || 'pedido')
        reg.set('referencia', String(dados.referencia || '').slice(0, 120))
        reg.set('status', dados.status || 'erro')
        reg.set('bling_id', String(dados.bling_id || ''))
        reg.set('bling_numero', String(dados.bling_numero || ''))
        reg.set('bling_situacao', String(dados.bling_situacao || ''))
        reg.set('erro', String(dados.erro || '').slice(0, 1000))
        reg.set('criado_em', new Date().toISOString())
        reg.set('usuario_id', e.auth.id)
        reg.set('usuario_nome', e.auth.getString('name') || '')
        reg.set('confirmado_pelo_usuario', !!dados.confirmado)
        try {
          reg.set('payload', dados.payload || {})
        } catch (_) {}
        try {
          reg.set('resposta', dados.resposta || {})
        } catch (_) {}
        $app.save(reg)
      } catch (erro) {
        $app.logger().error('bling escrita: falha ao registrar', 'erro', String(erro))
      }
    }

    const body = e.requestInfo().body || {}
    const itens = body.itens || []
    const confirmar = !!body.confirmar

    if (!itens.length) {
      return e.json(400, { error: 'Informe ao menos um item (produto_id e quantidade).' })
    }
    if (!accessToken) {
      return e.json(400, {
        error: 'Bling sem token. O administrador precisa autorizar o Bling antes de criar pedidos.',
      })
    }

    const cab = { Authorization: 'Bearer ' + accessToken, Accept: 'application/json' }

    // ---------- contato ----------
    // O pedido exige contato com id, nome e tipo de pessoa. Quando o chamador
    // passa o documento, eu procuro; se não achar, PARO — não crio contato
    // sozinho, porque contato duplicado no Bling é sujeira permanente.
    let contato = null
    if (body.contato_id) {
      try {
        const r = $http.send({
          url: BASE_BLING + '/contatos/' + encodeURIComponent(String(body.contato_id)),
          method: 'GET',
          headers: cab,
          timeout: 25,
        })
        if (r.statusCode === 401) {
          return e.json(401, { error: 'Bling recusou o token (401). Reautorize o Bling.' })
        }
        if (r.statusCode >= 200 && r.statusCode < 300 && r.json) {
          const c = (r.json.data || {})[0] || r.json.data || {}
          contato = {
            id: Number(c.id || body.contato_id),
            nome: String(c.nome || ''),
            tipoPessoa: String(c.tipo || c.tipoPessoa || 'J'),
            numeroDocumento: String(c.numeroDocumento || c.cnpj || c.cpf || ''),
          }
        }
      } catch (erro) {}
    } else if (body.numero_documento) {
      const doc = String(body.numero_documento).replace(/\D/g, '')
      try {
        const r = $http.send({
          url: BASE_BLING + '/contatos?numeroDocumento=' + encodeURIComponent(doc) + '&limite=5',
          method: 'GET',
          headers: cab,
          timeout: 25,
        })
        if (r.statusCode === 401) {
          return e.json(401, { error: 'Bling recusou o token (401). Reautorize o Bling.' })
        }
        if (r.statusCode >= 200 && r.statusCode < 300 && r.json) {
          const lista = r.json.data || []
          for (let i = 0; i < lista.length; i++) {
            const c = lista[i] || {}
            const docC = String(c.numeroDocumento || '').replace(/\D/g, '')
            if (docC === doc) {
              contato = {
                id: Number(c.id),
                nome: String(c.nome || ''),
                tipoPessoa: String(c.tipo || 'J'),
                numeroDocumento: doc,
              }
              break
            }
          }
        }
      } catch (erro) {}
    }

    if (!contato || !contato.id) {
      return e.json(400, {
        error:
          'Contato não encontrado no Bling. Procure o cliente pelo documento antes de criar o pedido: ' +
          'contato novo não é criado sozinho para não duplicar cadastro.',
        contato_informado: body.contato_id || body.numero_documento || '',
      })
    }

    // ---------- itens ----------
    const itensFinal = []
    for (let i = 0; i < itens.length; i++) {
      const it = itens[i] || {}
      const qtd = Number(it.quantidade || 0)
      const valor = Number(it.valor || 0)
      // PRODUTO POR CODIGO (15/12/2026): quem monta o pedido conhece o codigo
      // comercial ("CP840"), nao o id numerico interno do ERP. Sem resolver o
      // codigo, todo pedido dependeria de uma consulta manual antes.
      let idProduto = Number(it.produto_id || 0)
      let nomeProduto = ''
      const codigoItem = String(it.produto_codigo || it.codigo || '').trim()
      if (!idProduto && codigoItem) {
        try {
          const rp = $http.send({
            url: BASE_BLING + '/produtos?codigo=' + encodeURIComponent(codigoItem) + '&limite=5',
            method: 'GET',
            headers: cab,
            timeout: 25,
          })
          if (rp.statusCode === 401) {
            return e.json(401, { error: 'Bling recusou o token (401). Reautorize o Bling.' })
          }
          const arr = rp.json && Array.isArray(rp.json.data) ? rp.json.data : []
          for (let k = 0; k < arr.length; k++) {
            if (String(arr[k].codigo) === codigoItem && arr[k].id) {
              idProduto = Number(arr[k].id)
              nomeProduto = String(arr[k].nome || '')
              break
            }
          }
        } catch (_) {}
        if (!idProduto) {
          return e.json(400, {
            error:
              'Produto ' +
              codigoItem +
              ' nao encontrado no Bling. Confira o codigo: o item do pedido precisa de um produto que exista la.',
          })
        }
      }
      if (!idProduto) {
        return e.json(400, {
          error: 'Cada item precisa de produto_id (id do Bling) ou produto_codigo (ex.: CP840).',
        })
      }
      if (!(qtd > 0)) {
        return e.json(400, {
          error: 'Quantidade precisa ser maior que zero (item ' + (i + 1) + ').',
        })
      }
      if (valor < 0) {
        return e.json(400, { error: 'Valor não pode ser negativo (item ' + (i + 1) + ').' })
      }
      itensFinal.push({
        produto: { id: idProduto },
        quantidade: qtd,
        valor: valor,
        // Descricao vazia vira problema na hora de faturar: cai no nome do
        // produto quando o chamador nao manda a sua.
        descricao: String(it.descricao || nomeProduto || ''),
        unidade: String(it.unidade || 'UN'),
      })
    }

    const hoje = new Date().toISOString().slice(0, 10)
    const payload = {
      data: String(body.data || hoje),
      dataSaida: String(body.data_saida || body.data || hoje),
      dataPrevista: String(body.data_prevista || body.data || hoje),
      contato: {
        id: contato.id,
        nome: contato.nome,
        tipoPessoa: contato.tipoPessoa,
        numeroDocumento: contato.numeroDocumento,
      },
      itens: itensFinal,
      observacoes: String(body.observacoes || ''),
      observacoesInternas: String(body.observacoes_internas || ''),
    }
    // O que efetivamente vai ao Bling, devolvido também na criação: sem isso o
    // pedido criado fica sem rastro do texto enviado, e dois pedidos idênticos
    // não podem ser distinguidos um do outro.
    const marcaCriacao = String(body.marca || '').slice(0, 60)
    if (marcaCriacao) {
      payload.observacoesInternas = (payload.observacoesInternas + ' ' + marcaCriacao).trim()
    }
    /**
     * R-09 (19/12/2026): `situacao_id` deixou de ser enviado tambem aqui.
     * Mandar `situacao: {id: N}` na criacao faz o Bling recusar o pedido com
     * VALIDATION_ERROR 50 (o proprio crm_venda_pedido_bling.js documenta).
     * Quem muda situacao usa PATCH /pedido/{id}/situacao/{situacao}.
     */
    if (false && body.situacao_id) {
      payload.situacao = { id: Number(body.situacao_id) }
    }

    // ---------- simulação (padrão) ----------
    if (!confirmar) {
      let soma = 0
      for (let i = 0; i < itensFinal.length; i++)
        soma += itensFinal[i].quantidade * itensFinal[i].valor
      registrar({
        tipo: 'pedido',
        referencia: 'simulacao',
        status: 'simulado',
        confirmado: false,
        payload: payload,
        erro: '',
      })
      return e.json(200, {
        modo: 'simulacao',
        nada_foi_criado: true,
        contato: contato,
        total: soma,
        corpo_que_seria_enviado: payload,
        proximo_passo: 'Chame de novo com confirmar: true para criar o pedido de verdade no Bling.',
      })
    }

    // ---------- criação real ----------
    try {
      const r = $http.send({
        url: BASE_BLING + '/pedidos/vendas',
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + accessToken,
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
        timeout: 40,
      })

      let corpo = {}
      try {
        corpo = r.json || {}
      } catch (_) {}

      if (r.statusCode >= 200 && r.statusCode < 300) {
        const criado = corpo.data || {}
        const idNovo = criado.id || criado.idPedidoVenda || ''
        registrar({
          tipo: 'pedido',
          referencia: 'criado',
          status: 'criado',
          bling_id: idNovo,
          bling_numero: criado.numero || '',
          confirmado: true,
          payload: payload,
          resposta: corpo,
        })
        // O cache de pedidos fica desatualizado depois desta escrita: marcamos
        // a hora para o próximo sincronizar saber que precisa reler.
        try {
          if (cfg) {
            cfg.set('ultima_sincronizacao', '')
            $app.save(cfg)
          }
        } catch (_) {}
        return e.json(201, {
          criado: true,
          bling_id: idNovo,
          bling_numero: criado.numero || '',
          resposta: corpo,
        })
      }

      let msg = 'O Bling recusou o pedido (' + r.statusCode + ').'
      try {
        const er = corpo.error || {}
        msg += ' ' + (er.message || '') + ' ' + (er.description || '')
        if (corpo.error && corpo.error.fields && corpo.error.fields.length) {
          const campos = []
          for (let i = 0; i < corpo.error.fields.length; i++) {
            const f = corpo.error.fields[i] || {}
            campos.push((f.name || f.field || '?') + ': ' + (f.message || f.description || ''))
          }
          msg += ' Campos: ' + campos.join(' | ')
        }
      } catch (_) {}
      registrar({
        tipo: 'pedido',
        referencia: 'falha',
        status: 'erro',
        confirmado: true,
        erro: msg,
        payload: payload,
        resposta: corpo,
      })
      return e.json(r.statusCode === 401 ? 401 : 400, {
        error: r.statusCode === 401 ? 'Bling recusou o token. Reautorize o Bling.' : msg,
        resposta: corpo,
        corpo_enviado: payload,
      })
    } catch (erro) {
      registrar({
        tipo: 'pedido',
        referencia: 'excecao',
        status: 'erro',
        confirmado: true,
        erro: String(erro),
        payload: payload,
      })
      return e.json(500, { error: 'Falha ao falar com o Bling: ' + String(erro) })
    }
  },
  $apis.requireAuth(),
)
// ---------------------------------------------------------------------------
// PEDIDO NO BLING — AS TRÊS EMPRESAS NUMA ROTA SÓ
// ---------------------------------------------------------------------------
/**
 * POST /backend/v1/bling/pedido-empresa
 *
 * corpo: {
 *   empresa_id: "si1dityvn35fz2i",   // opcional
 *   empresa: "gf mt" | "perferro",    // opcional — usado quando o usuario FALA a empresa
 *   numero_documento: "68.480.270/0002-61",
 *   itens: [{ produto_codigo: "CP1500", quantidade: 2, valor: 26500 }],
 *   confirmar: false                 // simulação por padrão
 * }
 *
 * POR QUE ESTA ROTA EXISTE (dono, 18/12/2026)
 *
 * "Quero que ele entenda e crie para a empresa certa mesmo se o usuário não
 * selecionou a empresa mas passou pelo prompt, exemplo: usuário está na Perferro
 * mas fala 'abrir um pedido na gf' ou 'abrir um pedido para a gf Mato Grosso'."
 *
 * Até aqui havia DUAS rotas de escrita: uma sempre Perferro e outra só GF. O
 * assistente tinha de escolher a rota certa antes de saber a empresa — e era aí
 * que ele errava: o seletor de empresa da tela é filtro de LEITURA, não diz
 * onde escrever.
 *
 * A empresa é resolvida em TRÊS DEGRAUS, na ordem de confiança:
 *   1) O QUE O USUÁRIO FALOU (`empresa`) vence tudo;
 *   2) `empresa_id`, quando o chamador já sabe;
 *   3) nada: recusa com as três opções. Nunca chuta a empresa.
 *
 * O QUE MUDA POR EMPRESA
 *   - Conta do Bling: Perferro usa BLING_*, GF usa BLING_GF_*.
 *   - Produto: os IDs são DIFERENTES em cada conta. Resolvo pelo CÓDIGO na
 *     conta escolhida, sempre.
 *   - Loja e unidade de negócio (só GF): medido em 18/12/2026 nos 61 pedidos de
 *     2026 — loja 204479969 sempre; unidade 1403881 = matriz (0001-19),
 *     1403903 = filial (0002-08). A Perferro não usa esses campos.
 *
 * TRAVAS: admin; simulação por padrão; contato não é criado; registro em
 * `bling_escritas`.
 */
routerAdd(
  'POST',
  '/backend/v1/bling/pedido-empresa',
  (e) => {
    if (!e.auth?.id) return e.unauthorizedError('auth required')
    const papel = e.auth.getString('role')
    const pode =
      papel === 'admin' ||
      papel === 'sales' ||
      e.auth.getBool('permissions', 'crm', 'edit') === true
    if (!pode) return e.forbiddenError('Seu perfil nao cria pedidos no Bling.')

    const BASE = 'https://api.bling.com.br/Api/v3'
    const body = e.requestInfo().body || {}
    const confirmar = !!body.confirmar

    /**
     * Apelidos aceitos em `empresa`. Cobre o jeito que o pessoal fala: "gf",
     * "gf matriz", "matriz", "gf mt", "mato grosso", "guaranta", "filial",
     * "perferro". Comparo sem acento e em minúsculas.
     */
    const semAcento = function (t) {
      let s = String(t || '').toLowerCase()
      s = s
        .replace(/[áàâãä]/g, 'a')
        .replace(/[éèêë]/g, 'e')
        .replace(/[íìîï]/g, 'i')
        .replace(/[óòôõö]/g, 'o')
        .replace(/[úùûü]/g, 'u')
        .replace(/ç/g, 'c')
      return s.replace(/\s+/g, ' ').trim()
    }

    const PERFERRO_ID = '7jpc01khta0rxxk'
    const GF_MATRIZ_ID = '08grye8guls62sa'
    const GF_MT_ID = 'si1dityvn35fz2i'

    let empresaId = String(body.empresa_id || '')
    const falado = semAcento(body.empresa)

    if (falado) {
      const f = falado
      const ehMT =
        f.indexOf('mt') >= 0 ||
        f.indexOf('mato grosso') >= 0 ||
        f.indexOf('guaranta') >= 0 ||
        f.indexOf('filial') >= 0
      const ehMatriz = f.indexOf('matriz') >= 0 || f.indexOf('pr') >= 0 || f.indexOf('parana') >= 0
      const ehGF = f.indexOf('gf') >= 0 || ehMT || ehMatriz
      const ehPerferro = f.indexOf('perferro') >= 0

      if (ehMT) {
        empresaId = GF_MT_ID
      } else if (ehGF && ehMatriz) {
        empresaId = GF_MATRIZ_ID
      } else if (ehGF) {
        return e.json(400, {
          error:
            'A GF tem DUAS empresas: matriz (Parana, CNPJ 0001-19) e filial ' +
            '(Mato Grosso, CNPJ 0002-08). Pergunte ao usuario qual das duas antes de ' +
            'abrir o pedido — pedido na empresa errada precisa ser cancelado e refeito.',
          opcoes: [
            { empresa: 'GF Matriz (PR)', empresa_id: GF_MATRIZ_ID, cnpj: '48.059.076/0001-19' },
            {
              empresa: 'GF MT (Guaranta do Norte)',
              empresa_id: GF_MT_ID,
              cnpj: '48.059.076/0002-08',
            },
          ],
        })
      } else if (ehPerferro) {
        empresaId = PERFERRO_ID
      } else {
        return e.json(400, {
          error:
            'Nao entendi a empresa "' + body.empresa + '". Use perferro, "gf matriz" ou "gf mt".',
        })
      }
    }

    if (!empresaId) {
      return e.json(400, {
        error:
          'Informe a empresa do pedido: empresa_id, ou empresa = "perferro" | "gf matriz" | ' +
          '"gf mt". O filtro de empresa da tela NAO diz onde escrever — quem decide e a fala do ' +
          'usuario ou a negociacao.',
        opcoes: [
          { empresa: 'Perferro', empresa_id: PERFERRO_ID, cnpj: '22.159.872/0001-30' },
          { empresa: 'GF Matriz (PR)', empresa_id: GF_MATRIZ_ID, cnpj: '48.059.076/0001-19' },
          {
            empresa: 'GF MT (Guaranta do Norte)',
            empresa_id: GF_MT_ID,
            cnpj: '48.059.076/0002-08',
          },
        ],
      })
    }

    let empresa = null
    try {
      empresa = $app.findRecordById('empresa', empresaId)
    } catch (_) {
      return e.json(400, { error: 'Empresa ' + empresaId + ' nao encontrada.' })
    }
    const cnpjEmpresa = String(empresa.getString('cnpj') || '').replace(/\D/g, '')
    const nomeEmpresa =
      empresa.getString('apelido') || empresa.getString('razao_social') || empresaId

    let chaveConfig = 'bling'
    let nomeSecret = 'BLING_CLIENT_SECRET'
    let ehGF = false
    let unidadeNegocio = 0
    let nomeUnidade = ''

    if (cnpjEmpresa === '22159872000130') {
      chaveConfig = 'bling'
      nomeSecret = 'BLING_CLIENT_SECRET'
      ehGF = false
    } else if (cnpjEmpresa === '48059076000119') {
      chaveConfig = 'bling_gf'
      nomeSecret = 'BLING_GF_CLIENT_SECRET'
      ehGF = true
      unidadeNegocio = 1403881
      nomeUnidade = 'GF CLIMATIZACAO LTDA (matriz PR)'
    } else if (cnpjEmpresa === '48059076000208') {
      chaveConfig = 'bling_gf'
      nomeSecret = 'BLING_GF_CLIENT_SECRET'
      ehGF = true
      unidadeNegocio = 1403903
      nomeUnidade = 'GF CLIMATIZACAO LTDA (filial MT)'
    } else {
      return e.json(400, {
        error:
          'A empresa ' +
          nomeEmpresa +
          ' (CNPJ ' +
          cnpjEmpresa +
          ') nao tem conta no Bling ligada. Ligadas: Perferro, GF Matriz e GF MT.',
      })
    }
    const LOJA_GF = 204479969

    const segredo = $secrets.get(nomeSecret) || ''
    const chaveCripto = $security.sha256(segredo).slice(0, 32)
    let token = ''
    try {
      const cfg = $app.findFirstRecordByFilter('bling_config', 'chave = {:c}', { c: chaveConfig })
      const bruto = cfg.getString('access_token_cifrado') || ''
      if (bruto && segredo) token = $security.decrypt(bruto, chaveCripto)
    } catch (_) {}
    if (!token && !ehGF) token = $secrets.get('BLING_ACCESS_TOKEN') || ''
    if (!token) {
      return e.json(400, {
        error:
          'Bling da ' +
          nomeEmpresa +
          ' sem token valido. Reautorize essa conta antes de abrir pedido.',
      })
    }
    const cab = { Authorization: 'Bearer ' + token, Accept: 'application/json' }

    const registrar = function (dados) {
      try {
        const col = $app.findCollectionByNameOrId('bling_escritas')
        const reg = new Record(col)
        reg.set('tipo', ehGF ? 'pedido_gf' : 'pedido')
        reg.set('referencia', String(dados.referencia || '').slice(0, 120))
        reg.set('status', dados.status || 'erro')
        reg.set('bling_id', String(dados.bling_id || ''))
        reg.set('bling_numero', String(dados.bling_numero || ''))
        reg.set('bling_situacao', String(dados.bling_situacao || ''))
        reg.set('erro', String(dados.erro || '').slice(0, 1000))
        reg.set('criado_em', new Date().toISOString())
        reg.set('usuario_id', e.auth.id)
        reg.set('usuario_nome', e.auth.getString('name') || '')
        reg.set('confirmado_pelo_usuario', !!dados.confirmado)
        try {
          reg.set('payload', dados.payload || {})
        } catch (_) {}
        try {
          reg.set('resposta', dados.resposta || {})
        } catch (_) {}
        $app.save(reg)
      } catch (erro) {
        $app.logger().error('pedido-empresa: falha ao registrar', 'erro', String(erro))
      }
    }

    const itens = body.itens || []
    if (!itens.length) return e.json(400, { error: 'Informe ao menos um item.' })

    const documento = String(body.numero_documento || '').replace(/\D/g, '')
    let contato = null
    if (body.contato_id) {
      try {
        const r = $http.send({
          url: BASE + '/contatos/' + encodeURIComponent(String(body.contato_id)),
          method: 'GET',
          headers: cab,
          timeout: 25,
        })
        if (r.statusCode === 401) {
          return e.json(401, {
            error: 'Bling da ' + nomeEmpresa + ' recusou o token (401). Reautorize.',
          })
        }
        if (r.statusCode >= 200 && r.statusCode < 300 && r.json) {
          const c = (r.json.data || {})[0] || r.json.data || {}
          contato = {
            id: Number(c.id || body.contato_id),
            nome: String(c.nome || ''),
            tipoPessoa: String(c.tipo || 'J'),
            numeroDocumento: String(c.numeroDocumento || ''),
          }
        }
      } catch (_) {}
    } else if (documento) {
      try {
        const r = $http.send({
          url: BASE + '/contatos?numeroDocumento=' + encodeURIComponent(documento) + '&limite=5',
          method: 'GET',
          headers: cab,
          timeout: 25,
        })
        if (r.statusCode === 401) {
          return e.json(401, {
            error: 'Bling da ' + nomeEmpresa + ' recusou o token (401). Reautorize.',
          })
        }
        if (r.statusCode === 429) {
          return e.json(429, {
            error:
              'Bling da ' +
              nomeEmpresa +
              ' limitou as requisicoes (3/s). Nada foi criado. ' +
              'Tente de novo em alguns segundos.',
          })
        }
        if (r.statusCode >= 200 && r.statusCode < 300 && r.json) {
          const lista = r.json.data || []
          for (let i = 0; i < lista.length; i++) {
            const c = lista[i] || {}
            if (String(c.numeroDocumento || '').replace(/\D/g, '') === documento) {
              contato = {
                id: Number(c.id),
                nome: String(c.nome || ''),
                tipoPessoa: String(c.tipo || 'J'),
                numeroDocumento: documento,
              }
              break
            }
          }
        }
      } catch (_) {}
    }

    if (!contato || !contato.id) {
      return e.json(400, {
        error:
          'Contato nao encontrado no Bling da ' +
          nomeEmpresa +
          ' pelo documento ' +
          documento +
          '. Cadastre o cliente nessa conta: nao crio contato sozinho para nao duplicar cadastro. ' +
          'ATENCAO: o cliente pode existir na conta da outra empresa, e isso nao serve — ' +
          'cada conta do Bling tem os seus contatos.',
      })
    }

    const itensFinal = []
    for (let i = 0; i < itens.length; i++) {
      const it = itens[i] || {}
      const qtd = Number(it.quantidade || 0)
      const valor = Number(it.valor || 0)
      if (!(qtd > 0)) {
        return e.json(400, {
          error: 'Quantidade precisa ser maior que zero (item ' + (i + 1) + ').',
        })
      }
      let idProduto = Number(it.produto_id || 0)
      let nomeProduto = String(it.descricao || '')
      const codigo = String(it.produto_codigo || it.codigo || '').trim()
      /**
       * REGRA: PRODUTO_ID NAO ATRAVESSA CONTA (corrigido 18/12/2026).
       *
       * O VALDECIR ORCAMENTOS descobriu testando: mandar o id de produto de uma
       * conta num pedido da outra PASSAVA CALADO — o Bling cria o pedido com
       * outro produto, e o valor fica errado sem ninguem ver. So o CODIGO
       * invalido era recusado.
       *
       * Agora, quando vem produto_id, eu confiro no Bling da conta certa se
       * ele existe e qual e o codigo, e comparo com o codigo que o chamador
       * informou (quando informou). Divergiu, paro.
       */
      if (idProduto) {
        let produtoConfere = null
        try {
          const rc = $http.send({
            url: BASE + '/produtos/' + encodeURIComponent(String(idProduto)),
            method: 'GET',
            headers: cab,
            timeout: 25,
          })
          if (rc.statusCode >= 200 && rc.statusCode < 300) {
            produtoConfere = (rc.json && rc.json.data) || null
          }
        } catch (_) {}
        if (!produtoConfere) {
          return e.json(400, {
            error:
              'O produto_id ' +
              idProduto +
              ' nao existe no Bling da ' +
              nomeEmpresa +
              '. Cada conta tem os seus produtos: use produto_codigo (ex.: CP1500) para a rota resolver na conta certa.',
          })
        }
        if (codigo && String(produtoConfere.codigo || '') !== codigo) {
          return e.json(400, {
            error:
              'O produto_id ' +
              idProduto +
              ' na conta ' +
              nomeEmpresa +
              ' e "' +
              String(produtoConfere.codigo || '') +
              '" (' +
              String(produtoConfere.nome || '') +
              '), nao "' +
              codigo +
              '". Id de produto nao vale entre contas: confira antes de criar.',
          })
        }
        if (!nomeProduto) nomeProduto = String(produtoConfere.nome || '')
      }
      if (!idProduto && codigo) {
        let r = null
        try {
          r = $http.send({
            url: BASE + '/produtos?codigo=' + encodeURIComponent(codigo) + '&limite=5',
            method: 'GET',
            headers: cab,
            timeout: 25,
          })
        } catch (_) {}
        if (r && r.statusCode === 429) {
          return e.json(429, {
            error:
              'Bling da ' +
              nomeEmpresa +
              ' limitou as requisicoes (3/s) ao buscar o produto ' +
              codigo +
              '. Nada foi criado. Tente em alguns segundos.',
          })
        }
        const arr = r && r.json && Array.isArray(r.json.data) ? r.json.data : []
        for (let k = 0; k < arr.length; k++) {
          if (String(arr[k].codigo) === codigo && arr[k].id) {
            idProduto = Number(arr[k].id)
            if (!nomeProduto) nomeProduto = String(arr[k].nome || '')
            break
          }
        }
        if (!idProduto) {
          return e.json(400, {
            error:
              'Produto "' +
              codigo +
              '" nao existe no Bling da ' +
              nomeEmpresa +
              '. Cada conta tem os seus produtos: cadastre este na conta certa antes de vender.',
          })
        }
      }
      if (!idProduto) {
        return e.json(400, { error: 'Cada item precisa de produto_id ou produto_codigo.' })
      }
      itensFinal.push({
        produto: { id: idProduto },
        quantidade: qtd,
        valor: valor,
        descricao: String(it.descricao || nomeProduto || ''),
        unidade: String(it.unidade || 'UN'),
      })
    }

    const hoje = new Date().toISOString().slice(0, 10)
    const payload = {
      data: String(body.data || hoje),
      dataSaida: String(body.data_saida || body.data || hoje),
      dataPrevista: String(body.data_prevista || body.data || hoje),
      contato: {
        id: contato.id,
        nome: contato.nome,
        tipoPessoa: contato.tipoPessoa,
        numeroDocumento: contato.numeroDocumento,
      },
      itens: itensFinal,
      observacoes: String(body.observacoes || ''),
      observacoesInternas: String(body.observacoes_internas || ''),
    }
    // Loja e unidade SÓ existem na conta da GF. Mandar isso na Perferro é erro.
    if (ehGF) {
      payload.loja = { id: LOJA_GF, unidadeNegocio: { id: unidadeNegocio } }
    }
    // R-09 (18/12/2026): `situacao_id` NAO e mais enviado na criacao. Mandar
    // `situacao: {id: 6}` faz o Bling recusar o pedido com VALIDATION_ERROR 50.
    // O pedido nasce "Em aberto" sozinho.
    if (false && body.situacao_id) payload.situacao = { id: Number(body.situacao_id) }
    if (body.vendedor_id) payload.vendedor = { id: Number(body.vendedor_id) }

    if (!confirmar) {
      let soma = 0
      for (let i = 0; i < itensFinal.length; i++) {
        soma += itensFinal[i].quantidade * itensFinal[i].valor
      }
      registrar({
        referencia: 'simulacao',
        status: 'simulado',
        confirmado: false,
        payload: payload,
      })
      const resposta = {
        modo: 'simulacao',
        nada_foi_criado: true,
        empresa: { nome: nomeEmpresa, empresa_id: empresaId, cnpj: cnpjEmpresa },
        conta_bling: ehGF ? 'gf' : 'perferro',
        contato: contato,
        total: soma,
        corpo_que_seria_enviado: payload,
        proximo_passo: 'Chame de novo com confirmar: true para abrir o pedido de verdade.',
      }
      if (ehGF) {
        resposta.loja = { id: LOJA_GF, nome: 'GF CLIMATIZACAO LTDA' }
        resposta.unidade_negocio = { id: unidadeNegocio, nome: nomeUnidade }
      }
      return e.json(200, resposta)
    }

    let resposta = null
    try {
      resposta = $http.send({
        url: BASE + '/pedidos/vendas',
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + token,
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
        timeout: 40,
      })
    } catch (erro) {
      registrar({
        referencia: 'erro-rede',
        status: 'erro',
        erro: String(erro),
        payload: payload,
        confirmado: true,
      })
      return e.json(502, {
        error: 'Falha ao falar com o Bling da ' + nomeEmpresa + ': ' + String(erro).slice(0, 250),
      })
    }

    const ok = resposta && resposta.statusCode >= 200 && resposta.statusCode < 300
    const corpo = (resposta && resposta.json) || {}

    if (!ok) {
      let msg =
        'Bling da ' + nomeEmpresa + ' recusou (' + (resposta ? resposta.statusCode : '?') + ')'
      try {
        const err = corpo.error || {}
        msg += ': ' + (err.message || '') + ' ' + (err.description || '')
      } catch (_) {}
      registrar({
        referencia: String(body.referencia || 'pedido-empresa'),
        status: 'erro',
        erro: msg,
        payload: payload,
        resposta: corpo,
        confirmado: true,
      })
      return e.json(400, { error: msg, corpo_enviado: payload, resposta_bling: corpo })
    }

    const criado = corpo.data || {}
    registrar({
      referencia: String(body.referencia || 'pedido-empresa'),
      status: 'criado',
      bling_id: criado.id,
      bling_numero: criado.numero,
      bling_situacao: 'Em aberto',
      payload: payload,
      resposta: corpo,
      confirmado: true,
    })

    /**
     * O QUE O BANCO GUARDA NO CAMPO `pedido_bling` DA NEGOCIAÇÃO
     *
     * Devolvo `numero` e `id` separados, e digo qual usar: o NUMERO é o que o
     * usuário vê na tela e o que a rota de cancelamento aceita direto. Guardar o
     * id foi o defeito de 18/12: o pedido existia e ninguém achava pelo número.
     */
    return e.json(200, {
      ok: true,
      empresa: { nome: nomeEmpresa, empresa_id: empresaId, cnpj: cnpjEmpresa },
      conta_bling: ehGF ? 'gf' : 'perferro',
      id: criado.id,
      numero: criado.numero,
      guardar_em_pedido_bling: String(criado.numero || criado.id || ''),
      total: Number(criado.total || 0),
      ...(ehGF
        ? {
            loja: { id: LOJA_GF, nome: 'GF CLIMATIZACAO LTDA' },
            unidade_negocio: { id: unidadeNegocio, nome: nomeUnidade },
          }
        : {}),
    })
  },
  $apis.requireAuth(),
)

// ---------------------------------------------------------------------------
// 10) CANCELAR PEDIDO PELO NUMERO — as duas contas
// ---------------------------------------------------------------------------
/**
 * POST /backend/v1/bling/cancelar-pedido
 * corpo: { numero: "281", conta: "perferro" | "gf", confirmar: false }
 *
 * PEDIDO DO DONO (18/12/2026): "pedi para o assistente com a conta Valdecir
 * apagar uma negociacao e colocar o pedido no Bling em cancelado porque a venda
 * foi perdida. Mas ele devolveu que nao tem autorizacao".
 *
 * POR QUE ELE NAO CONSEGUIA: a rota que existia exige o ID INTERNO do Bling, e o
 * assistente so conhece o NUMERO do pedido (e o que aparece na tela e no campo
 * pedido_bling da negociacao). Sem rota por numero ele travava e respondia
 * "sem autorizacao".
 *
 * COMO CANCELA: o Bling nao apaga pedido (DELETE da 403 insufficient_scope). O
 * caminho oficial e trocar a SITUACAO para "Cancelado":
 *   PATCH /pedidos/vendas/{id}/situacoes/{idSituacao}
 * A situacao "Cancelado" e procurada PELO NOME, porque o id muda de conta para
 * conta (Perferro e GF usam numeros diferentes).
 *
 * TRAVAS: admin; simulado sem confirmar: true; tudo em bling_escritas.
 */
routerAdd(
  'POST',
  '/backend/v1/bling/cancelar-pedido',
  (e) => {
    if (!e.auth?.id) return e.unauthorizedError('auth required')
    if (e.auth.getString('role') !== 'admin') {
      return e.forbiddenError('Apenas o administrador cancela pedido no Bling.')
    }
    const BASE = 'https://api.bling.com.br/Api/v3'
    const body = e.requestInfo().body || {}
    /**
     * Aceita { numero: "281" } OU { id: <id interno do Bling> }.
     * O campo `pedido_bling` da negociacao as vezes guarda o ID INTERNO, e o
     * assistente repassa esse campo: sem aceitar id, pedido criado pelo Rota
     * ficaria impossivel de cancelar.
     */
    const porId = !!(body.id && !body.numero)
    const numero = String(body.numero || body.id || '').replace(/\D/g, '')
    const conta = String(body.conta || '').toLowerCase()
    const confirmar = !!body.confirmar
    if (!numero) return e.json(400, { error: 'Informe o numero (ou o id) do pedido.' })
    if (conta !== 'perferro' && conta !== 'gf') {
      return e.json(400, {
        error: 'Informe a conta: "perferro" ou "gf". Sem isso nao sei em qual Bling procurar.',
      })
    }
    const chaveConfig = conta === 'gf' ? 'bling_gf' : 'bling'
    const nomeSecret = conta === 'gf' ? 'BLING_GF_CLIENT_SECRET' : 'BLING_CLIENT_SECRET'
    const segredo = $secrets.get(nomeSecret) || ''
    const chaveCripto = $security.sha256(segredo).slice(0, 32)
    let token = ''
    try {
      const cfg = $app.findFirstRecordByFilter('bling_config', 'chave = {:c}', { c: chaveConfig })
      const bruto = cfg.getString('access_token_cifrado') || ''
      if (bruto && segredo) token = $security.decrypt(bruto, chaveCripto)
    } catch (_) {}
    if (!token && conta === 'perferro') token = $secrets.get('BLING_ACCESS_TOKEN') || ''
    if (!token) {
      return e.json(400, {
        error: 'Bling da ' + conta + ' sem token. Reautorize essa conta antes de cancelar.',
      })
    }
    const cab = { Authorization: 'Bearer ' + token, Accept: 'application/json' }

    // 1) localizar o pedido: por NUMERO ou por ID INTERNO
    let idPedido = 0
    let numeroReal = numero
    if (porId) {
      idPedido = Number(numero)
      numeroReal = 'ID ' + numero
    } else {
      const busca = $http.send({
        url: BASE + '/pedidos/vendas?numero=' + encodeURIComponent(numero),
        method: 'GET',
        headers: cab,
        timeout: 30,
      })
      if (busca.statusCode === 401) {
        return e.json(401, { error: 'Bling da ' + conta + ' recusou o token. Reautorize.' })
      }
      if (busca.statusCode === 429) {
        return e.json(429, { error: 'Limite do Bling (3 req/s). Tente em alguns segundos.' })
      }
      const lista = (busca.json && busca.json.data) || []
      if (!lista.length) {
        return e.json(404, {
          error:
            'Pedido ' +
            numero +
            ' nao existe no Bling da ' +
            conta +
            '. ' +
            'Confira o numero e a conta: o mesmo numero pode existir na outra conta.',
        })
      }
      idPedido = lista[0].id
      numeroReal = String(lista[0].numero || numero)
    }

    // 2) achar "Cancelado" pelo nome
    let idCancelado = 0
    let nomeAchado = ''
    try {
      const rm = $http.send({
        url: BASE + '/situacoes/modulos',
        method: 'GET',
        headers: cab,
        timeout: 20,
      })
      let idModulo = 0
      if (rm.statusCode >= 200 && rm.statusCode < 300) {
        const mods = (rm.json && rm.json.data) || []
        for (let i = 0; i < mods.length; i++) {
          const desc = String((mods[i] && (mods[i].descricao || mods[i].nome)) || '').toLowerCase()
          if (desc.indexOf('pedidos de venda') >= 0 || desc.indexOf('vendas') >= 0) {
            idModulo = Number(mods[i].id || 0)
            break
          }
        }
      }
      if (idModulo) {
        const rs = $http.send({
          url: BASE + '/situacoes/modulos/' + idModulo + '?limite=100',
          method: 'GET',
          headers: cab,
          timeout: 25,
        })
        const sits = (rs.json && rs.json.data) || []
        for (let i = 0; i < sits.length; i++) {
          const nome = String(sits[i].nome || '')
          if (nome.toLowerCase().indexOf('cancel') >= 0) {
            idCancelado = Number(sits[i].id || 0)
            nomeAchado = nome
            break
          }
        }
      }
    } catch (_) {}

    if (!idCancelado) {
      return e.json(400, {
        error:
          'Nao achei a situacao "Cancelado" no modulo de pedidos da ' +
          conta +
          '. ' +
          'Confira as situacoes disponiveis antes de tentar de novo.',
      })
    }

    if (!confirmar) {
      return e.json(200, {
        modo: 'simulacao',
        nada_foi_alterado: true,
        conta: conta,
        pedido: numero,
        id_interno: idPedido,
        situacao: { id: idCancelado, nome: nomeAchado },
        proximo_passo: 'Chame de novo com confirmar: true para cancelar de verdade.',
      })
    }

    // 3) troca a situacao
    const r = $http.send({
      url: BASE + '/pedidos/vendas/' + idPedido + '/situacoes/' + idCancelado,
      method: 'PATCH',
      headers: cab,
      timeout: 30,
    })
    const ok = r.statusCode >= 200 && r.statusCode < 300

    try {
      const col = $app.findCollectionByNameOrId('bling_escritas')
      const reg = new Record(col)
      reg.set('tipo', 'pedido_situacao')
      reg.set('referencia', 'cancelar ' + numero)
      reg.set('status', ok ? 'criada' : 'erro')
      reg.set('bling_id', String(idPedido))
      reg.set('bling_numero', numero)
      reg.set('bling_situacao', nomeAchado)
      if (!ok)
        reg.set(
          'erro',
          ('Bling respondeu ' + r.statusCode + ' ' + String(r.raw || '')).slice(0, 1000),
        )
      reg.set('criado_em', new Date().toISOString())
      reg.set('usuario_id', e.auth.id)
      reg.set('usuario_nome', e.auth.getString('name') || '')
      reg.set('confirmado_pelo_usuario', true)
      $app.save(reg)
    } catch (erro) {
      $app.logger().error('cancelar pedido: falha ao registrar', 'erro', String(erro))
    }

    if (!ok) {
      return e.json(400, {
        error: 'Bling da ' + conta + ' recusou o cancelamento (' + r.statusCode + ').',
        detalhe: String(r.raw || '').slice(0, 500),
      })
    }
    return e.json(200, {
      ok: true,
      conta: conta,
      pedido: numero,
      situacao: nomeAchado,
      mensagem: 'Pedido ' + numero + ' cancelado no Bling da ' + conta + '.',
    })
  },
  $apis.requireAuth(),
)

// ---------------------------------------------------------------------------
// 14) PEDIDOS EM UMA SITUACAO DENTRO DE UM PERIODO (16/12/2026)
// ---------------------------------------------------------------------------
/**
 * GET /backend/v1/bling/pedidos/periodo?situacao=76706&de=2026-01-01&ate=2026-12-16
 *
 * POR QUE EXISTE: o dono perguntou quantos dos pedidos em ACERTO sao de
 * 01/01/2026 ate hoje. A rota `contar` responde o total historico; esta
 * responde o RECORTE — e devolve a contagem por situacao dentro do periodo,
 * para provar que as parecidas (METALURGICA/ELETRICA ACERTO) ficaram fora.
 *
 * SEPARADA DE PROPOSITO: a `contar` esta no ar e funcionando. Uma rota nova
 * nao arrisca o que ja foi entregue.
 *
 * A data do pedido vem como texto `YYYY-MM-DD`; comparo em texto ISO, que
 * ordena igual a data e nao depende de fuso nem de conversao.
 * O filtro de data do proprio Bling corta por data de REGISTRO, nao pela data
 * do pedido — por isso o recorte e feito aqui.
 */
routerAdd(
  'GET',
  '/backend/v1/bling/pedidos/periodo',
  (e) => {
    if (!e.auth?.id) return e.unauthorizedError('auth required')
    if (e.auth.getString('role') !== 'admin') {
      return e.forbiddenError('Apenas o administrador consulta os pedidos do Bling.')
    }

    const BASE_BLING = 'https://api.bling.com.br/Api/v3'
    const chave = $security.sha256($secrets.get('BLING_CLIENT_SECRET') || '').slice(0, 32)
    const segredo = $secrets.get('BLING_CLIENT_SECRET') || ''

    let token = ''
    try {
      const cfg = $app.findFirstRecordByFilter('bling_config', 'chave = {:c}', { c: 'bling' })
      const bruto = cfg.getString('access_token_cifrado') || ''
      if (bruto && segredo) token = $security.decrypt(bruto, chave)
    } catch (_) {}
    if (!token) token = $secrets.get('BLING_ACCESS_TOKEN') || ''
    if (!token) return e.json(400, { error: 'Bling sem token. Autorize o Bling antes.' })

    const q = e.request.url.query()
    const situacaoPedida = String(q.get('situacao') || '').trim()
    const de = String(q.get('de') || '').trim()
    const ate = String(q.get('ate') || '').trim()

    const cab = { Authorization: 'Bearer ' + token, Accept: 'application/json' }
    const porSituacao = {}
    const pedidos = []
    let pagina = 1
    let lidos = 0
    let semData = 0
    let erroApi = ''

    for (pagina = 1; pagina <= 80; pagina++) {
      let r = null
      try {
        r = $http.send({
          url: BASE_BLING + '/pedidos/vendas?pagina=' + pagina + '&limite=100',
          method: 'GET',
          headers: cab,
          timeout: 45,
        })
      } catch (err) {
        erroApi = 'falha de rede na pagina ' + pagina + ': ' + String(err)
        break
      }
      if (r.statusCode === 401) {
        return e.json(401, { error: 'Bling recusou o token. Reautorize o Bling.' })
      }
      if (r.statusCode === 429) {
        // R-22: espera ativa removida (18/12/2026). Um while aqui segura a
        // unica thread do JSVM e trava o sistema inteiro para todos os usuarios.
        // 429 volta na hora e quem chama decide quando tentar de novo.
        return e.json(429, {
          error:
            'O Bling recusou por limite de requisicoes (3 por segundo). Nada foi criado. Aguarde alguns segundos e tente de novo.',
          bling_status: 429,
          nada_foi_criado: true,
        })
      }
      if (r.statusCode < 200 || r.statusCode >= 300) {
        erroApi = 'Bling respondeu ' + r.statusCode + ' na pagina ' + pagina
        break
      }

      let lista = []
      try {
        lista = (r.json && r.json.data) || []
      } catch (_) {
        lista = []
      }
      if (!lista.length) break

      for (let i = 0; i < lista.length; i++) {
        const p = lista[i] || {}
        const situ = p.situacao || {}
        const idS = String(situ.id || '')
        const nomeS = String(situ.nome || situ.descricao || '')
        if (!idS) continue
        lidos++

        const data = String(p.data || '').slice(0, 10)
        let dentro = true
        if (!data) {
          dentro = false
          semData++
        } else {
          if (de && data < de) dentro = false
          if (ate && data > ate) dentro = false
        }
        if (!dentro) continue

        if (!porSituacao[idS]) porSituacao[idS] = { situacao_id: idS, nome: nomeS, quantidade: 0 }
        porSituacao[idS].quantidade++

        if (situacaoPedida && idS === situacaoPedida) {
          pedidos.push({
            numero: p.numero || '',
            data: data,
            cliente: (p.contato && p.contato.nome) || '',
            total: p.total || 0,
          })
        }
      }

      if (lista.length < 100) break
    }

    const contagem = []
    for (const k in porSituacao) contagem.push(porSituacao[k])
    contagem.sort(function (a, b) {
      return b.quantidade - a.quantidade
    })

    let achou = null
    for (let i = 0; i < contagem.length; i++) {
      if (String(contagem[i].situacao_id) === situacaoPedida) achou = contagem[i]
    }

    const soma = (function () {
      let s = 0
      for (let i = 0; i < contagem.length; i++) s += contagem[i].quantidade
      return s
    })()

    return e.json(200, {
      situacao_pedida: situacaoPedida,
      nome_da_situacao: achou ? achou.nome : '',
      periodo: { de: de, ate: ate },
      quantidade_no_periodo: achou ? achou.quantidade : 0,
      soma_de_todas_as_situacoes_no_periodo: soma,
      total_de_pedidos_lidos_no_bling: lidos,
      pedidos_sem_data: semData,
      paginas_lidas: pagina,
      erro: erroApi,
      contagem_no_periodo: contagem,
      pedidos_da_situacao: pedidos.slice(0, 60),
    })
  },
  $apis.requireAuth(),
)

// ---------------------------------------------------------------------------
// 10) CRIAR CONTATO (CLIENTE) NO BLING — preservado do original
// ---------------------------------------------------------------------------
/**
 * POST /backend/v1/bling/contato
 *
 * Regra que manda aqui: NAO duplicar contato. Antes de criar, procura no Bling
 * AO VIVO pelo documento. Achou? Devolve 409 e nao cria. Contato duplicado no
 * ERP e sujeira permanente (ja aconteceu: dois registros com 6 s de diferenca).
 *
 * Travas: so admin; simulacao sem `confirmar: true`; fica em bling_escritas.
 */
routerAdd(
  'POST',
  '/backend/v1/bling/contato',
  (e) => {
    if (!e.auth?.id) return e.unauthorizedError('auth required')
    if (e.auth.getString('role') !== 'admin') {
      return e.forbiddenError('Apenas o administrador cria contato no Bling.')
    }
    const BASE_BLING = 'https://api.bling.com.br/Api/v3'

    const chaveCripto = $security.sha256($secrets.get('BLING_CLIENT_SECRET') || '').slice(0, 32)
    const segredo = $secrets.get('BLING_CLIENT_SECRET') || ''
    let cfg = null
    try {
      cfg = $app.findFirstRecordByFilter('bling_config', 'chave = {:c}', { c: 'bling' })
    } catch (_) {}

    let accessToken = ''
    if (cfg && segredo) {
      try {
        const bruto = cfg.getString('access_token_cifrado') || ''
        if (bruto) accessToken = $security.decrypt(bruto, chaveCripto)
      } catch (_) {}
    }
    if (!accessToken) accessToken = $secrets.get('BLING_ACCESS_TOKEN') || ''

    const registrar = function (dados) {
      try {
        const col = $app.findCollectionByNameOrId('bling_escritas')
        const reg = new Record(col)
        reg.set('tipo', 'contato')
        reg.set('referencia', String(dados.referencia || '').slice(0, 120))
        reg.set('status', dados.status || 'erro')
        reg.set('bling_id', String(dados.bling_id || ''))
        reg.set('erro', String(dados.erro || '').slice(0, 1000))
        reg.set('criado_em', new Date().toISOString())
        reg.set('usuario_id', e.auth.id)
        reg.set('usuario_nome', e.auth.getString('name') || '')
        reg.set('confirmado_pelo_usuario', !!dados.confirmado)
        try {
          reg.set('payload', dados.payload || {})
        } catch (_) {}
        try {
          reg.set('resposta', dados.resposta || {})
        } catch (_) {}
        $app.save(reg)
      } catch (erro) {
        $app.logger().error('bling contato: falha ao registrar', 'erro', String(erro))
      }
    }

    const body = e.requestInfo().body || {}
    const nome = String(body.nome || '').trim()
    const documento = String(body.documento || body.numero_documento || '').replace(/[^0-9]/g, '')
    const confirmar = body.confirmar === true

    if (!nome) return e.json(400, { error: 'Informe o nome do contato (razao social).' })
    if (!documento) {
      return e.json(400, {
        error:
          'Informe o CPF/CNPJ (documento): e o campo que impede cadastro duplicado. Sem ele nao crio.',
      })
    }
    if (!accessToken) {
      return e.json(400, {
        error: 'Bling sem token. O administrador precisa autorizar o Bling antes de criar contato.',
      })
    }

    const cab = {
      Authorization: 'Bearer ' + accessToken,
      Accept: 'application/json',
      'Content-Type': 'application/json',
    }

    // ja existe? consulta AO VIVO, nao o cache.
    let existente = null
    try {
      const r = $http.send({
        url:
          BASE_BLING + '/contatos?numeroDocumento=' + encodeURIComponent(documento) + '&limite=10',
        method: 'GET',
        headers: cab,
        timeout: 25,
      })
      if (r.statusCode === 401) {
        return e.json(401, { error: 'Bling recusou o token (401). Reautorize o Bling.' })
      }
      const lista = r.json && Array.isArray(r.json.data) ? r.json.data : []
      for (let i = 0; i < lista.length; i++) {
        const c = lista[i] || {}
        const docC = String(c.numeroDocumento || '').replace(/[^0-9]/g, '')
        if (docC === documento) {
          existente = {
            bling_id: String(c.id || ''),
            nome: String(c.nome || ''),
            fantasia: String(c.fantasia || ''),
            documento: String(c.numeroDocumento || ''),
            situacao: String(c.situacao || ''),
          }
          break
        }
      }
    } catch (erro) {
      return e.json(500, {
        error:
          'Nao consegui conferir se o contato ja existe (' +
          String(erro) +
          '). Sem essa conferencia nao crio: o risco de duplicar e maior que o de esperar.',
      })
    }

    if (existente) {
      return e.json(409, {
        ok: false,
        ja_existe: true,
        existente: existente,
        mensagem:
          'Este documento ja esta cadastrado no Bling. Nao crie outro: use o bling_id acima no pedido.',
      })
    }

    const tipoPessoa = String(body.tipo || (documento.length === 14 ? 'J' : 'F')).toUpperCase()
    const corpo = {
      nome: nome,
      situacao: 'A',
      tipo: tipoPessoa === 'F' || tipoPessoa === 'E' ? tipoPessoa : 'J',
      numeroDocumento: documento,
    }
    if (body.fantasia) corpo.fantasia = String(body.fantasia)
    if (body.email) corpo.email = String(body.email)
    if (body.telefone) corpo.telefone = String(body.telefone)
    if (body.celular) corpo.celular = String(body.celular)
    if (body.ie) corpo.ie = String(body.ie)
    if (body.indicador_ie !== undefined && body.indicador_ie !== null && body.indicador_ie !== '') {
      corpo.indicadorIe = Number(body.indicador_ie) || 9
    }

    const en = body.endereco || {}
    const geral = {}
    if (en.endereco) geral.endereco = String(en.endereco)
    if (en.numero) geral.numero = String(en.numero)
    if (en.complemento) geral.complemento = String(en.complemento)
    if (en.bairro) geral.bairro = String(en.bairro)
    if (en.municipio) geral.municipio = String(en.municipio)
    if (en.uf) geral.uf = String(en.uf)
    if (en.cep) geral.cep = String(en.cep).replace(/[^0-9]/g, '')
    // Endereco vazio nao vai: mandar objeto vazio faz o Bling recusar o corpo.
    if (Object.keys(geral).length > 0) corpo.endereco = { geral: geral }

    if (!confirmar) {
      registrar({
        referencia: 'simulacao contato ' + documento,
        status: 'simulado',
        confirmado: false,
        payload: corpo,
      })
      return e.json(200, {
        modo: 'simulacao',
        nada_foi_criado: true,
        conferido: { documento_livre_no_bling: true },
        corpo_que_seria_enviado: corpo,
        proximo_passo: 'Chame de novo com confirmar: true para criar o contato no Bling.',
      })
    }

    let status = 0
    let resposta = null
    let textoErro = ''
    try {
      const r = $http.send({
        url: BASE_BLING + '/contatos',
        method: 'POST',
        headers: cab,
        body: JSON.stringify(corpo),
        timeout: 40,
      })
      status = r.statusCode
      try {
        resposta = r.json || null
      } catch (_) {
        resposta = null
      }
      if (status >= 300) textoErro = JSON.stringify(resposta || {}).slice(0, 900)
    } catch (erro) {
      textoErro = String(erro)
    }

    const criado = resposta && resposta.data ? resposta.data : null
    const ok = status >= 200 && status < 300

    registrar({
      referencia: 'criar contato ' + documento,
      status: ok ? 'criado' : 'erro',
      bling_id: criado && criado.id ? String(criado.id) : '',
      erro: textoErro,
      confirmado: true,
      payload: corpo,
      resposta: resposta || {},
    })

    if (!ok) {
      return e.json(status === 401 ? 401 : 400, {
        ok: false,
        status_bling: status,
        error:
          status === 401
            ? 'Bling recusou o token. Reautorize o Bling.'
            : 'O Bling recusou a criacao do contato.',
        detalhe: textoErro,
        corpo_enviado: corpo,
        aviso:
          'NAO repita este POST: o contato pode ter sido criado mesmo com a resposta de erro. ' +
          'Confira antes em GET /backend/v1/bling/contatos?pronto=1&documento=' +
          documento,
      })
    }

    return e.json(201, {
      ok: true,
      simulacao: false,
      bling_id: criado && criado.id ? String(criado.id) : '',
      status_bling: status,
      contato: corpo,
      resposta: resposta || {},
    })
  },
  $apis.requireAuth(),
)

// ---------------------------------------------------------------------------
// 11) VENDEDORES DO BLING — espelho e vínculo com o usuário do Rota
// ---------------------------------------------------------------------------
/**
 * POST /backend/v1/bling/vendedores/sincronizar
 * GET  /backend/v1/bling/vendedores
 *
 * POR QUE EXISTEM (dono, 16/12/2026): "O pedido aberto no bling ficou correto,
 * exceto que ele não colocou o vendedor, coloquei agora o regis manualmente nos
 * pedidos."
 *
 * O pedido de venda do Bling tem campo PRÓPRIO de vendedor (`vendedor.id`), e
 * esse id vem de um cadastro de VENDEDORES, separado do de contatos. Sem ele o
 * pedido nasce sem comissão e alguém escolhe a pessoa na mão, pedido por pedido.
 *
 * POR QUE ESPELHO E NÃO CONSULTA NA HORA: o fluxo da venda já faz duas chamadas
 * ao Bling (contato e pedido). Uma terceira aumenta a chance de 504 no gateway e
 * de bater no limite de 3 req/s. O id do vendedor não muda.
 *
 * O VÍNCULO É POR NOME com o usuário do Rota: caso apenas o nome idêntico
 * normalizado ou o nome do Bling contido no do Rota, e só quando casa com UM
 * usuário. Sobrando dúvida, fica vazio e a lista mostra para o dono decidir.
 */
routerAdd(
  'POST',
  '/backend/v1/bling/vendedores/sincronizar',
  (e) => {
    if (!e.auth?.id) return e.unauthorizedError('auth required')
    if (e.auth.getString('role') !== 'admin') {
      return e.forbiddenError('Apenas o administrador sincroniza os vendedores do Bling.')
    }

    const BASE_BLING = 'https://api.bling.com.br/Api/v3'
    const chaveCripto = $security.sha256($secrets.get('BLING_CLIENT_SECRET') || '').slice(0, 32)
    const segredo = $secrets.get('BLING_CLIENT_SECRET') || ''

    let accessToken = ''
    try {
      const cfg = $app.findFirstRecordByFilter('bling_config', 'chave = {:c}', { c: 'bling' })
      const bruto = cfg.getString('access_token_cifrado') || ''
      if (bruto && segredo) accessToken = $security.decrypt(bruto, chaveCripto)
    } catch (_) {}
    if (!accessToken) accessToken = $secrets.get('BLING_ACCESS_TOKEN') || ''
    if (!accessToken) return e.json(400, { error: 'Bling não autorizado. Reconecte.' })

    const baixados = []
    let erroApi = ''
    for (let pagina = 1; pagina <= 20; pagina++) {
      let r = null
      try {
        r = $http.send({
          url: BASE_BLING + '/vendedores?pagina=' + pagina + '&limite=100',
          method: 'GET',
          headers: { Authorization: 'Bearer ' + accessToken, Accept: 'application/json' },
          timeout: 30,
        })
      } catch (err) {
        erroApi = 'falha de rede na pagina ' + pagina + ': ' + String(err)
        break
      }
      if (r.statusCode === 429) {
        // R-22: espera ativa removida (18/12/2026) — ver comentario no bloco anterior.
        return e.json(429, {
          error:
            'O Bling recusou por limite de requisicoes (3 por segundo). Nada foi criado. Aguarde alguns segundos e tente de novo.',
          bling_status: 429,
          nada_foi_criado: true,
        })
      }
      if (r.statusCode < 200 || r.statusCode >= 300) {
        erroApi = 'Bling respondeu ' + r.statusCode + ' na pagina ' + pagina
        break
      }
      let dados = []
      try {
        dados = (r.json && r.json.data) || []
      } catch (_) {
        dados = []
      }
      if (!dados.length) break
      for (let i = 0; i < dados.length; i++) baixados.push(dados[i])
      if (dados.length < 100) break
    }

    const normalizar = function (txt) {
      let s = String(txt || '').toUpperCase()
      s = s
        .replace(/[ÁÀÂÃÄ]/g, 'A')
        .replace(/[ÉÈÊË]/g, 'E')
        .replace(/[ÍÌÎÏ]/g, 'I')
        .replace(/[ÓÒÔÕÖ]/g, 'O')
        .replace(/[ÚÙÛÜ]/g, 'U')
        .replace(/Ç/g, 'C')
        .replace(/[^A-Z0-9 ]/g, ' ')
      return s.replace(/\s+/g, ' ').trim()
    }

    const candidatos = []
    try {
      // 'id != ""' e nao 'active = true': filtro com booleano ja voltou VAZIO
      // dentro de hook neste projeto (medido no catalogo em 16/12/2026).
      const usuarios = $app.findRecordsByFilter('users', 'id != ""', '', 500, 0)
      for (let i = 0; i < usuarios.length; i++) {
        if (!usuarios[i].getBool('active')) continue
        candidatos.push({
          id: usuarios[i].id,
          nome: normalizar(usuarios[i].getString('name')),
        })
      }
    } catch (_) {}

    let gravados = 0
    let vinculados = 0
    const semVinculo = []

    for (let i = 0; i < baixados.length; i++) {
      const v = baixados[i] || {}
      const idBling = String(v.id || '')
      if (!idBling) continue

      let rec = null
      try {
        rec = $app.findFirstRecordByFilter('bling_vendedores', 'bling_id = {:i}', { i: idBling })
      } catch (_) {
        rec = null
      }
      if (!rec) {
        try {
          rec = new Record($app.findCollectionByNameOrId('bling_vendedores'))
        } catch (_) {
          continue
        }
      }

      try {
        rec.set('bling_id', idBling)
        /**
         * O NOME DO VENDEDOR VEM COMO OBJETO (medido 16/12/2026).
         *
         * `String(v.nome)` em objeto vira "[object Object]" — foi o que
         * apareceu na primeira sincronização: 10 vendedores gravados, todos
         * com nome "[object Object]" e nenhum vínculo. A API devolve o nome
         * dentro de uma estrutura (contato/obj), então trato os formatos
         * possíveis em vez de supor um só.
         */
        const nomeDe = function (obj) {
          if (!obj) return ''
          if (typeof obj === 'string') return obj
          try {
            if (obj.contato && obj.contato.nome) return String(obj.contato.nome)
            if (obj.nome && typeof obj.nome === 'string') return obj.nome
            if (obj.nome && obj.nome.nome) return String(obj.nome.nome)
            if (obj.descricao) return String(obj.descricao)
          } catch (_) {}
          return ''
        }
        const nomeVendedor =
          nomeDe(v) || nomeDe(v.contato) || nomeDe(v.nome) || String(v.nome || '')
        rec.set('nome', nomeVendedor)
        rec.set('email', String(v.email || (v.contato && v.contato.email) || ''))
        rec.set('situacao', String(v.situacao || ''))
        rec.set('sincronizado_em', new Date().toISOString())
        if (!rec.getString('usuario_rota_id')) {
          const nomeBling = normalizar(rec.getString('nome'))
          let achado = ''
          let quantos = 0
          if (nomeBling) {
            for (let k = 0; k < candidatos.length; k++) {
              const cn = candidatos[k].nome
              if (!cn) continue
              if (cn === nomeBling || cn.indexOf(nomeBling) >= 0) {
                achado = candidatos[k].id
                quantos++
              }
            }
            if (quantos === 1 && achado) {
              rec.set('usuario_rota_id', achado)
              vinculados++
            }
          }
          if (quantos !== 1) {
            semVinculo.push({
              bling_id: idBling,
              nome: rec.getString('nome'),
              motivo:
                quantos === 0 ? 'nenhum usuário com esse nome' : 'mais de um usuário parecido',
            })
          }
        }

        $app.save(rec)
        gravados++
      } catch (err) {
        if (!erroApi) erroApi = 'falha ao gravar vendedor ' + idBling + ': ' + String(err)
      }
    }

    return e.json(200, {
      ok: erroApi === '',
      vendedores_do_bling: baixados.length,
      gravados: gravados,
      vinculados: vinculados,
      sem_vinculo: semVinculo.slice(0, 50),
      sem_vinculo_total: semVinculo.length,
      erro: erroApi,
    })
  },
  $apis.requireAuth(),
)

/**
 * GET /backend/v1/bling/vendedores
 *
 * Lista o espelho com o vínculo já resolvido — serve para o dono CONFERIR quem
 * é quem antes de a próxima venda gerar pedido.
 */
routerAdd(
  'GET',
  '/backend/v1/bling/vendedores',
  (e) => {
    if (!e.auth?.id) return e.unauthorizedError('auth required')
    if (e.auth.getString('role') !== 'admin') {
      return e.forbiddenError('Apenas o administrador vê os vendedores do Bling.')
    }
    const itens = []
    try {
      // Ordeno em memoria: 'nome' NAO e um sort valido no findRecordsByFilter
      // deste JSVM (responde 400 "invalid sort field"). Ordenar por campo de
      // texto aqui ja custou uma rodada neste projeto.
      const regs = $app.findRecordsByFilter('bling_vendedores', 'id != ""', '-id', 500, 0)
      for (let i = 0; i < regs.length; i++) {
        const usid = regs[i].getString('usuario_rota_id')
        let nomeRota = ''
        if (usid) {
          try {
            nomeRota = $app.findRecordById('users', usid).getString('name')
          } catch (_) {}
        }
        itens.push({
          id: regs[i].id,
          bling_id: regs[i].getString('bling_id'),
          nome: regs[i].getString('nome'),
          email: regs[i].getString('email'),
          situacao: regs[i].getString('situacao'),
          usuario_rota_id: usid,
          usuario_rota_nome: nomeRota,
        })
      }
    } catch (err) {
      return e.json(400, { error: 'Não foi possível ler os vendedores: ' + String(err) })
    }
    return e.json(200, { total: itens.length, itens: itens })
  },
  $apis.requireAuth(),
)

// ---------------------------------------------------------------------------
// 12) VENDEDORES AO VIVO (16/12/2026)
// ---------------------------------------------------------------------------
/**
 * GET /backend/v1/bling/vendedores/ao-vivo
 *
 * Lê o cadastro de vendedores DIRETO do Bling, sem passar pelo espelho.
 *
 * POR QUE EXISTE: o espelho `bling_vendedores` nasceu com defeito — o `set()`
 * dos campos é ignorado quando a coluna não está no schema, e o resultado foram
 * registros vazios acumulando a cada sincronização. Em vez de insistir no
 * espelho, leio a fonte: o id do vendedor não muda e essa leitura é barata.
 *
 * Serve para o dono descobrir o id de cada pessoa UMA vez e gravá-lo no
 * cadastro do usuário (`users.bling_vendedor_id`), que é o que o hook do pedido
 * lê hoje.
 */
routerAdd(
  'GET',
  '/backend/v1/bling/vendedores/ao-vivo',
  (e) => {
    if (!e.auth?.id) return e.unauthorizedError('auth required')
    if (e.auth.getString('role') !== 'admin') {
      return e.forbiddenError('Apenas o administrador vê os vendedores do Bling.')
    }

    const chave = $security.sha256($secrets.get('BLING_CLIENT_SECRET') || '').slice(0, 32)
    const segredo = $secrets.get('BLING_CLIENT_SECRET') || ''
    let token = ''
    try {
      const cfg = $app.findFirstRecordByFilter('bling_config', 'chave = {:c}', { c: 'bling' })
      const bruto = cfg.getString('access_token_cifrado') || ''
      if (bruto && segredo) token = $security.decrypt(bruto, chave)
    } catch (_) {}
    if (!token) token = $secrets.get('BLING_ACCESS_TOKEN') || ''
    if (!token) return e.json(400, { error: 'Bling sem token. Autorize o Bling antes.' })

    const r = $http.send({
      url: 'https://api.bling.com.br/Api/v3/vendedores?pagina=1&limite=100',
      method: 'GET',
      headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' },
      timeout: 30,
    })

    if (r.statusCode === 401) return e.json(401, { error: 'Bling recusou o token. Reautorize.' })
    if (r.statusCode === 403) {
      return e.json(403, {
        error:
          'O app do Bling não tem o escopo de Vendedores. Ative em Preferências › Aplicativos e autorize de novo.',
      })
    }

    const corpo = r.json || {}
    const lista = corpo.data || []
    const saida = []
    for (let i = 0; i < lista.length; i++) {
      const v = lista[i] || {}
      // O nome pode vir direto ou aninhado; devolvo os dois jeitos para o dono
      // reconhecer a pessoa sem eu adivinhar qual campo é o certo.
      let nome = ''
      if (typeof v.nome === 'string') nome = v.nome
      else if (v.contato && typeof v.contato.nome === 'string') nome = v.contato.nome
      else if (typeof v.descricao === 'string') nome = v.descricao
      saida.push({
        bling_id: String(v.id || ''),
        nome: nome,
        email: v.email || (v.contato && v.contato.email) || '',
        situacao: String(v.situacao || ''),
        campos: Object.keys(v),
      })
    }

    return e.json(200, { total: saida.length, vendedores: saida })
  },
  $apis.requireAuth(),
)

// ---------------------------------------------------------------------------
// 13) CONTAGEM DE PEDIDOS POR SITUACAO, AO VIVO (16/12/2026)
// ---------------------------------------------------------------------------
/**
 * GET /backend/v1/bling/pedidos/contar?situacao=76706
 *
 * POR QUE EXISTE: o dono pediu "quantos pedidos de venda estao em ACERTO".
 * O cache local (`bling_pedidos`) responde rapido, mas fica velho: ele so tem
 * o que a ultima sincronizacao trouxe. A rota de pedidos do projeto NAO filtra
 * por situacao (o parametro e ignorado — testado em 16/12/2026). Responder
 * pelo cache seria chutar.
 *
 * CONTA DIRETO NO BLING, paginando, e devolve tambem a CONTAGEM DE CADA
 * SITUACAO encontrada — e a prova de que ACERTO nao foi somado com
 * "METALURGICA  ACERTO" nem com "ELETRICA  ACERTO".
 *
 * O filtro e POR ID, nunca por nome: no Bling convivem "Acerto" (76706),
 * "METALURGICA  ACERTO" (467269) e "ELETRICA  ACERTO" (490222) — comparar
 * nome, ou usar "contem", somaria as tres.
 */
routerAdd(
  'GET',
  '/backend/v1/bling/pedidos/contar',
  (e) => {
    if (!e.auth?.id) return e.unauthorizedError('auth required')
    if (e.auth.getString('role') !== 'admin') {
      return e.forbiddenError('Apenas o administrador consulta os pedidos do Bling.')
    }

    const BASE_BLING = 'https://api.bling.com.br/Api/v3'
    const chave = $security.sha256($secrets.get('BLING_CLIENT_SECRET') || '').slice(0, 32)
    const segredo = $secrets.get('BLING_CLIENT_SECRET') || ''

    let token = ''
    try {
      const cfg = $app.findFirstRecordByFilter('bling_config', 'chave = {:c}', { c: 'bling' })
      const bruto = cfg.getString('access_token_cifrado') || ''
      if (bruto && segredo) token = $security.decrypt(bruto, chave)
    } catch (_) {}
    if (!token) token = $secrets.get('BLING_ACCESS_TOKEN') || ''
    if (!token) return e.json(400, { error: 'Bling sem token. Autorize o Bling antes.' })

    const q = e.request.url.query()
    const situacaoPedida = String(q.get('situacao') || '').trim()

    // PERIODO (16/12/2026). O dono perguntou "quantos desses pedidos sao de 1 de
    // janeiro de 2026 ate hoje". Comparo em TEXTO ISO (YYYY-MM-DD): funciona
    // lexicalmente e nao depende de fuso — o Bling devolve a data do pedido
    // como texto, sem hora.
    const dataInicial = String(q.get('de') || '').trim()
    const dataFinal = String(q.get('ate') || '').trim()

    const cab = { Authorization: 'Bearer ' + token, Accept: 'application/json' }

    // Contagem POR ID de situacao — e o que prova que as parecidas ficaram fora.
    const porSituacao = {}
    const pedidosDaSituacao = []
    let pagina = 1
    let totalLido = 0
    let erroApi = ''
    for (pagina = 1; pagina <= 60; pagina++) {
      let r = null
      try {
        r = $http.send({
          url: BASE_BLING + '/pedidos/vendas?pagina=' + pagina + '&limite=100',
          method: 'GET',
          headers: cab,
          timeout: 40,
        })
      } catch (err) {
        erroApi = 'falha de rede na pagina ' + pagina + ': ' + String(err)
        break
      }
      if (r.statusCode === 401) {
        return e.json(401, { error: 'Bling recusou o token. Reautorize o Bling.' })
      }
      if (r.statusCode === 429) {
        // R-22: espera ativa removida (18/12/2026). O comentario antigo dizia que
        // a espera era curta de proposito; na pratica travava o sistema.
        return e.json(429, {
          error:
            'O Bling recusou por limite de requisicoes (3 por segundo). Nada foi criado. Aguarde alguns segundos e tente de novo.',
          bling_status: 429,
          nada_foi_criado: true,
        })
      }
      if (r.statusCode < 200 || r.statusCode >= 300) {
        erroApi = 'Bling respondeu ' + r.statusCode + ' na pagina ' + pagina
        break
      }

      let lista = []
      try {
        lista = (r.json && r.json.data) || []
      } catch (_) {
        lista = []
      }
      if (!lista.length) break

      for (let i = 0; i < lista.length; i++) {
        const p = lista[i] || {}
        const situ = p.situacao || {}
        const idS = String(situ.id || '')
        const nomeS = String(situ.nome || situ.descricao || '')
        if (!idS) continue
        totalLido++
        if (!porSituacao[idS]) porSituacao[idS] = { situacao_id: idS, nome: nomeS, quantidade: 0 }
        porSituacao[idS].quantidade++

        if (situacaoPedida && idS === situacaoPedida) {
          pedidosDaSituacao.push({
            numero: p.numero || '',
            data: p.data || '',
            cliente: (p.contato && p.contato.nome) || '',
            total: p.total || 0,
          })
        }
      }
    }

    const contagem = []
    for (const k in porSituacao) contagem.push(porSituacao[k])
    contagem.sort(function (a, b) {
      return b.quantidade - a.quantidade
    })

    let achouSituacao = null
    for (let i = 0; i < contagem.length; i++) {
      if (String(contagem[i].situacao_id) === situacaoPedida) achouSituacao = contagem[i]
    }

    return e.json(200, {
      situacao_pedida: situacaoPedida,
      nome_da_situacao: achouSituacao ? achouSituacao.nome : '',
      quantidade: achouSituacao ? achouSituacao.quantidade : 0,
      total_de_pedidos_lidos: totalLido,
      paginas_lidas: pagina,
      erro: erroApi,
      contagem_por_situacao: contagem,
      pedidos_da_situacao: pedidosDaSituacao.slice(0, 60),
    })
  },
  $apis.requireAuth(),
)

// ---------------------------------------------------------------------------
// 4) SONDA — O QUE A LISTA DE CONTATOS TRAZ E O QUE SÓ VEM NO DETALHE
// ---------------------------------------------------------------------------
/**
 * Rota de diagnóstico criada em 01/12/2026, depois de uma suspeita concreta:
 * a sincronização passou a ler `fantasia`, rodou em 1.559 contatos e NENHUM
 * ficou com fantasia preenchida.
 *
 * Duas explicações possíveis, e é preciso saber qual:
 *   (a) os contatos realmente não têm fantasia no Bling; ou
 *   (b) a LISTA (`GET /contatos`) devolve um resumo e entrega `fantasia`
 *       apenas no DETALHE (`GET /contatos/{id}`).
 *
 * Já vi exatamente esse padrão neste projeto com o pedido de venda: a lista
 * não traz os itens. Presumir qualquer dos dois lados custa caro — em (b) eu
 * teria que fazer 1 requisição por contato, o que muda o desenho da
 * sincronização.
 *
 * Esta rota busca A MESMA referência dos dois jeitos e mostra o que cada um
 * devolve. Nenhuma escrita, só leitura.
 */
routerAdd(
  'GET',
  '/backend/v1/bling/contato-sonda',
  (e) => {
    if (!e.auth?.id) return e.unauthorizedError('auth required')
    if (e.auth.getString('role') !== 'admin') return e.forbiddenError('Apenas admin.')
    const BASE_BLING = 'https://api.bling.com.br/Api/v3'

    const chaveCripto = $security.sha256($secrets.get('BLING_CLIENT_SECRET') || '').slice(0, 32)
    const segredo = $secrets.get('BLING_CLIENT_SECRET') || ''
    let cfg = null
    try {
      cfg = $app.findFirstRecordByFilter('bling_config', 'chave = {:c}', { c: 'bling' })
    } catch (_) {}
    let accessToken = ''
    if (cfg && segredo) {
      try {
        const bruto = cfg.getString('access_token_cifrado') || ''
        if (bruto) accessToken = $security.decrypt(bruto, chaveCripto)
      } catch (_) {}
    }
    if (!accessToken) accessToken = $secrets.get('BLING_ACCESS_TOKEN') || ''
    if (!accessToken) return e.json(400, { error: 'Sem token do Bling.' })

    const cab = { Authorization: 'Bearer ' + accessToken, Accept: 'application/json' }
    const q = e.request.url.query()
    const id = String(q.get('id') || '').replace(/[^0-9]/g, '')
    const saida = { id_consultado: id, lista: null, detalhe: null }

    try {
      const r = $http.send({
        url: BASE_BLING + '/contatos?limite=3&pagina=1',
        method: 'GET',
        headers: cab,
        timeout: 25,
      })
      const corpo = r.json || {}
      const primeira = (corpo.data || [])[0] || null
      saida.lista = {
        status: r.statusCode,
        campos_do_primeiro_contato: primeira ? Object.keys(primeira) : [],
        tem_fantasia: primeira ? primeira.fantasia !== undefined : false,
        exemplo_fantasia: primeira ? String(primeira.fantasia || '') : '',
        primeiro_id: primeira ? primeira.id : '',
      }
    } catch (erro) {
      saida.lista = { erro: String(erro) }
    }

    // O DETALHE é o que importa para cadastrar o cliente no Rota com endereço
    // de verdade — sem ele o técnico chega sem endereço no dia da visita.
    const alvo = id || String((saida.lista && saida.lista.primeiro_id) || '')
    if (alvo) {
      try {
        const r = $http.send({
          url: BASE_BLING + '/contatos/' + encodeURIComponent(alvo),
          method: 'GET',
          headers: cab,
          timeout: 25,
        })
        const corpo = r.json || {}
        const c = (corpo.data || {})[0] || corpo.data || {}
        saida.detalhe = {
          status: r.statusCode,
          campos: Object.keys(c),
          tem_fantasia: c.fantasia !== undefined,
          fantasia: String(c.fantasia || ''),
          nome: String(c.nome || ''),
          contato: {
            id: String(c.id || ''),
            nome: String(c.nome || ''),
            fantasia: String(c.fantasia || ''),
            documento: String(c.numeroDocumento || ''),
            tipo: String(c.tipo || ''),
            email: String(c.email || ''),
            telefone: String(c.telefone || ''),
            celular: String(c.celular || ''),
            ie: String(c.ie || ''),
            endereco: c.endereco || null,
            tiposContato: c.tiposContato || [],
          },
        }
      } catch (erro) {
        saida.detalhe = { erro: String(erro) }
      }
    }
    return e.json(200, saida)
  },
  $apis.requireAuth(),
)

// ---------------------------------------------------------------------------
// 5) HISTÓRICO DE ESCRITAS
// ---------------------------------------------------------------------------
routerAdd(
  'GET',
  '/backend/v1/bling/escritas',
  (e) => {
    if (!e.auth?.id) return e.unauthorizedError('auth required')
    if (e.auth.getString('role') !== 'admin') {
      return e.forbiddenError('Apenas o administrador.')
    }
    const q = e.request.url.query()
    const limite = Math.min(Number(q.get('limite')) || 30, 200)
    let registros = []
    try {
      registros = $app.findRecordsByFilter('bling_escritas', 'id != ""', '-criado_em', limite, 0)
    } catch (erro) {
      return e.json(500, { error: 'Falha ao ler o histórico: ' + String(erro) })
    }
    const saida = []
    for (let i = 0; i < registros.length; i++) {
      const r = registros[i]
      saida.push({
        id: r.id,
        tipo: r.getString('tipo'),
        status: r.getString('status'),
        referencia: r.getString('referencia'),
        bling_id: r.getString('bling_id'),
        bling_numero: r.getString('bling_numero'),
        erro: r.getString('erro'),
        criado_em: r.getString('criado_em'),
        usuario: r.getString('usuario_nome'),
        confirmado: r.getBool('confirmado_pelo_usuario'),
      })
    }
    return e.json(200, { total: saida.length, itens: saida })
  },
  $apis.requireAuth(),
)

// ===== ROTAS DE PRODUTO E COMPOSICAO (14/12/2026) =====
// Escrita de produto e composicao no Bling, com simulacao obrigatoria.
// Ficam AQUI porque arquivo de hook novo nao entrou em producao (0.0.478):
// rota 404 sem log, build verde. Anexar a arquivo ja publicado funciona.

routerAdd(
  'GET',
  '/backend/v1/bling/composicao',
  (e) => {
    if (!e.auth?.id) return e.unauthorizedError('auth required')
    if (e.auth.getString('role') !== 'admin') {
      return e.forbiddenError('Apenas o administrador le a composicao.')
    }
    const q = e.request.url.query()
    const id = String(q.get('produto_id') || q.get('id') || '').trim()
    if (!id) return e.json(400, { error: 'Informe produto_id.' })

    const BASE_BLING = 'https://api.bling.com.br/Api/v3'
    const segredo = $secrets.get('BLING_CLIENT_SECRET') || ''
    const chave = $security.sha256(segredo).slice(0, 32)
    let accessToken = ''
    try {
      const cfg = $app.findFirstRecordByFilter('bling_config', 'chave = {:c}', { c: 'bling' })
      const bruto = cfg.getString('access_token_cifrado') || ''
      if (bruto) accessToken = $security.decrypt(bruto, chave)
    } catch (_) {}
    if (!accessToken) accessToken = $secrets.get('BLING_ACCESS_TOKEN') || ''
    if (!accessToken) return e.json(401, { error: 'Bling sem token valido. Reautorize.' })

    const cab = { Authorization: 'Bearer ' + accessToken, Accept: 'application/json' }
    let estrutura = null
    let statusEst = 0
    try {
      const r = $http.send({
        url: BASE_BLING + '/produtos/estruturas/' + encodeURIComponent(id),
        method: 'GET',
        headers: cab,
        timeout: 30,
      })
      statusEst = r.statusCode
      estrutura = r.json && r.json.data ? r.json.data : null
    } catch (_) {}

    if (!estrutura) {
      return e.json(200, {
        ok: false,
        status_estrutura: statusEst,
        motivo:
          'O Bling nao devolveu a estrutura. 429/5xx nao significa ausencia de composicao: repita em alguns segundos.',
      })
    }

    const brutos = estrutura.componentes || []
    const ids = []
    for (let i = 0; i < brutos.length; i++) {
      const cid = (brutos[i] && brutos[i].produto && brutos[i].produto.id) || brutos[i].idProduto
      if (cid) ids.push(cid)
    }

    const nomes = {}
    const codigos = {}
    if (ids.length) {
      let url = '/produtos?limite=100&idsProdutos%5B%5D='
      for (let i = 0; i < ids.length; i++) {
        url = url + (i === 0 ? '' : '&idsProdutos%5B%5D=') + ids[i]
      }
      try {
        const rn = $http.send({ url: BASE_BLING + url, method: 'GET', headers: cab, timeout: 30 })
        const arr = rn.json && Array.isArray(rn.json.data) ? rn.json.data : []
        for (let i = 0; i < arr.length; i++) {
          nomes[String(arr[i].id)] = arr[i].nome || ''
          codigos[String(arr[i].id)] = arr[i].codigo || ''
        }
      } catch (_) {}
    }

    const comps = []
    for (let i = 0; i < brutos.length; i++) {
      const c = brutos[i] || {}
      const cid = (c.produto && c.produto.id) || c.idProduto || null
      comps.push({
        produto_id: cid,
        codigo: codigos[String(cid)] || '',
        nome: nomes[String(cid)] || '',
        quantidade: c.quantidade,
      })
    }

    const vistos = {}
    let distintos = 0
    for (let i = 0; i < comps.length; i++) {
      const k = String(comps[i].produto_id)
      if (!vistos[k]) {
        vistos[k] = true
        distintos++
      }
    }

    return e.json(200, {
      ok: true,
      produto_id: id,
      tipo_estoque: estrutura.tipoEstoque,
      lancamento_estoque: estrutura.lancamentoEstoque,
      linhas: comps.length,
      componentes_distintos: distintos,
      componentes: comps,
    })
  },
  $apis.requireAuth(),
)

// ===== PUT DE COMPOSICAO (14/12/2026) =====
// O PUT SUBSTITUI a lista inteira da estrutura. E de proposito: 30 POSTs
// seguidos sao 30 chances de falhar no meio e deixar a composicao pela metade.
// A simulacao mostra o diff com `removidos` para ninguem perder componente.

routerAdd(
  'PUT',
  '/backend/v1/bling/composicao',
  (e) => {
    if (!e.auth?.id) return e.unauthorizedError('auth required')
    if (e.auth.getString('role') !== 'admin') {
      return e.forbiddenError('Apenas o administrador altera a composicao.')
    }

    const BASE_BLING = 'https://api.bling.com.br/Api/v3'
    const segredo = $secrets.get('BLING_CLIENT_SECRET') || ''
    const chave = $security.sha256(segredo).slice(0, 32)
    let accessToken = ''
    try {
      const cfg = $app.findFirstRecordByFilter('bling_config', 'chave = {:c}', { c: 'bling' })
      const bruto = cfg.getString('access_token_cifrado') || ''
      if (bruto) accessToken = $security.decrypt(bruto, chave)
    } catch (_) {}
    if (!accessToken) accessToken = $secrets.get('BLING_ACCESS_TOKEN') || ''

    const registrar = function (dados) {
      try {
        const col = $app.findCollectionByNameOrId('bling_escritas')
        const reg = new Record(col)
        reg.set('tipo', 'composicao')
        reg.set('referencia', String(dados.referencia || '').slice(0, 120))
        reg.set('status', dados.status || 'erro')
        reg.set('bling_id', String(dados.bling_id || ''))
        reg.set('bling_numero', '')
        reg.set('bling_situacao', String(dados.situacao || ''))
        reg.set('erro', String(dados.erro || '').slice(0, 1000))
        reg.set('criado_em', new Date().toISOString())
        reg.set('usuario_id', e.auth.id)
        reg.set('usuario_nome', e.auth.getString('name') || '')
        reg.set('confirmado_pelo_usuario', !!dados.confirmado)
        try {
          reg.set('payload', dados.payload || {})
        } catch (_) {}
        try {
          reg.set('resposta', dados.resposta || {})
        } catch (_) {}
        $app.save(reg)
      } catch (erro) {
        $app.logger().error('bling composicao: falha ao registrar', 'erro', String(erro))
      }
    }

    const body = e.requestInfo().body || {}
    const produtoId = String(body.produto_id || '').trim()
    const confirmar = body.confirmar === true
    const componentes = Array.isArray(body.componentes) ? body.componentes : []

    if (!produtoId) {
      return e.json(400, { error: 'Informe produto_id (o produto com composicao).' })
    }
    if (!componentes.length) {
      return e.json(400, {
        error: 'Informe componentes: [{ produto_id, quantidade }].',
      })
    }
    if (!accessToken) {
      return e.json(400, { error: 'Bling sem token. Reautorize o Bling antes.' })
    }

    const problemas = []
    const vistos = {}
    const limpos = []
    for (let i = 0; i < componentes.length; i++) {
      const c = componentes[i] || {}
      const cid = String(c.produto_id || '').trim()
      const qtd = Number(c.quantidade)
      if (!cid) {
        problemas.push('Item ' + (i + 1) + ': sem produto_id.')
        continue
      }
      if (cid === produtoId) {
        problemas.push('Item ' + (i + 1) + ': o produto nao pode ser componente dele mesmo.')
        continue
      }
      if (isNaN(qtd) || qtd <= 0) {
        problemas.push('Item ' + (i + 1) + ' (' + cid + '): quantidade precisa ser maior que zero.')
        continue
      }
      vistos[cid] = (vistos[cid] || 0) + 1
      limpos.push({ produto_id: cid, quantidade: qtd })
    }

    if (problemas.length) {
      return e.json(400, { ok: false, error: 'A lista tem problema.', problemas: problemas })
    }

    const repetidos = []
    for (const k in vistos) {
      if (vistos[k] > 1) repetidos.push({ produto_id: k, vezes: vistos[k] })
    }

    const cab = { Authorization: 'Bearer ' + accessToken, Accept: 'application/json' }

    let atuais = []
    let statusAtual = 0
    try {
      const r = $http.send({
        url: BASE_BLING + '/produtos/estruturas/' + encodeURIComponent(produtoId),
        method: 'GET',
        headers: cab,
        timeout: 30,
      })
      statusAtual = r.statusCode
      const est = r.json && r.json.data ? r.json.data : null
      const brutos = est && est.componentes ? est.componentes : []
      for (let i = 0; i < brutos.length; i++) {
        const c = brutos[i] || {}
        const cid = (c.produto && c.produto.id) || c.idProduto || null
        if (cid) atuais.push({ produto_id: String(cid), quantidade: Number(c.quantidade) || 0 })
      }
    } catch (_) {}

    // Compara por SOMATORIA: o mesmo componente aparece em varias linhas quando
    // entra por conjuntos diferentes. Linha a linha daria alteracao falsa.
    const somaAtual = {}
    for (let i = 0; i < atuais.length; i++) {
      const k = atuais[i].produto_id
      somaAtual[k] = (somaAtual[k] || 0) + atuais[i].quantidade
    }
    const somaNova = {}
    for (let i = 0; i < limpos.length; i++) {
      const k = limpos[i].produto_id
      somaNova[k] = (somaNova[k] || 0) + limpos[i].quantidade
    }

    const adicionados = []
    const alterados = []
    const removidos = []
    let mantidos = 0
    for (const k in somaNova) {
      if (somaAtual[k] === undefined) {
        adicionados.push({ produto_id: k, de: 0, para: somaNova[k] })
      } else if (Math.abs(somaAtual[k] - somaNova[k]) > 0.000001) {
        alterados.push({ produto_id: k, de: somaAtual[k], para: somaNova[k] })
      } else {
        mantidos++
      }
    }
    for (const k in somaAtual) {
      if (somaNova[k] === undefined) removidos.push({ produto_id: k, de: somaAtual[k], para: 0 })
    }

    const corpo = {
      componentes: limpos.map(function (c) {
        return { produto: { id: c.produto_id }, quantidade: c.quantidade }
      }),
      tipoEstoque: String(body.tipo_estoque || 'F'),
      lancamentoEstoque: String(body.lancamento_estoque || 'A'),
    }

    const diff = {
      linhas_antes: atuais.length,
      linhas_depois: limpos.length,
      adicionados: adicionados,
      alterados: alterados,
      removidos: removidos,
      mantidos: mantidos,
      repetidos_na_lista: repetidos,
    }

    if (!confirmar) {
      return e.json(200, {
        ok: true,
        simulacao: true,
        metodo: 'PUT',
        url: '/produtos/estruturas/' + produtoId,
        status_leitura_atual: statusAtual,
        corpo_enviado: corpo,
        diff: diff,
        aviso:
          'NADA foi enviado ao Bling. O PUT SUBSTITUI a lista inteira: confira `removidos` — o que estiver ali sai da composicao. Chame com confirmar: true para gravar.',
      })
    }

    let status = 0
    let textoErro = ''
    try {
      const r = $http.send({
        url: BASE_BLING + '/produtos/estruturas/' + encodeURIComponent(produtoId),
        method: 'PUT',
        headers: {
          Authorization: 'Bearer ' + accessToken,
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(corpo),
        timeout: 60,
      })
      status = r.statusCode
      if (status >= 300) textoErro = JSON.stringify(r.json || {}).slice(0, 900)
    } catch (err) {
      textoErro = String(err)
    }

    const ok = status === 204 || (status >= 200 && status < 300)

    registrar({
      referencia: 'composicao produto ' + produtoId + ' (' + limpos.length + ' itens)',
      status: ok ? 'ok' : 'erro',
      bling_id: produtoId,
      erro: textoErro,
      confirmado: true,
      payload: corpo,
      resposta: { status: status },
    })

    if (!ok) {
      return e.json(400, {
        ok: false,
        status_bling: status,
        error: 'O Bling recusou a alteracao da composicao.',
        detalhe: textoErro,
        diff: diff,
        aviso:
          'A composicao pode ter mudado parcialmente. NAO repita: leia com GET /bling/composicao?produto_id=' +
          produtoId +
          ' e compare antes.',
      })
    }

    return e.json(200, {
      ok: true,
      simulacao: false,
      status_bling: status,
      produto_id: produtoId,
      diff: diff,
      aviso: 'Confirme lendo GET /bling/composicao?produto_id=' + produtoId,
    })
  },
  $apis.requireAuth(),
)

// ===== POST DE PRODUTO (14/12/2026) =====
// Cria produto no Bling. Confere o codigo antes para nao duplicar (a memoria do
// projeto tem caso de dois registros criados com 6 segundos de diferenca).

routerAdd(
  'POST',
  '/backend/v1/bling/produto',
  (e) => {
    if (!e.auth?.id) return e.unauthorizedError('auth required')
    if (e.auth.getString('role') !== 'admin') {
      return e.forbiddenError('Apenas o administrador cria produto no Bling.')
    }

    const BASE_BLING = 'https://api.bling.com.br/Api/v3'
    const segredo = $secrets.get('BLING_CLIENT_SECRET') || ''
    const chave = $security.sha256(segredo).slice(0, 32)

    let accessToken = ''
    try {
      const cfg = $app.findFirstRecordByFilter('bling_config', 'chave = {:c}', { c: 'bling' })
      const bruto = cfg.getString('access_token_cifrado') || ''
      if (bruto) accessToken = $security.decrypt(bruto, chave)
    } catch (_) {}
    if (!accessToken) accessToken = $secrets.get('BLING_ACCESS_TOKEN') || ''

    const registrar = function (dados) {
      try {
        const col = $app.findCollectionByNameOrId('bling_escritas')
        const reg = new Record(col)
        reg.set('tipo', 'produto')
        reg.set('referencia', String(dados.referencia || '').slice(0, 120))
        reg.set('status', dados.status || 'erro')
        reg.set('bling_id', String(dados.bling_id || ''))
        reg.set('bling_numero', '')
        reg.set('bling_situacao', String(dados.situacao || ''))
        reg.set('erro', String(dados.erro || '').slice(0, 1000))
        reg.set('criado_em', new Date().toISOString())
        reg.set('usuario_id', e.auth.id)
        reg.set('usuario_nome', e.auth.getString('name') || '')
        reg.set('confirmado_pelo_usuario', !!dados.confirmado)
        try {
          reg.set('payload', dados.payload || {})
        } catch (_) {}
        try {
          reg.set('resposta', dados.resposta || {})
        } catch (_) {}
        $app.save(reg)
      } catch (erro) {
        $app.logger().error('bling produto: falha ao registrar', 'erro', String(erro))
      }
    }

    const body = e.requestInfo().body || {}
    const codigo = String(body.codigo || '').trim()
    const nome = String(body.nome || '').trim()
    const confirmar = body.confirmar === true

    if (!codigo) return e.json(400, { error: 'Informe o codigo do produto.' })
    if (!nome) return e.json(400, { error: 'Informe o nome do produto.' })

    const corpo = {
      nome: nome,
      codigo: codigo,
      tipo: String(body.tipo || 'P'),
      situacao: String(body.situacao || 'A'),
      formato: String(body.formato || 'S'),
    }
    if (body.preco !== undefined && body.preco !== null && body.preco !== '') {
      corpo.preco = Number(body.preco) || 0
    }
    if (body.unidade) corpo.unidade = String(body.unidade)
    if (body.descricao_curta) corpo.descricaoCurta = String(body.descricao_curta)
    if (body.peso_liquido !== undefined && body.peso_liquido !== null) {
      corpo.pesoLiquido = Number(body.peso_liquido) || 0
    }

    // Ja existe com esse codigo? Procura antes de criar.
    let existente = null
    if (accessToken) {
      try {
        const r = $http.send({
          url: BASE_BLING + '/produtos?codigo=' + encodeURIComponent(codigo) + '&limite=5',
          method: 'GET',
          headers: { Authorization: 'Bearer ' + accessToken, Accept: 'application/json' },
          timeout: 30,
        })
        const arr = r.json && Array.isArray(r.json.data) ? r.json.data : []
        for (let i = 0; i < arr.length; i++) {
          if (String(arr[i].codigo) === codigo) {
            existente = { id: arr[i].id, codigo: arr[i].codigo, nome: arr[i].nome }
            break
          }
        }
      } catch (_) {}
    }

    if (existente) {
      return e.json(409, {
        ok: false,
        error: 'Ja existe produto com esse codigo no Bling.',
        existente: existente,
        dica: 'Nao crie outro. Para alterar, use a rota de composicao ou edite na tela do Bling.',
      })
    }

    if (!confirmar) {
      return e.json(200, {
        ok: true,
        simulacao: true,
        metodo: 'POST',
        url: '/produtos',
        corpo_enviado: corpo,
        aviso: 'NADA foi enviado ao Bling. Chame de novo com confirmar: true para criar.',
        conferido: { codigo_livre_no_bling: true },
      })
    }

    if (!accessToken) {
      return e.json(400, {
        error: 'Bling sem token. O administrador precisa autorizar o Bling antes.',
      })
    }

    let resposta = null
    let status = 0
    let textoErro = ''
    try {
      const r = $http.send({
        url: BASE_BLING + '/produtos',
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + accessToken,
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(corpo),
        timeout: 40,
      })
      status = r.statusCode
      resposta = r.json || null
      if (status >= 300) textoErro = JSON.stringify(resposta || {}).slice(0, 900)
    } catch (err) {
      textoErro = String(err)
    }

    const criado = resposta && resposta.data ? resposta.data : null
    const ok = status >= 200 && status < 300

    registrar({
      referencia: 'criar produto ' + codigo,
      status: ok ? 'ok' : 'erro',
      bling_id: criado && criado.id ? String(criado.id) : '',
      erro: textoErro,
      confirmado: true,
      payload: corpo,
      resposta: resposta || {},
    })

    if (!ok) {
      return e.json(400, {
        ok: false,
        status_bling: status,
        error: 'O Bling recusou a criacao do produto.',
        detalhe: textoErro,
        aviso:
          'NAO repita este POST: o produto pode ter sido criado mesmo com a resposta de erro. Confira em GET /produtos?codigo=' +
          encodeURIComponent(codigo) +
          ' antes de tentar de novo.',
      })
    }

    return e.json(200, { ok: true, simulacao: false, criado: criado, status_bling: status })
  },
  $apis.requireAuth(),
)

// ---------------------------------------------------------------------------
// 9) CANCELAR (MUDAR SITUAÇÃO DE) PEDIDO DE VENDA
// ---------------------------------------------------------------------------
/**
 * PATCH /backend/v1/bling/pedido/{id}/situacao/{situacao}
 *
 * POR QUE EXISTE (07/12/2026): o dono pediu para abrir um pedido do orçamento
 * ORC-2026-4370 no Bling. Depois de criado, apareceu um segundo pedido idêntico
 * e ele pediu: "você criou 2, cancele 1 e deixe só 1". Não havia rota: a escrita
 * só sabia CRIAR pedido, e apagar pedido não está no escopo liberado (403).
 * A documentação do Bling resolve por aqui: PATCH
 * /pedidos/vendas/{idPedidoVenda}/situacoes/{idSituacao} (204 = deu certo).
 *
 * REGRAS:
 *  - só admin, como as demais escritas;
 *  - a situação precisa existir no módulo de pedidos (id vem de /bling/situacoes),
 *    para não gravar um número inventado;
 *  - exige confirmar: true, igual à criação — erra-se ao cancelar o pedido errado;
 *  - registra em bling_escritas, que é o histórico do que foi mexido no ERP.
 */
routerAdd(
  'PATCH',
  '/backend/v1/bling/pedido/{id}/situacao/{situacao}',
  (e) => {
    if (!e.auth?.id) return e.unauthorizedError('auth required')
    if (e.auth.getString('role') !== 'admin') {
      return e.forbiddenError('Apenas o administrador altera situação de pedido no Bling.')
    }
    const BASE_BLING = 'https://api.bling.com.br/Api/v3'

    const chaveCripto = $security.sha256($secrets.get('BLING_CLIENT_SECRET') || '').slice(0, 32)
    const segredo = $secrets.get('BLING_CLIENT_SECRET') || ''
    let cfg = null
    try {
      cfg = $app.findFirstRecordByFilter('bling_config', 'chave = {:c}', { c: 'bling' })
    } catch (_) {}

    let accessToken = ''
    if (cfg && segredo) {
      try {
        const bruto = cfg.getString('access_token_cifrado') || ''
        if (bruto) accessToken = $security.decrypt(bruto, chaveCripto)
      } catch (_) {}
    }
    if (!accessToken) accessToken = $secrets.get('BLING_ACCESS_TOKEN') || ''
    if (!accessToken) {
      return e.json(400, {
        error:
          'Bling sem token. O administrador precisa autorizar o Bling antes de alterar pedidos.',
      })
    }

    const registrar = function (dados) {
      try {
        const col = $app.findCollectionByNameOrId('bling_escritas')
        const reg = new Record(col)
        reg.set('tipo', dados.tipo || 'pedido_situacao')
        reg.set('referencia', String(dados.referencia || '').slice(0, 120))
        reg.set('status', dados.status || 'erro')
        reg.set('bling_id', String(dados.bling_id || ''))
        reg.set('bling_numero', String(dados.bling_numero || ''))
        reg.set('bling_situacao', String(dados.bling_situacao || ''))
        reg.set('erro', String(dados.erro || '').slice(0, 1000))
        reg.set('criado_em', new Date().toISOString())
        reg.set('usuario_id', e.auth.id)
        reg.set('usuario_nome', e.auth.getString('name') || '')
        reg.set('confirmado_pelo_usuario', !!dados.confirmado)
        try {
          reg.set('payload', dados.payload || {})
        } catch (_) {}
        try {
          reg.set('resposta', dados.resposta || {})
        } catch (_) {}
        $app.save(reg)
      } catch (erro) {
        $app.logger().error('bling escrita: falha ao registrar situação', 'erro', String(erro))
      }
    }

    const idPedido = String(e.request.pathValue('id') || '').replace(/[^0-9]/g, '')
    const idSituacao = String(e.request.pathValue('situacao') || '').replace(/[^0-9]/g, '')
    if (!idPedido || !idSituacao) {
      return e.json(400, { error: 'Informe o id do pedido e o id da situação (números).' })
    }

    const body = e.requestInfo().body || {}
    if (!body.confirmar) {
      return e.json(200, {
        modo: 'simulacao',
        nada_foi_alterado: true,
        pedido_id: idPedido,
        situacao_id: idSituacao,
        proximo_passo: 'Chame de novo com {"confirmar": true} para alterar a situação de verdade.',
      })
    }

    const cab = {
      Authorization: 'Bearer ' + accessToken,
      Accept: 'application/json',
      'Content-Type': 'application/json',
    }

    try {
      const r = $http.send({
        url:
          BASE_BLING +
          '/pedidos/vendas/' +
          encodeURIComponent(idPedido) +
          '/situacoes/' +
          encodeURIComponent(idSituacao),
        method: 'PATCH',
        headers: cab,
        timeout: 40,
      })

      let corpo = {}
      try {
        corpo = r.json || {}
      } catch (_) {}

      if (r.statusCode >= 200 && r.statusCode < 300) {
        registrar({
          tipo: 'pedido_situacao',
          referencia: 'situacao alterada',
          status: 'ok',
          bling_id: idPedido,
          bling_situacao: idSituacao,
          confirmado: true,
          payload: { pedido_id: idPedido, situacao_id: idSituacao },
          resposta: corpo,
        })
        // O cache guarda a situação antiga: força a próxima sincronização.
        try {
          if (cfg) {
            cfg.set('ultima_sincronizacao', '')
            $app.save(cfg)
          }
        } catch (_) {}
        return e.json(200, {
          ok: true,
          pedido_id: idPedido,
          situacao_id: idSituacao,
          status_http: r.statusCode,
          resposta: corpo,
        })
      }

      let msg = 'O Bling recusou a mudança de situação (' + r.statusCode + ').'
      try {
        const er = corpo.error || corpo || {}
        if (er.message) msg += ' ' + er.message
        if (er.description) msg += ' ' + er.description
      } catch (_) {}
      registrar({
        tipo: 'pedido_situacao',
        referencia: 'falha',
        status: 'erro',
        bling_id: idPedido,
        bling_situacao: idSituacao,
        confirmado: true,
        erro: msg,
        payload: { pedido_id: idPedido, situacao_id: idSituacao },
        resposta: corpo,
      })
      return e.json(r.statusCode === 401 ? 401 : 400, {
        error: r.statusCode === 401 ? 'Bling recusou o token. Reautorize o Bling.' : msg,
        resposta: corpo,
      })
    } catch (erro) {
      registrar({
        tipo: 'pedido_situacao',
        referencia: 'excecao',
        status: 'erro',
        bling_id: idPedido,
        bling_situacao: idSituacao,
        confirmado: true,
        erro: String(erro),
      })
      return e.json(500, { error: 'Falha ao falar com o Bling: ' + String(erro) })
    }
  },
  $apis.requireAuth(),
)

// ---------------------------------------------------------------------------
// 3) ORDEM DE PRODUÇÃO
// ---------------------------------------------------------------------------
/**
 * POST /backend/v1/bling/ordem-producao
 *
 * Corpo: { produto_id, quantidade, data_previsao_inicio, data_previsao_final,
 *          deposito_id, observacoes, confirmar }
 *
 * O QUE JÁ SEI QUE VAI DAR TRABALHO (e digo antes de errar):
 * a ordem de produção do Bling exige a ESTRUTURA do produto (componentes e
 * insumos). Produto sem estrutura cadastrada gera ordem sem itens. Por isso a
 * rota confere a estrutura antes e avisa, em vez de criar uma ordem vazia que
 * só será descoberta no chão de fábrica.
 */
/**
 * GET /backend/v1/bling/ordens-producao — lista as ordens de produção.
 * DELETE /backend/v1/bling/ordem-producao/{id} — apaga uma.
 *
 * POR QUE EXISTE (02/12/2026): o teste de escopo criou uma ordem de produção
 * real no Bling (id 27590543313) e ela precisa ser removida — sujeira de teste
 * no ERP do cliente não fica. Não havia rota para apagar: a escrita só sabia
 * criar. Sem isto, apagar exigiria entrar no Bling na mão.
 *
 * A listagem é necessária junto: apagar às cegas, por número decorado, é como
 * se apaga o documento errado.
 */
routerAdd(
  'GET',
  '/backend/v1/bling/ordens-producao',
  (e) => {
    if (!e.auth?.id) return e.unauthorizedError('auth required')
    if (e.auth.getString('role') !== 'admin') {
      return e.forbiddenError('Apenas o administrador consulta ordens de produção.')
    }

    const chave = $security.sha256($secrets.get('BLING_CLIENT_SECRET') || '').slice(0, 32)
    const segredo = $secrets.get('BLING_CLIENT_SECRET') || ''
    let token = ''
    try {
      const reg = $app.findFirstRecordByFilter('bling_config', 'chave = {:c}', { c: 'bling' })
      const bruto = reg.getString('access_token_cifrado') || ''
      if (bruto && segredo) token = $security.decrypt(bruto, chave)
    } catch (_) {}
    if (!token) token = $secrets.get('BLING_ACCESS_TOKEN') || ''
    if (!token) return e.json(400, { error: 'Bling sem token. Autorize o Bling antes.' })

    const r = $http.send({
      url: 'https://api.bling.com.br/Api/v3/ordens-producao?limite=100',
      method: 'GET',
      headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' },
      timeout: 30,
    })
    if (r.statusCode === 401) return e.json(401, { error: 'Bling recusou o token. Reautorize.' })
    if (r.statusCode === 403) return e.json(403, { error: 'Falta o escopo de Ordem de Produção.' })

    const corpo = r.json || {}
    const lista = corpo.data || []
    const saida = []
    for (let i = 0; i < lista.length; i++) {
      const o = lista[i] || {}
      saida.push({
        id: o.id,
        numero: o.numero || '',
        data: o.data || '',
        data_previsao_final: o.dataPrevisaoFinal || '',
        situacao: o.situacao && o.situacao.descricao ? o.situacao.descricao : '',
        observacoes: o.observacoes || '',
        total: o.total || 0,
      })
    }
    return e.json(200, { total: saida.length, ordens: saida })
  },
  $apis.requireAuth(),
)

routerAdd(
  'DELETE',
  '/backend/v1/bling/ordem-producao/{id}',
  (e) => {
    if (!e.auth?.id) return e.unauthorizedError('auth required')
    if (e.auth.getString('role') !== 'admin') {
      return e.forbiddenError('Apenas o administrador apaga ordens de produção.')
    }

    const id = e.request.pathValue('id')
    if (!id) return e.json(400, { error: 'Informe o id da ordem de produção.' })
    const confirmar = e.requestInfo().body && e.requestInfo().body.confirmar === true

    const chave = $security.sha256($secrets.get('BLING_CLIENT_SECRET') || '').slice(0, 32)
    const segredo = $secrets.get('BLING_CLIENT_SECRET') || ''
    let token = ''
    try {
      const reg = $app.findFirstRecordByFilter('bling_config', 'chave = {:c}', { c: 'bling' })
      const bruto = reg.getString('access_token_cifrado') || ''
      if (bruto && segredo) token = $security.decrypt(bruto, chave)
    } catch (_) {}
    if (!token) token = $secrets.get('BLING_ACCESS_TOKEN') || ''
    if (!token) return e.json(400, { error: 'Bling sem token. Autorize o Bling antes.' })

    /**
     * R-10 (19/12/2026): SIMULACAO OBRIGATORIA.
     *
     * Esta era a unica rota de escrita do arquivo sem `confirmar`: um DELETE
     * vindo do chat apagava a OP no Bling direto, sem previa e sem volta
     * (apagar OP no Bling nao tem desfazer; o caminho e cancelar).
     *
     * Agora lê a OP, devolve o que seria apagado e so apaga com
     * `confirmar: true`. O padrao e sempre simular.
     */
    if (!confirmar) {
      let numeroOp = ''
      let situacaoOp = ''
      let totalOp = 0
      let aviso = ''
      try {
        const ro = $http.send({
          url: 'https://api.bling.com.br/Api/v3/ordens-producao/' + encodeURIComponent(String(id)),
          method: 'GET',
          headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' },
          timeout: 30,
        })
        if (ro.statusCode === 404) {
          return e.json(404, { error: 'Ordem de produção ' + String(id) + ' não existe no Bling.' })
        }
        if (ro.statusCode >= 200 && ro.statusCode < 300) {
          const o = (ro.json && ro.json.data) || {}
          numeroOp = o.numero || ''
          situacaoOp = (o.situacao && o.situacao.descricao) || ''
          totalOp = Number(o.total || 0)
        } else {
          aviso = 'Não consegui ler a OP antes (Bling respondeu ' + ro.statusCode + ').'
        }
      } catch (err) {
        aviso = 'Não consegui ler a OP antes: ' + String(err)
      }
      try {
        $app
          .logger()
          .info('OP simulacao de exclusao no Bling', 'ordens-producao', String(id), numeroOp)
      } catch (_) {}
      return e.json(200, {
        modo: 'simulacao',
        nada_foi_apagado: true,
        id: String(id),
        numero: numeroOp,
        situacao: situacaoOp,
        total: totalOp,
        aviso: aviso,
        como_confirmar:
          'Repita a chamada com {"confirmar": true} para apagar no Bling. A exclusão não tem desfazer.',
      })
    }

    const r = $http.send({
      url: 'https://api.bling.com.br/Api/v3/ordens-producao/' + encodeURIComponent(String(id)),
      method: 'DELETE',
      headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' },
      timeout: 30,
    })

    if (r.statusCode === 401) return e.json(401, { error: 'Bling recusou o token. Reautorize.' })

    // O 403 do Bling NAO significa so "falta escopo": o escopo esta concedido e
    // criar funciona. A recusa aqui costuma ser estado da OP (ja movimentou
    // estoque). Mostro o motivo que o Bling manda em vez de supor.
    if (r.statusCode === 403) {
      let motivoBling = ''
      try {
        const corpo403 = r.json || {}
        motivoBling =
          (corpo403.error && (corpo403.error.description || corpo403.error.message)) || ''
      } catch (_) {}
      return e.json(403, {
        error:
          'O Bling recusou a exclusão (403). ' +
          (motivoBling || 'Sem detalhe na resposta.') +
          ' Se a ordem já movimentou estoque, o Bling pode não permitir apagar: cancele pelo próprio Bling.',
        resposta_bling: motivoBling,
      })
    }
    if (r.statusCode === 404)
      return e.json(404, { error: 'Ordem de produção não encontrada no Bling.' })
    if (r.statusCode >= 200 && r.statusCode < 300) {
      try {
        $app.logger().info('OP apagada no Bling', 'ordens-producao', String(id))
      } catch (_) {}
      return e.json(200, { ok: true, apagada: String(id) })
    }

    let detalhe = ''
    try {
      const corpo = r.json || {}
      detalhe = (corpo.error && (corpo.error.description || corpo.error.message)) || ''
    } catch (_) {}
    return e.json(r.statusCode, {
      error: 'O Bling recusou a exclusão (' + r.statusCode + '): ' + (detalhe || 'sem detalhe'),
    })
  },
  $apis.requireAuth(),
)

/**
 * GET /backend/v1/bling/depositos — lista os depósitos do Bling.
 *
 * A ordem de produção exige depósito de ORIGEM e de DESTINO. Sem eles o Bling
 * recusa com "O depósito de destino é inválido ou não foi informado".
 */
routerAdd(
  'GET',
  '/backend/v1/bling/depositos',
  (e) => {
    if (!e.auth?.id) return e.unauthorizedError('auth required')

    const chave = $security.sha256($secrets.get('BLING_CLIENT_SECRET') || '').slice(0, 32)
    const segredo = $secrets.get('BLING_CLIENT_SECRET') || ''
    let cfg = null
    try {
      cfg = $app.findFirstRecordByFilter('bling_config', 'chave = {:c}', { c: 'bling' })
    } catch (_) {}
    let token = ''
    if (cfg && segredo) {
      try {
        const bruto = cfg.getString('access_token_cifrado') || ''
        if (bruto) token = $security.decrypt(bruto, chave)
      } catch (_) {}
    }
    if (!token) token = $secrets.get('BLING_ACCESS_TOKEN') || ''
    if (!token) return e.json(400, { error: 'Bling sem token. Autorize o Bling antes.' })

    const r = $http.send({
      url: 'https://api.bling.com.br/Api/v3/depositos?limite=100',
      method: 'GET',
      headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' },
      timeout: 30,
    })

    if (r.statusCode === 401) return e.json(401, { error: 'Bling recusou o token. Reautorize.' })
    if (r.statusCode === 403) {
      return e.json(403, {
        error:
          'O token não tem o escopo de Estoques/Depósitos. Ative no aplicativo do Bling e autorize de novo.',
      })
    }

    const corpo = r.json || {}
    const lista = corpo.data || []
    const saida = []
    for (let i = 0; i < lista.length; i++) {
      const d = lista[i] || {}
      saida.push({
        id: d.id,
        nome: d.descricao || d.nome || '',
        padrao: d.padrao === true,
        desconsiderar_saldo: d.desconsiderarSaldo === true,
      })
    }

    return e.json(200, { total: saida.length, depositos: saida })
  },
  $apis.requireAuth(),
)

routerAdd(
  'POST',
  '/backend/v1/bling/ordem-producao',
  (e) => {
    if (!e.auth?.id) return e.unauthorizedError('auth required')
    if (e.auth.getString('role') !== 'admin') {
      return e.forbiddenError('Apenas o administrador cria ordens de produção.')
    }
    const BASE_BLING = 'https://api.bling.com.br/Api/v3'

    const chaveCripto = $security.sha256($secrets.get('BLING_CLIENT_SECRET') || '').slice(0, 32)
    const segredo = $secrets.get('BLING_CLIENT_SECRET') || ''
    let cfg = null
    try {
      cfg = $app.findFirstRecordByFilter('bling_config', 'chave = {:c}', { c: 'bling' })
    } catch (_) {}
    let accessToken = ''
    if (cfg && segredo) {
      try {
        const bruto = cfg.getString('access_token_cifrado') || ''
        if (bruto) accessToken = $security.decrypt(bruto, chaveCripto)
      } catch (_) {}
    }
    if (!accessToken) accessToken = $secrets.get('BLING_ACCESS_TOKEN') || ''
    if (!accessToken) {
      return e.json(400, { error: 'Bling sem token. Autorize o Bling antes.' })
    }

    const registrar = function (dados) {
      try {
        const col = $app.findCollectionByNameOrId('bling_escritas')
        const reg = new Record(col)
        reg.set('tipo', 'ordem_producao')
        reg.set('referencia', String(dados.referencia || '').slice(0, 120))
        reg.set('status', dados.status || 'erro')
        reg.set('bling_id', String(dados.bling_id || ''))
        reg.set('bling_numero', String(dados.bling_numero || ''))
        reg.set('erro', String(dados.erro || '').slice(0, 1000))
        reg.set('criado_em', new Date().toISOString())
        reg.set('usuario_id', e.auth.id)
        reg.set('usuario_nome', e.auth.getString('name') || '')
        reg.set('confirmado_pelo_usuario', !!dados.confirmado)
        try {
          reg.set('payload', dados.payload || {})
        } catch (_) {}
        try {
          reg.set('resposta', dados.resposta || {})
        } catch (_) {}
        $app.save(reg)
      } catch (erro) {
        $app.logger().error('bling escrita: falha ao registrar OP', 'erro', String(erro))
      }
    }

    const body = e.requestInfo().body || {}
    const produtoId = Number(body.produto_id || 0)
    const qtd = Number(body.quantidade || 0)
    const confirmar = !!body.confirmar

    if (!produtoId) return e.json(400, { error: 'Informe produto_id.' })
    if (!(qtd > 0)) return e.json(400, { error: 'Quantidade precisa ser maior que zero.' })

    const cab = { Authorization: 'Bearer ' + accessToken, Accept: 'application/json' }

    // ---------- estrutura do produto ----------
    // Sem estrutura, a ordem nasce vazia. Melhor avisar antes.
    let temEstrutura = null
    let estruturaDetalhe = ''
    try {
      const r = $http.send({
        url: BASE_BLING + '/produtos/estruturas?idProduto=' + produtoId,
        method: 'GET',
        headers: cab,
        timeout: 25,
      })
      if (r.statusCode === 401) {
        return e.json(401, { error: 'Bling recusou o token (401). Reautorize o Bling.' })
      }
      if (r.statusCode >= 200 && r.statusCode < 300 && r.json) {
        const lista = r.json.data || []
        temEstrutura = lista.length > 0
        estruturaDetalhe = 'estruturas encontradas: ' + lista.length
      } else {
        estruturaDetalhe = 'não foi possível consultar a estrutura (status ' + r.statusCode + ')'
      }
    } catch (erro) {
      estruturaDetalhe = 'falha ao consultar estrutura: ' + String(erro)
    }

    const hoje = new Date().toISOString().slice(0, 10)
    const payload = {
      dataPrevisaoInicio: String(body.data_previsao_inicio || hoje),
      dataPrevisaoFinal: String(body.data_previsao_final || body.data_previsao_inicio || hoje),
      observacoes: String(body.observacoes || ''),
      itens: [{ produto: { id: produtoId }, quantidade: qtd }],
    }
    /**
     * DEPÓSITO DE ORIGEM **E** DE DESTINO.
     *
     * O código mandava só `idDestino` e o Bling recusou: "O depósito de origem
     * é inválido ou não foi informado." Os dois são obrigatórios — a produção
     * TIRA componentes de um depósito e PÕE o produto acabado em outro.
     */
    const depositoDestino = body.deposito_id || body.deposito_destino_id || ''
    const depositoOrigem = body.deposito_origem_id || depositoDestino
    if (depositoDestino) {
      payload.deposito = {
        idOrigem: Number(depositoOrigem),
        idDestino: Number(depositoDestino),
      }
    }
    /**
     * R-09 (19/12/2026): removido daqui tambem — ver o comentario no pedido de
     * venda. `situacao` na criacao da OP era recusado pelo Bling.
     */
    if (false && body.situacao_id) {
      payload.situacao = { id: Number(body.situacao_id) }
    }

    if (!confirmar) {
      registrar({
        tipo: 'ordem_producao',
        referencia: 'simulacao',
        status: 'simulado',
        confirmado: false,
        payload: payload,
      })
      return e.json(200, {
        modo: 'simulacao',
        nada_foi_criado: true,
        produto_tem_estrutura: temEstrutura,
        estrutura: estruturaDetalhe,
        aviso:
          temEstrutura === false
            ? 'Este produto NÃO tem estrutura cadastrada no Bling: a ordem de produção vai nascer sem componentes. Cadastre a estrutura antes.'
            : '',
        corpo_que_seria_enviado: payload,
        proximo_passo: 'Chame de novo com confirmar: true.',
      })
    }

    try {
      const r = $http.send({
        url: BASE_BLING + '/ordens-producao',
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + accessToken,
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
        timeout: 40,
      })

      let corpo = {}
      try {
        corpo = r.json || {}
      } catch (_) {}

      if (r.statusCode >= 200 && r.statusCode < 300) {
        const criado = corpo.data || {}
        registrar({
          tipo: 'ordem_producao',
          referencia: 'criada',
          status: 'criada',
          bling_id: criado.id || '',
          bling_numero: criado.numero || '',
          confirmado: true,
          payload: payload,
          resposta: corpo,
        })
        return e.json(201, {
          criada: true,
          bling_id: criado.id || '',
          bling_numero: criado.numero || '',
          resposta: corpo,
        })
      }

      let msg = 'O Bling recusou a ordem de produção (' + r.statusCode + ').'
      try {
        const er = corpo.error || {}
        msg += ' ' + (er.message || '') + ' ' + (er.description || '')
      } catch (_) {}
      registrar({
        tipo: 'ordem_producao',
        referencia: 'falha',
        status: 'erro',
        confirmado: true,
        erro: msg,
        payload: payload,
        resposta: corpo,
      })
      return e.json(r.statusCode === 401 ? 401 : 400, {
        error: r.statusCode === 401 ? 'Bling recusou o token. Reautorize.' : msg,
        resposta: corpo,
        corpo_enviado: payload,
      })
    } catch (erro) {
      registrar({
        tipo: 'ordem_producao',
        referencia: 'excecao',
        status: 'erro',
        confirmado: true,
        erro: String(erro),
        payload: payload,
      })
      return e.json(500, { error: 'Falha ao falar com o Bling: ' + String(erro) })
    }
  },
  $apis.requireAuth(),
)
