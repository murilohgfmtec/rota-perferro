/// <reference path="../pb_data/types.d.ts" />

/**
 * DETALHE DA OP — busca modelo, descrição e observações (08/12/2026).
 *
 * PEDIDO DO DONO: "Gostaria que tivesse mais informações sobre a OP, como o
 * modelo, descrição e observações".
 *
 * O PROBLEMA, MEDIDO
 * Conferi o espelho: 100 de 100 ordens com `qtd_itens = 0` e `observacoes`
 * vazio. Não é falha da sincronização — é que a LISTAGEM do Bling
 * (`GET /ordens-producao`) não devolve `itens` nem `observacoes`. Esses dois só
 * existem no DETALHE (`GET /ordens-producao/{id}`), uma requisição por ordem.
 *
 * COMO RESOLVE SEM ESTRAGAR A COTA
 * Esta rota busca o detalhe de poucas ordens por vez, só das que importam
 * (abertas e em execução, que são as que o painel mostra por padrão), e grava
 * no espelho com o carimbo `detalhe_em`. O cache evita repetir a busca: uma OP
 * cujo detalhe foi lido nas últimas 6 horas não é relida.
 *
 * Requisições: 1 por OP enriquecida. Teto de 12 por chamada (≈4 s no limite de
 * 3/s do Bling), para não prender a tela nem gastar à toa.
 *
 * Quando a OP não tem item (73% da conta), o campo `modelo` fica vazio e a tela
 * mostra a observação — é o que existe de informação real naquela ordem.
 */
routerAdd(
  'POST',
  '/backend/v1/producao/detalhes',
  (e) => {
    if (!e.auth?.id) return e.unauthorizedError('auth required')
    if (e.auth.getString('role') !== 'admin') {
      return e.forbiddenError('Apenas o administrador busca detalhes da produção.')
    }

    const q = e.request.url.query()
    const teto = Math.min(Number(q.get('limite') || 12) || 12, 20)
    const validade = Number(q.get('horas') || 6) * 3600 * 1000

    const BASE = 'https://api.bling.com.br/Api/v3'
    const segredo = $secrets.get('BLING_CLIENT_SECRET') || ''
    const chave = $security.sha256(segredo).slice(0, 32)

    let token = ''
    try {
      const reg = $app.findFirstRecordByFilter('bling_config', 'chave = {:c}', { c: 'bling' })
      const bruto = reg.getString('access_token_cifrado') || ''
      if (bruto && segredo) token = $security.decrypt(bruto, chave)
    } catch (_) {}
    if (!token) token = $secrets.get('BLING_ACCESS_TOKEN') || ''
    if (!token) return e.json(400, { error: 'O Bling não está autorizado no Rota.' })

    // Só as que aparecem no painel: finalizada não precisa de detalhe novo.
    let candidatas = []
    try {
      candidatas = $app.findRecordsByFilter('bling_ops', 'id != ""', '-id', 500, 0)
    } catch (_) {
      candidatas = []
    }

    const agoraMs = Date.now()
    const fila = []
    for (let i = 0; i < candidatas.length; i++) {
      const r = candidatas[i]
      const fim = r.getString('fim_real')
      const sit = String(r.getString('situacao')).toLowerCase()
      // Finalizada e cancelada ficam de fora: o detalhe delas não muda e não é
      // o que o dono olha para decidir o dia.
      if (fim || sit.indexOf('finaliz') >= 0 || sit.indexOf('cancel') >= 0) continue

      const lido = r.getString('detalhe_em') || ''
      if (lido) {
        const quando = new Date(lido).getTime()
        if (!isNaN(quando) && agoraMs - quando < validade) continue
      }
      fila.push(r)
      if (fila.length >= teto) break
    }

    let buscadas = 0
    let com_modelo = 0
    let com_observacao = 0
    const erros = []

    for (let i = 0; i < fila.length; i++) {
      const reg = fila[i]
      const idBling = reg.getString('bling_id')
      if (!idBling) continue

      let det = null
      try {
        const r = $http.send({
          url: BASE + '/ordens-producao/' + encodeURIComponent(idBling),
          method: 'GET',
          headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' },
          timeout: 30,
        })
        if (r.statusCode === 401) {
          return e.json(401, { error: 'O Bling recusou o token. Reautorize em Configurações.' })
        }
        if (r.statusCode === 200) det = (r.json && r.json.data) || null
        else erros.push('OP ' + reg.get('numero') + ': status ' + r.statusCode)
      } catch (err) {
        erros.push('OP ' + reg.get('numero') + ': ' + String(err).slice(0, 80))
        continue
      }

      buscadas++
      if (!det) continue

      // ---- modelo/código/descrição saem do primeiro item ----
      let modelo = ''
      let codigo = ''
      let descricao = ''
      const itens = det.itens || []
      if (itens.length > 0) {
        const it = itens[0] || {}
        const p = it.produto || {}
        modelo = String(p.nome || '').trim()
        codigo = String(p.codigo || '').trim()
        descricao = String(p.descricao || '').trim()
        // A quantidade do primeiro item ajuda a saber se é lote.
        const qt = Number(it.quantidade || 0)
        if (qt > 1) modelo = modelo + ' (x' + qt + ')'
      }

      const obs = String(det.observacoes || '')
      if (modelo) com_modelo++
      if (obs) com_observacao++

      reg.set('modelo', modelo)
      reg.set('modelo_codigo', codigo)
      reg.set('modelo_descricao', descricao)
      reg.set('observacoes', obs)
      reg.set('qtd_itens', Array.isArray(itens) ? itens.length : 0)
      // Data real de início/fim também vem melhor no detalhe.
      const ini = String(det.dataInicio || '')
      const fim = String(det.dataFim || '')
      if (ini && ini.length >= 10 && ini.indexOf('0000') !== 0)
        reg.set('ini_real', ini.slice(0, 10))
      if (fim && fim.length >= 10 && fim.indexOf('0000') !== 0)
        reg.set('fim_real', fim.slice(0, 10))
      reg.set('detalhe_em', new Date().toISOString())

      try {
        $app.save(reg)
      } catch (err) {
        erros.push('gravar OP ' + reg.get('numero') + ': ' + String(err).slice(0, 80))
      }
    }

    return e.json(200, {
      ok: true,
      na_fila: fila.length,
      buscadas: buscadas,
      com_modelo: com_modelo,
      com_observacao: com_observacao,
      erros: erros,
      detalhe_em: new Date().toISOString(),
    })
  },
  $apis.requireAuth(),
)
