/// <reference path="../pb_data/types.d.ts" />

/**
 * NOTAS DE ENTRADA (compras) PARA O NOX — 08/12/2026, v2.
 *
 * DEFEITO QUE EU MESMO INTRODUZI NA v1 (achado pelo Nox na validacao):
 *   A rota chamava /nfe e chamava aquilo de "notas de entrada". Mas /nfe NAO
 *   aceita filtro de tipo nem de data — so `pagina` e `limite`. Cada nota tem
 *   `tipo`: 0 = Entrada, 1 = Saida. Ou seja: a v1 misturava VENDA com COMPRA e
 *   chamava tudo de entrada. Para o Nox isso e veneno: ele ia concluir compra
 *   em cima de venda.
 *   Agora: pagina o /nfe, le o `tipo` de cada nota e separa.
 *
 * SEGUNDO DEFEITO DA v1: eu lia os campos de detalhe na LISTAGEM. Confirmado no
 * openapi:
 *   - Listagem (NotasFiscaisDadosBaseDTO): id, tipo, situacao, numero,
 *     dataEmissao, dataOperacao, chaveAcesso, contato, naturezaOperacao, loja.
 *   - `serie` e `valorNota` so existem no DETALHE (NotasFiscaisDadosGetDTO).
 *   Eu lia n.serie e n.valorNota na lista -> vinha null e 0. Por isso a v1
 *   mostrava data vazia e valor zero. Agora uso dataEmissao e, para valor,
 *   aviso que precisa ler o detalhe (ou leio, se pedido).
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

  const entradas = []
  const saidas = []
  let lidas = 0
  let statusUltimo = 0

  for (let p = 1; p <= paginas; p++) {
    const r = chamar('/nfe?pagina=' + p + '&limite=100')
    statusUltimo = r.status
    if (r.status < 200 || r.status >= 300) break
    const arr = r.corpo && Array.isArray(r.corpo.data) ? r.corpo.data : []
    if (!arr.length) break
    lidas = lidas + arr.length

    for (let i = 0; i < arr.length; i++) {
      const n = arr[i] || {}
      // tipo: 0 = Entrada, 1 = Saida. Este e o campo que a v1 ignorou.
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

    const pausa = Date.now() + 400
    while (Date.now() < pausa) {}
    if (arr.length < 100) break
  }

  // Detalhe opcional: so ali existe valorNota e serie.
  if (lerDetalhe) {
    const alvo = entradas.slice(0, 20)
    for (let i = 0; i < alvo.length; i++) {
      const d = chamar('/nfe/' + alvo[i].id)
      if (d.status >= 200 && d.status < 300 && d.corpo && d.corpo.data) {
        alvo[i].serie = d.corpo.data.serie
        alvo[i].valor_nota = d.corpo.data.valorNota
        alvo[i].qtd_itens = Array.isArray(d.corpo.data.itens) ? d.corpo.data.itens.length : null
      }
      const pausa = Date.now() + 400
      while (Date.now() < pausa) {}
    }
  }

  return e.json(200, {
    ok: statusUltimo >= 200 && statusUltimo < 300,
    status: statusUltimo,
    paginas_lidas: paginas,
    notas_lidas: lidas,
    fontes: {
      notas: '/nfe',
      aviso:
        '/nfe NAO aceita filtro de tipo nem de data (so pagina e limite). A separacao entrada x saida e feita pelo campo tipo de cada nota.',
    },
    entrada: {
      total: entradas.length,
      pode_ler_notas_de_entrada: entradas.length > 0,
      notas: entradas,
    },
    saida: {
      total: saidas.length,
      aviso: 'Saidas sao VENDAS. Nao use como compra.',
    },
    campos: {
      na_listagem: ['id', 'tipo', 'situacao', 'numero', 'dataEmissao', 'chaveAcesso', 'contato'],
      so_no_detalhe: ['serie', 'valorNota', 'itens', 'parcelas'],
      detalhe_lido: lerDetalhe,
    },
    // Compatibilidade: versao antiga da rota devolvia estes nomes.
    quantidade_lida: entradas.length,
    caminho_que_funcionou: 'nfe',
    consultado_em: new Date().toISOString(),
  })
})
