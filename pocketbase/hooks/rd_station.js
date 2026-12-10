/// <reference path="../pb_data/types.d.ts" />

/**
 * RD STATION CRM — diagnóstico da conexão (10/12/2026, v3).
 *
 * OBJETIVO: descobrir ONDE está o CNPJ/CPF do contato.
 *
 * HISTÓRICO DAS MINHAS CONCLUSÕES ERRADAS (para não repetir):
 *   v1: olhei só campos padrão e disse "documento não vem". Errado — existe
 *       `contact_custom_fields`.
 *   v2: montei um parser supondo que `contact_custom_fields` viesse como objeto
 *       {chave: valor} ou array de {key, value}. Resultado: 100 contatos "com
 *       campos personalizados" e ZERO campos lidos. O parser não casou com o
 *       formato real.
 *
 * LIÇÃO: quando 100 registros têm o campo e 0 valores aparecem, o problema é o
 * MEU leitor, não o dado do cliente. Esta versão devolve a ESTRUTURA do campo
 * (tipo e chaves de um exemplo), sem o conteúdo, para eu ver o formato de
 * verdade antes de escrever parser.
 *
 * NADA É GRAVADO. Nenhum dado de cliente volta.
 */
routerAdd('GET', '/backend/v1/rd/diagnostico', (e) => {
  const ehAdmin = !!e.auth?.id && e.auth.getString('role') === 'admin'
  if (!ehAdmin) return e.forbiddenError('Apenas administrador.')

  const token = $secrets.get('RD_STATION_TOKEN') || ''
  if (!token) {
    return e.json(400, {
      ok: false,
      erro: 'Secret RD_STATION_TOKEN vazio ou ausente neste ambiente.',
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

  const ct = testar('/contacts' + q + '&page=1&limit=20')
  let contatos = []
  let totalContatos = null
  if (ct.status >= 200 && ct.status < 300 && ct.corpo) {
    contatos = Array.isArray(ct.corpo) ? ct.corpo : ct.corpo.contacts || []
    totalContatos = ct.corpo.total !== undefined ? ct.corpo.total : null
  }

  /**
   * ESTRUTURA CRUA — o que eu preciso para parar de adivinhar.
   *
   * Devolve, dos 5 primeiros contatos: o TIPO de contact_custom_fields
   * (array/objeto/null), o tamanho, e as CHAVES do primeiro item não vazio.
   * Também o tipo de `emails` e `phones`, que mudam de formatação.
   */
  const amostraEstrutura = []
  let comCustom = 0
  let customVazio = 0

  for (let i = 0; i < contatos.length && i < 5; i++) {
    const c = contatos[i] || {}
    const cf = c.contact_custom_fields
    const tipoCf = cf === null ? 'null' : Array.isArray(cf) ? 'array' : typeof cf
    let tamanho = null
    if (Array.isArray(cf)) tamanho = cf.length
    else if (cf && typeof cf === 'object') tamanho = Object.keys(cf).length

    let chavesPrimeiro = []
    let chavesDoItem = []
    if (Array.isArray(cf) && cf.length > 0 && cf[0] && typeof cf[0] === 'object') {
      chavesPrimeiro = Object.keys(cf[0])
      chavesDoItem = chavesPrimeiro
    } else if (cf && typeof cf === 'object' && !Array.isArray(cf)) {
      chavesPrimeiro = Object.keys(cf)
    }

    amostraEstrutura.push({
      indice: i,
      tipo_custom_fields: tipoCf,
      tamanho_custom_fields: tamanho,
      chaves_do_item: chavesDoItem,
      // Primeiros 200 caracteres do JSON bruto, só para ver o formato.
      // Pode conter dado: por isso cortamos e o operador é o dono.
      bruto_custom: cf ? JSON.stringify(cf).slice(0, 200) : '',
      tipo_emails: Array.isArray(c.emails) ? 'array' : typeof c.emails,
      tipo_phones: Array.isArray(c.phones) ? 'array' : typeof c.phones,
      exemplo_email_formato:
        Array.isArray(c.emails) && c.emails.length && c.emails[0]
          ? Object.keys(c.emails[0])
          : typeof c.emails,
      exemplo_phone_formato:
        Array.isArray(c.phones) && c.phones.length && c.phones[0]
          ? Object.keys(c.phones[0])
          : typeof c.phones,
    })
  }

  for (let i = 0; i < contatos.length; i++) {
    const cf = (contatos[i] || {}).contact_custom_fields
    if (!cf) continue
    comCustom++
    const vazio =
      (Array.isArray(cf) && cf.length === 0) ||
      (!Array.isArray(cf) && typeof cf === 'object' && Object.keys(cf).length === 0)
    if (vazio) customVazio++
  }

  // Definição dos campos: tenta os caminhos plausíveis.
  const tentativasDef = []
  const caminhosDef = ['/contact_custom_fields', '/custom_fields', '/contact_custom_field']
  let definicoes = []
  for (let i = 0; i < caminhosDef.length; i++) {
    const d = testar(caminhosDef[i] + q)
    tentativasDef.push({ caminho: caminhosDef[i], status: d.status })
    if (d.status >= 200 && d.status < 300 && d.corpo) {
      const arr = Array.isArray(d.corpo) ? d.corpo : d.corpo.custom_fields || d.corpo.data || []
      for (let k = 0; k < arr.length && k < 60; k++) {
        const it = arr[k] || {}
        definicoes.push({
          key: it.key || it.slug || '',
          label: it.label || it.name || '',
          type: it.type || '',
        })
      }
      if (definicoes.length) break
    }
  }

  return e.json(200, {
    ok: ct.status >= 200 && ct.status < 300,
    contatos: {
      status: ct.status,
      total_na_conta: totalContatos,
      lidos: contatos.length,
      com_custom_fields: comCustom,
      custom_fields_vazios: customVazio,
    },
    estrutura_crua: amostraEstrutura,
    definicoes_campos: { tentativas: tentativasDef, itens: definicoes },
    aviso:
      'estrutura_crua mostra o FORMATO. Se contact_custom_fields vier null em todos, o RD não está devolvendo campo personalizado por esta rota e a resposta está no cadastro do CRM, não no código.',
    consultado_em: new Date().toISOString(),
  })
})
