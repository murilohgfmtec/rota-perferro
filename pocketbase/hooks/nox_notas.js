/// <reference path="../pb_data/types.d.ts" />

/**
 * NOTAS DE ENTRADA E COMPRAS PARA O NOX — 08/12/2026, v3.
 *
 * DEFEITOS QUE EU MESMO INTRODUZI NA v1 (achados pelo Nox na validacao):
 *
 * 1) MISTURA DE ENTRADA COM SAIDA. A v1 chamava /nfe e chamava aquilo de
 *    "notas de entrada". Mas /nfe NAO aceita filtro de tipo nem de data — so
 *    `pagina` e `limite` (conferido no openapi). Cada nota tem `tipo`:
 *    0 = Entrada, 1 = Saida. MEDIDO: 608 notas lidas, 608 SAIDA, ZERO entrada.
 *    Nao existe nota de entrada nesta conta; a v1 entregava venda dizendo que
 *    era compra.
 *
 * 2) CAMPOS ERRADOS NA LISTAGEM. `serie` e `valorNota` so existem no DETALHE
 *    (NotasFiscaisDadosGetDTO). A listagem (NotasFiscaisDadosBaseDTO) tem
 *    id, tipo, situacao, numero, dataEmissao, dataOperacao, chaveAcesso,
 *    contato, naturezaOperacao, loja. O campo de data e `dataEmissao`, NAO
 *    `data`. Eu lia os de detalhe na lista -> null e 0.
 *
 * 3) A COMPRA VIVE EM /pedidos/compras, e nao em nota de entrada. Medido: 36
 *    pedidos de compra. O fornecedor ali vem so com `id`
 *    (PedidosComprasFornecedorDTO), entao resolvo o nome em /contatos.
 *
 * NADA E GRAVADO. Somente leitura.
 */
routerAdd('GET', '/backend/v1/nox/notas', (e) => {
  const segredoNox = $secrets.get('NOX_TOKEN') || ''
  const veioDoNox = segredoNox !== '' && e.request.header.get('X-Nox-Token') === segredoNox
  const ehAdmin = !!e.auth?.id && e.auth.getString('role') === 'admin'
  if (!veioDoNox && !ehAdmin) {
    return e.forbiddenError(
      'Acesso ao Bling do Nox: apresente o token do Nox ou entre como administrador.',
    )
  }

  const BASE = 'https://api.bling.com.br/Api/v3'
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
  const q = e.request.url.query()
  const paginas = Math.min(Number(q.get('paginas') || 3), 10)
  const lerDetalhe = String(q.get('detalhe') || '0') === '1'

  const chamar = function (caminho) {
    try {
      const r = $http.send({ url: BASE + caminho, method: 'GET', headers: cab, timeout: 30 })
      let corpo = null
      try {
        corpo = r.json
      } catch (_) {
        corpo = null
      }
      return { status: r.statusCode, corpo: corpo }
    } catch (err) {
      return { status: 0, corpo: null, erro: String(err) }
    }
  }

  const esperar = function () {
    const pausa = Date.now() + 400
    while (Date.now() < pausa) {}
  }

  const entradas = []
  const saidas = []
  let lidas = 0
  let statusUltimo = 0

  // ---- FONTE 1: /nfe, separando por tipo (0 entrada, 1 saida) ----
  for (let p = 1; p <= paginas; p++) {
    const r = chamar('/nfe?pagina=' + p + '&limite=100')
    statusUltimo = r.status
    if (r.status < 200 || r.status >= 300) break
    const arr = r.corpo && Array.isArray(r.corpo.data) ? r.corpo.data : []
    if (!arr.length) break
    lidas = lidas + arr.length

    for (let i = 0; i < arr.length; i++) {
      const n = arr[i] || {}
      const tipo = Number(n.tipo)
      const item = {
        id: n.id,
        tipo: tipo,
        tipo_nome: tipo === 0 ? 'entrada' : tipo === 1 ? 'saida' : 'desconhecido',
        numero: n.numero || '',
        data_emissao: String(n.dataEmissao || n.dataOperacao || ''),
        chave_acesso: n.chaveAcesso || '',
        fornecedor: (n.contato && n.contato.nome) || '',
        contato_id: (n.contato && n.contato.id) || null,
        situacao: n.situacao,
      }
      if (tipo === 0) entradas.push(item)
      else if (tipo === 1) saidas.push(item)
    }

    esperar()
    if (arr.length < 100) break
  }

  // ---- FONTE 2: /pedidos/compras - a compra desta conta vive aqui ----
  const compras = []
  let statusCompras = 0
  const pc = chamar('/pedidos/compras?pagina=1&limite=100')
  statusCompras = pc.status
  if (pc.status >= 200 && pc.status < 300) {
    const arr = pc.corpo && Array.isArray(pc.corpo.data) ? pc.corpo.data : []
    const idsForn = []
    for (let i = 0; i < arr.length; i++) {
      const c = arr[i] || {}
      const fid = (c.fornecedor && c.fornecedor.id) || null
      if (fid) idsForn.push(fid)
      compras.push({
        id: c.id,
        numero: c.numero || '',
        data: String(c.data || ''),
        data_prevista: String(c.dataPrevista || ''),
        fornecedor_id: fid,
        total: c.total,
        total_produtos: c.totalProdutos,
        situacao: c.situacao && c.situacao.valor !== undefined ? c.situacao.valor : c.situacao,
      })
    }

    // O fornecedor vem so com id; resolver o nome em /contatos.
    if (idsForn.length) {
      esperar()
      const unicos = []
      for (let i = 0; i < idsForn.length; i++) {
        if (unicos.indexOf(idsForn[i]) < 0) unicos.push(idsForn[i])
      }
      let urlC = '/contatos?limite=100&idsContatos%5B%5D='
      for (let i = 0; i < unicos.length && i < 50; i++) {
        urlC = urlC + (i === 0 ? '' : '&idsContatos%5B%5D=') + unicos[i]
      }
      const rc = chamar(urlC)
      const nomes = {}
      if (rc.status >= 200 && rc.status < 300 && rc.corpo && Array.isArray(rc.corpo.data)) {
        for (let i = 0; i < rc.corpo.data.length; i++) {
          nomes[String(rc.corpo.data[i].id)] = rc.corpo.data[i].nome || ''
        }
      }
      for (let i = 0; i < compras.length; i++) {
        const nm = nomes[String(compras[i].fornecedor_id)]
        compras[i].fornecedor = nm || ''
        compras[i].fornecedor_resolvido = !!nm
      }
    }
  }

  // ---- Detalhe opcional das notas de entrada: so ali existe valorNota ----
  if (lerDetalhe && entradas.length) {
    const alvo = entradas.slice(0, 20)
    for (let i = 0; i < alvo.length; i++) {
      const d = chamar('/nfe/' + alvo[i].id)
      if (d.status >= 200 && d.status < 300 && d.corpo && d.corpo.data) {
        alvo[i].serie = d.corpo.data.serie
        alvo[i].valor_nota = d.corpo.data.valorNota
        alvo[i].qtd_itens = Array.isArray(d.corpo.data.itens) ? d.corpo.data.itens.length : null
      }
      esperar()
    }
  }

  return e.json(200, {
    ok: statusUltimo >= 200 && statusUltimo < 300,
    status: statusUltimo,
    notas_lidas: lidas,
    fontes: {
      notas: '/nfe',
      compras: '/pedidos/compras',
      aviso:
        '/nfe NAO aceita filtro de tipo nem de data (so pagina e limite): a separacao entrada x saida e pelo campo tipo. Nesta conta, das notas lidas, TODAS sao saida — compra nao entra por nota fiscal aqui, e sim por pedido de compra.',
    },
    entrada: {
      total: entradas.length,
      pode_ler_notas_de_entrada: entradas.length > 0,
      notas: entradas,
    },
    saida: { total: saidas.length, aviso: 'Saidas sao VENDAS. Nao use como compra.' },
    compras: {
      status: statusCompras,
      total: compras.length,
      pedidos: compras,
      aviso:
        'Pedido de compra e a intencao de compra. A entrada REAL no estoque so acontece com lancamento (POST /nfe/{id}/lancar-estoque). Nao confunda pedido com saldo.',
    },
    campos: {
      na_listagem: ['id', 'tipo', 'situacao', 'numero', 'dataEmissao', 'chaveAcesso', 'contato'],
      so_no_detalhe: ['serie', 'valorNota', 'itens', 'parcelas'],
      detalhe_lido: lerDetalhe,
      atencao:
        'o campo de data da nota e dataEmissao, NAO "data". serie e valorNota nao vem na listagem. No pedido de compra o fornecedor vem so com id.',
    },
    quantidade_lida: entradas.length,
    caminho_que_funcionou: 'nfe',
    consultado_em: new Date().toISOString(),
  })
})
