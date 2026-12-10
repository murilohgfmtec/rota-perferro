/// <reference path="../pb_data/types.d.ts" />

/**
 * RD STATION CRM — diagnóstico da conexão (10/12/2026, v2).
 *
 * OBJETIVO: provar que o token funciona e descobrir ONDE está o CNPJ/CPF.
 *
 * POR QUE A v2 EXISTE: na v1 eu olhei só os campos padrão do contato e concluí
 * que "documento não vem". Errado: o contato tem `contact_custom_fields`, e é
 * lá que o CNPJ costuma morar. Antes de pedir qualquer mudança no cadastro do
 * RD, provar se o dado já está disponível. Já errei uma vez hoje concluindo
 * "não existe" sem conferir o lugar certo (a composição do CP1400).
 *
 * O QUE ELA RESPONDE:
 *   1. O token é aceito?
 *   2. Quantos contatos existem (visibilidade do token)?
 *   3. QUAIS campos personalizados existem e com que nome?
 *   4. Algum deles parece CNPJ/CPF, e está preenchido?
 *
 * NADA É GRAVADO. Nenhum dado de cliente volta na resposta — só o FORMATO:
 * nomes de campo, se está preenchido, quantos caracteres, quantos dígitos.
 */
routerAdd('GET', '/backend/v1/rd/diagnostico', (e) => {
  const ehAdmin = !!e.auth?.id && e.auth.getString('role') === 'admin'
  if (!ehAdmin) return e.forbiddenError('Apenas administrador.')

  const token = $secrets.get('RD_STATION_TOKEN') || ''
  if (!token) {
    return e.json(400, {
      ok: false,
      erro: 'Secret RD_STATION_TOKEN vazio ou ausente neste ambiente.',
      dica: 'Secrets do preview e de produção são separados: gravar em um não grava no outro.',
    })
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
      return { status: 0, corpo: null, erro: String(err).slice(0, 200) }
    }
  }

  // Filtro preguiçoso: acha chave cujo nome pareça documento.
  const pareceDocumento = function (nome) {
    const n = String(nome || '').toLowerCase()
    return (
      n.indexOf('cnpj') >= 0 ||
      n.indexOf('cpf') >= 0 ||
      n.indexOf('document') >= 0 ||
      n.indexOf('doc') === 0 ||
      n.indexOf('inscricao') >= 0 ||
      n.indexOf('inscrição') >= 0
    )
  }

  // 1) CONTATOS — 100 de uma vez, para ter amostra melhor dos custom fields.
  const ct = testar('/contacts' + q + '&page=1&limit=100')
  let totalContatos = null
  let contatos = []
  if (ct.status >= 200 && ct.status < 300 && ct.corpo) {
    contatos = Array.isArray(ct.corpo) ? ct.corpo : ct.corpo.contacts || []
    totalContatos = ct.corpo.total !== undefined ? ct.corpo.total : null
  }

  /**
   * MAPA DOS CAMPOS PERSONALIZADOS.
   *
   * Varre a amostra e monta, por chave: quantos contatos têm aquele campo,
   * quantos vêm preenchidos, e o tamanho típico do valor. Só isso — o valor
   * em si não sai daqui (LGPD).
   */
  const camposMap = {}
  let comCustom = 0

  for (let i = 0; i < contatos.length; i++) {
    const c = contatos[i] || {}
    const cf = c.contact_custom_fields
    if (!cf) continue
    comCustom++

    // O RD pode devolver como objeto {chave: valor} ou como array de {key,value}.
    const pares = []
    if (Array.isArray(cf)) {
      for (let k = 0; k < cf.length; k++) {
        const item = cf[k] || {}
        pares.push({ chave: item.key || item.name || item.slug || '', valor: item.value })
      }
    } else if (typeof cf === 'object') {
      const chaves = Object.keys(cf)
      for (let k = 0; k < chaves.length; k++) {
        pares.push({ chave: chaves[k], valor: cf[chaves[k]] })
      }
    }

    for (let p = 0; p < pares.length; p++) {
      const chave = String(pares[p].chave || '')
      if (!chave) continue
      if (!camposMap[chave]) {
        camposMap[chave] = { chave: chave, preenchidos: 0, tamanhos: [], exemplo_formato: '' }
      }
      const bruto = pares[p].valor
      const txt = bruto === null || bruto === undefined ? '' : String(bruto)
      if (txt.trim() !== '') {
        camposMap[chave].preenchidos++
        if (camposMap[chave].tamanhos.length < 20) camposMap[chave].tamanhos.push(txt.length)
        if (!camposMap[chave].exemplo_formato) {
          // Formato mascarado: mostra a PONTUAÇÃO, não o conteúdo.
          const soDigitos = txt.replace(/[^0-9]/g, '').length
          const temPonto = txt.indexOf('.') >= 0
          const temBarra = txt.indexOf('/') >= 0
          const temTraco = txt.indexOf('-') >= 0
          camposMap[chave].exemplo_formato =
            'digitos=' +
            soDigitos +
            (temPonto ? ' ponto' : '') +
            (temBarra ? ' barra' : '') +
            (temTraco ? ' traco' : '')
        }
      }
    }
  }

  const listaCampos = []
  const chaves = Object.keys(camposMap)
  for (let i = 0; i < chaves.length; i++) {
    const c = camposMap[chaves[i]]
    let media = 0
    if (c.tamanhos.length) {
      let soma = 0
      for (let t = 0; t < c.tamanhos.length; t++) soma += c.tamanhos[t]
      media = Math.round(soma / c.tamanhos.length)
    }
    listaCampos.push({
      chave: c.chave,
      preenchidos: c.preenchidos,
      de_quantos_lidos: contatos.length,
      tamanho_medio: media,
      formato: c.exemplo_formato,
      parece_documento: pareceDocumento(c.chave),
    })
  }
  // Mais preenchidos primeiro: é o que interessa.
  listaCampos.sort(function (a, b) {
    return b.preenchidos - a.preenchidos
  })

  // 2) Definição dos campos personalizados (nomes "bonitos" e tipo).
  const def = testar('/contact_custom_fields' + q)
  let definicoes = []
  if (def.status >= 200 && def.status < 300 && def.corpo) {
    const arr = Array.isArray(def.corpo) ? def.corpo : def.corpo.contact_custom_fields || []
    for (let i = 0; i < arr.length && i < 60; i++) {
      const d = arr[i] || {}
      definicoes.push({
        key: d.key || d.slug || d.id || '',
        label: d.label || d.name || '',
        type: d.type || '',
        parece_documento: pareceDocumento(d.label || d.key || d.name),
      })
    }
  }

  const comDocumento = []
  for (let i = 0; i < listaCampos.length; i++) {
    if (listaCampos[i].parece_documento && listaCampos[i].preenchidos > 0) {
      comDocumento.push(listaCampos[i])
    }
  }

  return e.json(200, {
    ok: ct.status >= 200 && ct.status < 300,
    contatos: {
      status: ct.status,
      total_na_conta: totalContatos,
      lidos_nesta_amostra: contatos.length,
      com_campos_personalizados: comCustom,
    },
    campos_personalizados: {
      status_definicao: def.status,
      definicoes: definicoes,
      preenchimento: listaCampos,
    },
    documento: {
      achou_campo_de_documento: comDocumento.length > 0,
      candidatos: comDocumento,
      leitura:
        comDocumento.length > 0
          ? 'Existe campo com cara de CNPJ/CPF e há valor nele: dá para casar cliente por documento.'
          : 'Nenhum campo com cara de documento tem valor preenchido. Nesse caso o casamento terá de ser por telefone/e-mail — ou o campo precisa ser criado e preenchido no RD.',
    },
    lgpd: 'A resposta traz apenas nomes de campo, contagens e formato mascarado. Nenhum dado de cliente sai daqui.',
    consultado_em: new Date().toISOString(),
  })
})
