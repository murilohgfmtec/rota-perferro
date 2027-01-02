import { createServer } from 'node:http'

export async function blingSimulado() {
  const pedidos = []
  const cenarios = new Map()
  const servidor = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1')
    const conta = req.headers.authorization?.replace('Bearer qa-', '')
    const devolver = (status, data) => {
      res.writeHead(status, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ data }))
    }
    if (!['perferro', 'gf'].includes(conta)) return devolver(401, null)
    if (req.method === 'GET' && url.pathname === '/contatos') {
      return devolver(200, [{ id: 7001, nome: 'Contato de teste', tipo: 'F', numeroDocumento: url.searchParams.get('numeroDocumento') }])
    }
    if (req.method === 'GET' && url.pathname === '/produtos') {
      const codigo = url.searchParams.get('codigo')
      const ids = { 'QA-EQUIP': 51001, 'QA-SERV': 51002, 'QA-PECA': 51003, 'QA-INSUMO': 51004 }
      return devolver(200, ids[codigo] ? [{ id: ids[codigo], codigo, nome: codigo }] : [])
    }
    if (req.method === 'POST' && url.pathname === '/pedidos/vendas') {
      const chunks = []
      for await (const chunk of req) chunks.push(chunk)
      const payload = JSON.parse(Buffer.concat(chunks).toString())
      const numero = 9200 + pedidos.length
      pedidos.push({ conta, payload, numero })
      const controle = cenarios.get(String(payload.observacoes || ''))
      if (controle) {
        controle.receber()
        await controle.resposta
        if (controle.perder) return res.destroy()
      }
      return devolver(201, { id: 420000 + pedidos.length, numero })
    }
    return devolver(404, null)
  })
  await new Promise(resolve => servidor.listen(0, '127.0.0.1', resolve))
  return {
    pedidos,
    url: 'http://127.0.0.1:' + servidor.address().port,
    controlarResposta(titulo, perder = false) {
      let receber, liberar
      const recebido = new Promise((resolve) => { receber = resolve })
      const resposta = new Promise((resolve) => { liberar = resolve })
      cenarios.set(titulo, { receber, resposta, perder, liberar })
      return { recebido, liberar }
    },
    fechar: () => new Promise(resolve => {
      for (const controle of cenarios.values()) controle.liberar()
      servidor.close(resolve)
    }),
  }
}

export function apontarParaBlingSimulado(codigo, simulacao, conta) {
  const inicio = codigo.indexOf("    const segredo = $secrets.get")
  const fim = codigo.indexOf("    const cab = { Authorization:", inicio)
  if (inicio < 0 || fim < inicio) throw new Error('A bancada não reconheceu a configuração do Bling.')
  const substituicao = "    const token = 'qa-" + conta + "'\n    const BASE = " + JSON.stringify(simulacao.url) + "\n"
  const local = codigo.slice(0, inicio) + substituicao + codigo.slice(fim)
  if (local.includes('https://api.bling.com.br') || local.includes('$secrets.')) {
    throw new Error('O hook da bancada ainda contém referência ao Bling real.')
  }
  return local
}
