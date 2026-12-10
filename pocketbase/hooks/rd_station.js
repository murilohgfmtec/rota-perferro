/// <reference path="../pb_data/types.d.ts" />

/**
 * RD STATION CRM — diagnóstico da conexão (10/12/2026).
 *
 * OBJETIVO DESTA ROTA: provar que o token funciona ANTES de construir
 * importação. Ler contatos, negociações e itens de uma conta real e devolver
 * o que veio. Sem gravar nada.
 *
 * POR QUE ASSIM: o token vive num secret e eu não o vejo, então quem fala com
 * o RD é o hook. Ela é só leitura: nenhuma escrita no RD, nenhuma gravação no
 * banco do Rota.
 *
 * O QUE ELA RESPONDE:
 *   1. O token é aceito?
 *   2. Quantos contatos e negociações existem na conta (visibilidade do token)?
 *   3. Os campos vêm como esperado (nome, telefone, documento)?
 *
 * ATENÇÃO AO DIAGNÓSTICO DE VISIBILIDADE: o token do RD carrega o nível de
 * visibilidade do USUÁRIO que o gerou. Token de usuário "Restrito" devolve só
 * as negociações dele — e não dá erro. Se o número vier baixo, o problema é
 * visibilidade, não integração. Por isso a rota devolve a contagem.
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

  // Testa um caminho e devolve status + amostra, sem estourar a rota.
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

  const q = '?token=' + encodeURIComponent(token)

  // 1) CONTATOS — primeira página
  const ct = testar('/contacts' + q + '&page=1&limit=5')
  let amostraContatos = []
  let totalContatos = null
  if (ct.status >= 200 && ct.status < 300 && ct.corpo) {
    const lista = Array.isArray(ct.corpo) ? ct.corpo : ct.corpo.contacts || []
    totalContatos = ct.corpo.total !== undefined ? ct.corpo.total : null
    for (let i = 0; i < lista.length && i < 5; i++) {
      const c = lista[i] || {}
      // Guardamos só o FORMATO dos campos, não o dado do cliente.
      amostraContatos.push({
        id: c.id || c._id || '',
        tem_nome: !!c.name,
        tem_email: !!(c.emails && c.emails.length) || !!c.email,
        tem_telefone: !!(c.phones && c.phones.length) || !!c.phone,
        tem_documento: !!c.document || !!c.cnpj || !!c.cpf,
        campos: Object.keys(c).slice(0, 30),
      })
    }
  }

  // 2) NEGOCIAÇÕES — primeira página
  const dl = testar('/deals' + q + '&page=1&limit=5')
  let amostraDeals = []
  if (dl.status >= 200 && dl.status < 300 && dl.corpo) {
    const lista = Array.isArray(dl.corpo) ? dl.corpo : dl.corpo.deals || []
    for (let i = 0; i < lista.length && i < 5; i++) {
      const d = lista[i] || {}
      amostraDeals.push({
        id: d.id || d._id || '',
        tem_nome: !!d.name,
        tem_valor: d.amount_total !== undefined || d.total !== undefined,
        tem_etapa: !!(d.deal_stage && d.deal_stage.name),
        tem_contato: !!(d.contacts && d.contacts.length) || !!d.contact_id,
        campos: Object.keys(d).slice(0, 40),
      })
    }
  }

  return e.json(200, {
    ok: ct.status >= 200 && ct.status < 300,
    contatos: {
      status: ct.status,
      total_na_conta: totalContatos,
      amostra: amostraContatos,
      erro: ct.status >= 300 ? String(ct.corpo || ct.erro || '').slice(0, 300) : '',
    },
    negociacoes: {
      status: dl.status,
      amostra: amostraDeals,
      erro: dl.status >= 300 ? String(dl.corpo || dl.erro || '').slice(0, 300) : '',
    },
    leitura: 'Amostra mostra apenas o FORMATO dos campos, não o dado do cliente.',
    consultado_em: new Date().toISOString(),
  })
})
