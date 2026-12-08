/// <reference path="../pb_data/types.d.ts" />

/**
 * NOTAS DE ENTRADA (compras) PARA O NOX — 08/12/2026.
 *
 * PEDIDO DO DONO: "verifique se o Nox poderia acessar todas as informações a
 * respeito de produtos, composições e notas de entrada".
 *
 * POR QUE UM ARQUIVO SEPARADO: o hook do Nox (`nox_bling.js`) já está grande, e
 * editar arquivo grande por patch é onde eu erro. Arquivo novo é mais seguro e
 * o deploy recarrega igual.
 *
 * O QUE ELE TENTA, EM ORDEM: o Bling tem mais de um caminho para nota de
 * entrada, e eu NÃO vou supor qual é o certo — a rota testa os candidatos e
 * devolve o status real de cada. Supor endpoint já me custou duas correções
 * hoje (`/estoques/saldos` exigia idsProdutos e `/produtos/estruturas` não é
 * listagem).
 *
 * NADA É GRAVADO. Só leitura.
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
  if (!accessToken) return e.json(401, { error: 'Bling sem token válido. Reautorize.' })

  const cab = { Authorization: 'Bearer ' + accessToken, Accept: 'application/json' }
  const q = e.request.url.query()
  const soTeste = String(q.get('teste') || '1') === '1'
  const dias = Math.min(Number(q.get('dias') || 90), 365)

  const de = new Date(Date.now() - dias * 86400000).toISOString().slice(0, 10)
  const ate = new Date().toISOString().slice(0, 10)

  /**
   * CANDIDATOS — em ordem de probabilidade. A documentação do Bling v3
   * agrupa nota de entrada sob "Notas Fiscais"; os caminhos abaixo são os
   * que existem nas versões publicadas do openapi. Em vez de escolher um no
   * chute, testo todos e reporto.
   */
  const candidatos = [
    {
      nome: 'notas_fiscais_entrada',
      url: '/notas-fiscais?tipo=0&dataInicial=' + de + '&dataFinal=' + ate + '&limite=5',
    },
    { nome: 'notas_entradas', url: '/notas/entradas?pagina=1&limite=5' },
    { nome: 'nfe_entradas', url: '/nfe/entradas?pagina=1&limite=5' },
    { nome: 'notas_fiscais', url: '/notas-fiscais?pagina=1&limite=5' },
    { nome: 'pedidos_compra', url: '/pedidos/compras?pagina=1&limite=5' },
  ]

  const resultados = []
  let primeiraOk = null
  let itens = []

  for (let i = 0; i < candidatos.length; i++) {
    let st = 0
    let amostra = ''
    let qtd = null
    try {
      const r = $http.send({
        url: BASE + candidatos[i].url,
        method: 'GET',
        headers: cab,
        timeout: 30,
      })
      st = r.statusCode
      if (r.statusCode >= 200 && r.statusCode < 300) {
        const corpo = r.json || {}
        const arr = Array.isArray(corpo.data) ? corpo.data : []
        qtd = arr.length
        if (!primeiraOk) {
          primeiraOk = candidatos[i].nome
          // Só os campos úteis para o Nox; nota fiscal tem MUITO campo.
          for (let k = 0; k < arr.length; k++) {
            const n = arr[k] || {}
            itens.push({
              id: n.id,
              numero: n.numero,
              serie: n.serie,
              data: String(n.data || '').slice(0, 10),
              valor: Number(n.valorNota || n.total || 0),
              fornecedor: (n.contato && n.contato.nome) || '',
              situacao: n.situacao,
              chave_acesso: n.chaveAcesso || '',
            })
          }
        }
      }
      try {
        const bruto = typeof r.body === 'string' ? r.body : JSON.stringify(r.body || {})
        amostra = String(bruto).slice(0, 200)
      } catch (_) {}
    } catch (err) {
      st = 0
      amostra = String(err)
    }

    resultados.push({
      candidato: candidatos[i].nome,
      url: candidatos[i].url,
      status: st,
      ok: st >= 200 && st < 300,
      itens: qtd,
      amostra: st >= 200 && st < 300 ? '' : amostra,
    })

    // 3 req/s por conta.
    const pausa = Date.now() + 400
    while (Date.now() < pausa) {}
    if (primeiraOk && soTeste) break
  }

  return e.json(200, {
    ok: !!primeiraOk,
    periodo: { de: de, ate: ate },
    caminho_que_funcionou: primeiraOk || '',
    pode_ler_notas_de_entrada: !!primeiraOk,
    quantidade_lida: itens.length,
    notas: itens,
    testes: resultados,
    leitura: primeiraOk
      ? 'O Nox consegue ler notas de entrada por /' + primeiraOk + '.'
      : 'Nenhum caminho respondeu. Ou falta escopo de Notas Fiscais no aplicativo, ou a API v3 não expõe este recurso para a conta. NÃO afirmar que o Bling não tem sem conferir o escopo.',
    consultado_em: new Date().toISOString(),
  })
})
