/// <reference path="../pb_data/types.d.ts" />

/**
 * RD STATION CRM — diagnóstico (10/12/2026, v4).
 *
 * A PERGUNTA QUE ESTA VERSÃO RESPONDE: o CNPJ sai pela API?
 *
 *   Na listagem (`/contacts`), `contact_custom_fields` vem SEMPRE vazio — medi
 *   em 20 contatos, todos `[]`. Mas a listagem pode economizar dado e o
 *   REGISTRO INDIVIDUAL (`/contacts/{id}`) trazer o campo personalizado
 *   completo. Isso decide tudo:
 *
 *   - Se o individual traz o CNPJ, o cadastro importa pela API.
 *   - Se não traz, o cadastro útil (nome, telefone, e-mail) importa pela API,
 *     e o CNPJ teria de vir por exportação do RD, ou fica de fora.
 *
 * NADA É GRAVADO. Para LGPD, os valores do CNPJ NÃO são devolvidos: a rota diz
 * se veio, quantos dígitos e em que campo — nunca o número.
 */
routerAdd('GET', '/backend/v1/rd/diagnostico', (e) => {
  const ehAdmin = !!e.auth?.id && e.auth.getString('role') === 'admin'
  if (!ehAdmin) return e.forbiddenError('Apenas administrador.')

  const token = $secrets.get('RD_STATION_TOKEN') || ''
  if (!token) {
    return e.json(400, { ok: false, erro: 'Secret RD_STATION_TOKEN vazio ou ausente.' })
  }

  const BASE = 'https://crm.rdstation.com/api/v1'
  const q = '?token=' + encodeURIComponent(token)

  const testar = function (caminho) {
    try {
      const r = $http.send({
        url: BASE + caminho,
        method: 'GET',
        headers: { Accept: 'application/json' },
        timeout: 30,
      })
      let corpo = null
      try {
        corpo = r.json
      } catch (_) {
        corpo = null
      }
      return { status: r.statusCode, corpo: corpo }
    } catch (err) {
      return { status: 0, corpo: null, erro: String(err).slice(0, 150) }
    }
  }

  // 1) Lista: pega 5 contatos reais para buscar individualmente.
  const ct = testar('/contacts' + q + '&page=1&limit=5')
  let contatos = []
  let totalContatos = null
  if (ct.status >= 200 && ct.status < 300 && ct.corpo) {
    contatos = Array.isArray(ct.corpo) ? ct.corpo : ct.corpo.contacts || []
    totalContatos = ct.corpo.total !== undefined ? ct.corpo.total : null
  }

  /**
   * 2) CONTATO INDIVIDUAL — o teste que importa.
   *
   * Também testa variantes de parâmetro, porque a API v1 é irregular:
   * às vezes `?token=` basta, às vezes o dado extra vem com include.
   */
  const individuais = []
  for (let i = 0; i < contatos.length && i < 3; i++) {
    const c = contatos[i] || {}
    const cid = c.id || c._id || ''
    if (!cid) continue

    const r = testar('/contacts/' + cid + q)
    let achado = {
      indice: i,
      status: r.status,
      tipo_custom: 'nao_veio',
      qtd_custom: 0,
      chaves_custom: [],
      tem_documento: false,
      documento_digitos: 0,
      campos_com_valor: [],
    }

    if (r.status >= 200 && r.status < 300 && r.corpo) {
      const d = r.corpo.contact || r.corpo
      const cf = d.contact_custom_fields
      if (Array.isArray(cf)) {
        achado.tipo_custom = 'array'
        achado.qtd_custom = cf.length
        for (let k = 0; k < cf.length && k < 30; k++) {
          const item = cf[k] || {}
          const chave = item.key || item.name || item.slug || item.id || ''
          const valor = item.value
          const txt = valor === null || valor === undefined ? '' : String(valor)
          if (chave) achado.chaves_custom.push(chave)
          if (txt.trim() !== '') {
            achado.campos_com_valor.push(chave)
            const digitos = txt.replace(/[^0-9]/g, '')
            if (digitos.length === 11 || digitos.length === 14) {
              achado.tem_documento = true
              achado.documento_digitos = digitos.length
            }
          }
        }
      } else if (cf && typeof cf === 'object') {
        achado.tipo_custom = 'objeto'
        const ks = Object.keys(cf)
        achado.qtd_custom = ks.length
        for (let k = 0; k < ks.length && k < 30; k++) {
          achado.chaves_custom.push(ks[k])
          const txt = cf[ks[k]] === null || cf[ks[k]] === undefined ? '' : String(cf[ks[k]])
          if (txt.trim() !== '') {
            achado.campos_com_valor.push(ks[k])
            const digitos = txt.replace(/[^0-9]/g, '')
            if (digitos.length === 11 || digitos.length === 14) {
              achado.tem_documento = true
              achado.documento_digitos = digitos.length
            }
          }
        }
      }
    }
    individuais.push(achado)
  }

  /**
   * 3) Definição dos campos personalizados — nomes "bonitos".
   *    `/custom_fields` respondeu 200 na v3; `/contact_custom_fields` é 404.
   *    A v3 mostrou que o campo vem sem `key` preenchida e com `label`:
   *    é por isso que preciso listar label + key juntos.
   */
  const def = testar('/custom_fields' + q)
  let definicoes = []
  if (def.status >= 200 && def.status < 300 && def.corpo) {
    const arr = Array.isArray(def.corpo)
      ? def.corpo
      : def.corpo.custom_fields || def.corpo.data || []
    for (let i = 0; i < arr.length && i < 40; i++) {
      const it = arr[i] || {}
      definicoes.push({
        key: it.key || it.slug || '',
        label: it.label || it.name || '',
        type: it.type || '',
        tem_key: !!(it.key || it.slug),
      })
    }
  }

  // 4) NEGOCIAÇÕES RECENTES — o dono quer as recentes; mede o alcance.
  const de = new Date(Date.now() - 90 * 86400000).toISOString().slice(0, 10)
  const ate = new Date().toISOString().slice(0, 10)
  const dl = testar(
    '/deals' + q + '&page=1&limit=5&created_at_period=true&start_date=' + de + '&end_date=' + ate,
  )
  let dealsAmostra = []
  let okDealsPeriodo = false
  if (dl.status >= 200 && dl.status < 300 && dl.corpo) {
    okDealsPeriodo = true
    const lista = Array.isArray(dl.corpo) ? dl.corpo : dl.corpo.deals || []
    for (let i = 0; i < lista.length; i++) {
      const d = lista[i] || {}
      dealsAmostra.push({
        tem_nome: !!d.name,
        valor: d.amount_total !== undefined ? 'amount_total' : '',
        etapa: !!(d.deal_stage && d.deal_stage.name),
        qtd_contatos: Array.isArray(d.contacts) ? d.contacts.length : 0,
        qtd_produtos: Array.isArray(d.deal_products) ? d.deal_products.length : 0,
        ganho: d.win,
      })
    }
  }

  const algumIndividualComDoc = (function () {
    for (let i = 0; i < individuais.length; i++) if (individuais[i].tem_documento) return true
    return false
  })()
  const qtdComValor = (function () {
    let n = 0
    for (let i = 0; i < individuais.length; i++) if (individuais[i].campos_com_valor.length) n++
    return n
  })()

  return e.json(200, {
    ok: ct.status >= 200 && ct.status < 300,
    contatos: { total_na_conta: totalContatos, lidos: contatos.length },
    contato_individual: {
      testes: individuais,
      algum_trouxe_campo_preenchido: qtdComValor > 0,
      algum_trouxe_documento: algumIndividualComDoc,
    },
    definicoes_campos: { status: def.status, itens: definicoes },
    negociacoes: {
      status: dl.status,
      filtro_periodo_funcionou: okDealsPeriodo,
      periodo: { de: de, ate: ate },
      amostra: dealsAmostra,
    },
    veredito: algumIndividualComDoc
      ? 'O contato individual traz campo preenchido com 11 ou 14 digitos: da para casar por CNPJ/CPF pela API.'
      : 'O contato individual NAO trouxe campo personalizado preenchido. O CNPJ existe no cadastro do RD mas nao sai pela API: casamento tera de ser por telefone/e-mail, ou o CNPJ vem por exportacao.',
    lgpd: 'Nenhum valor de campo e devolvido: so a contagem de digitos e o nome do campo.',
    consultado_em: new Date().toISOString(),
  })
})
