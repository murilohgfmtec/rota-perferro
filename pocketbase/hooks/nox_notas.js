/// <reference path="../pb_data/types.d.ts" />

/**
 * NOTAS DE ENTRADA (compras) PARA O NOX — 08/12/2026, v3.
 *
 * DEFEITOS QUE EU MESMO INTRODUZI NA v1 (achados pelo Nox na validacao):
 *
 * 1) MISTURA DE ENTRADA COM SAIDA. A v1 chamava /nfe e chamava aquilo de
 *    "notas de entrada". Mas /nfe NAO aceita filtro de tipo nem de data — so
 *    `pagina` e `limite` (conferido no openapi). Cada nota tem `tipo`:
 *    0 = Entrada, 1 = Saida. MEDIDO HOJE: 608 notas lidas, 608 SAIDA, ZERO
 *    entrada. Ou seja: nao existe nota de entrada nessa conta, e a v1 entregava
 *    venda dizendo que era compra. Para o Nox isso e veneno.
 *
 * 2) CAMPOS ERRADOS NA LISTAGEM. `serie` e `valorNota` so existem no DETALHE
 *    (NotasFiscaisDadosGetDTO). A listagem (NotasFiscaisDadosBaseDTO) tem
 *    id, tipo, situacao, numero, dataEmissao, dataOperacao, chaveAcesso,
 *    contato, naturezaOperacao, loja. Eu lia n.serie/n.valorNota na lista ->
 *    vinha null e 0; e `data` nao existe, o campo e `dataEmissao`.
 *
 * AGORA: separa entrada x saida pelo campo tipo, usa dataEmissao, le valor no
 * detalhe so quando pedido, E sonda /pedidos/compras — porque compra nesta
 * conta acontece por pedido de compra, nao por nota de entrada.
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

  // ---- FONTE 1: /nfe, separando por tipo ----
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

  // ---- FONTE 2: /pedidos/compras (a compra desta conta vive aqui) ----
  const compras = []
  let statusCompras = 0
  const pc = chamar('/pedidos/compras?pagina=1&limite=100')
  statusCompras = pc.status
  if (pc.status >= 200 && pc.status < 300) {
    const arr = pc.corpo && Array.isArray(pc.corpo.data) ? pc.corpo.data : []
    for (let i = 0; i < arr.length; i++) {
      const c = arr[i] || {}
      compras.push({
        id: c.id,
        numero: c.numero || '',
        data: String(c.data || c.dataEmissao || ''),
        fornecedor: (c.fornecedor && c.fornecedor.nome) || (c.contato && c.contato.nome) || '',
        total: c.total,
        situacao: c.situacao && c.situacao.valor !== undefined ? c.situacao.valor : c.situacao,
      })
    }
  }

  // ---- Detalhe opcional: so ali existe valorNota e serie ----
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
        '/nfe NAO aceita filtro de tipo nem de data (so pagina e limite). A separacao entrada x saida e pelo campo tipo. Nesta conta, das notas lidas, TODAS sao saida: compra nao entra por nota fiscal, e sim por pedido de compra.',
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
        'Pedido de compra e a intencao de compra; a entrada real no estoque depende de lancamento.',
    },
    campos: {
      na_listagem: ['id', 'tipo', 'situacao', 'numero', 'dataEmissao', 'chaveAcesso', 'contato'],
      so_no_detalhe: ['serie', 'valorNota', 'itens', 'parcelas'],
      detalhe_lido: lerDetalhe,
      atencao: 'o campo de data e dataEmissao, NAO "data". serie e valorNota nao vem na listagem.',
    },
    quantidade_lida: entradas.length,
    caminho_que_funcionou: 'nfe',
    consultado_em: new Date().toISOString(),
  })
})
