/// <reference path="../pb_data/types.d.ts" />

/**
 * CONSULTA DE CNPJ PARA O CADASTRO DE CLIENTE — 10/12/2026.
 *
 * PEDIDO DO DONO: "ao cadastrar um cliente, com apenas a razão social ou CNPJ,
 * ele realizar a busca por CNPJ e já puxar os dados do cliente, como nome,
 * endereço e telefone".
 *
 * POR QUE A BUSCA É NO SERVIDOR E NÃO NO NAVEGADOR:
 *   1. CORS: as APIs públicas não liberam chamada direta do browser.
 *   2. FALLBACK: com duas fontes, uma falha não derruba o cadastro.
 *   3. A chave de uma eventual API paga ficaria em secret, nunca no bundle.
 *
 * FONTES, EM ORDEM:
 *   1. BrasilAPI  — grátis, sem chave. Testada em 10/12/2026 com o CNPJ da
 *      FLASH COMPANY: devolveu razão social, situação, endereço e telefone.
 *      MAS não tem SLA: é mantida pela comunidade e pode oscilar.
 *   2. CNPJ.ws    — grátis, sem chave, 3 consultas por minuto. Cobre a queda
 *      da primeira.
 *
 * REGRAS QUE ESTA ROTA SEGUE:
 *   - NUNCA grava nada. Só devolve dado para a tela preencher.
 *   - Normaliza o CNPJ para 14 dígitos: o usuário digita com ponto, barra e
 *     traço, e a API só aceita número.
 *   - Valida o dígito verificador ANTES de chamar a API: erro de digitação não
 *     gasta requisição nem espera 30 segundos.
 *   - Devolve erro legível, não stack trace.
 *
 * LIMITE HONESTO: o e-mail raramente vem (a Receita não exige). Nome fantasia
 * também pode faltar. A tela precisa permitir completar à mão.
 */

/* Valida CNPJ pelo dígito verificador. Puro cálculo, sem dependência. */
const cnpjValido = function (digitos) {
  if (!digitos || digitos.length !== 14) return false
  // Todos os dígitos iguais (00000000000000) passam no cálculo, mas não existem.
  if (/^(\d)\1{13}$/.test(digitos)) return false

  const calc = function (base) {
    let peso = base.length - 7
    let soma = 0
    for (let i = 0; i < base.length; i++) {
      soma += Number(base[i]) * peso
      peso--
      if (peso < 2) peso = 9
    }
    const resto = soma % 11
    return resto < 2 ? 0 : 11 - resto
  }

  const dv1 = calc(digitos.slice(0, 12))
  const dv2 = calc(digitos.slice(0, 13))
  return digitos[12] === String(dv1) && digitos[13] === String(dv2)
}

routerAdd('GET', '/backend/v1/cnpj/{cnpj}', (e) => {
  // Exige login: consulta de CNPJ é recurso interno, não público.
  if (!e.auth?.id) return e.unauthorizedError('Precisa estar logado.')

  const bruto = String(e.request.url.query().get('cnpj') || '')
  const soDigitos = bruto.replace(/[^0-9]/g, '')

  if (soDigitos.length !== 14) {
    return e.json(400, {
      ok: false,
      motivo: 'CNPJ precisa ter 14 digitos.',
      recebido: soDigitos.length,
    })
  }
  if (!cnpjValido(soDigitos)) {
    return e.json(400, {
      ok: false,
      motivo: 'CNPJ invalido: o digito verificador nao confere. Confira o numero digitado.',
    })
  }

  /* Monta a resposta no formato que a tela usa, venha de onde vier. */
  const montar = function (d) {
    const num = String(d.numero || '').trim()
    return {
      cnpj: soDigitos,
      razao_social: d.razao_social || d.nome || '',
      nome_fantasia: d.nome_fantasia || '',
      situacao:
        d.descricao_situacao_cadastral ||
        (d.estabelecimento && d.estabelecimento.situacao_cadastral) ||
        '',
      telefone: (function () {
        // BrasilAPI: ddd_telefone_1 = "4334257101"
        if (d.ddd_telefone_1) return String(d.ddd_telefone_1)
        // CNPJ.ws: estabelecimento.telefone1 = "4334257101"
        const est = d.estabelecimento || {}
        const t1 = est.telefone1 || ''
        if (t1) return String(t1).replace(/[^0-9]/g, '')
        return ''
      })(),
      email: d.email || (d.estabelecimento && d.estabelecimento.email) || '',
      cep: (function () {
        const c = d.cep || (d.estabelecimento && d.estabelecimento.cep) || ''
        return String(c).replace(/[^0-9]/g, '')
      })(),
      logradouro: d.logradouro || (d.estabelecimento && d.estabelecimento.logradouro) || '',
      numero: num,
      complemento: d.complemento || (d.estabelecimento && d.estabelecimento.complemento) || '',
      bairro: d.bairro || (d.estabelecimento && d.estabelecimento.bairro) || '',
      cidade:
        d.municipio ||
        (d.estabelecimento && d.estabelecimento.cidade && d.estabelecimento.cidade.nome) ||
        '',
      estado:
        d.uf ||
        (d.estabelecimento && d.estabelecimento.estado && d.estabelecimento.estado.sigla) ||
        '',
    }
  }

  const fontes = []

  // ── FONTE 1: BrasilAPI ──
  let achado = null
  let deOnde = ''
  try {
    const r = $http.send({
      url: 'https://brasilapi.com.br/api/cnpj/v1/' + soDigitos,
      method: 'GET',
      headers: { Accept: 'application/json', 'User-Agent': 'RotaPerferro/1.0' },
      timeout: 25,
    })
    fontes.push({ fonte: 'brasilapi', status: r.statusCode })
    if (r.statusCode >= 200 && r.statusCode < 300 && r.json) {
      achado = montar(r.json)
      deOnde = 'brasilapi'
    }
  } catch (err) {
    fontes.push({ fonte: 'brasilapi', status: 0, erro: String(err).slice(0, 120) })
  }

  // ── FONTE 2: CNPJ.ws (só se a primeira falhou) ──
  if (!achado) {
    try {
      const r2 = $http.send({
        url: 'https://publica.cnpj.ws/cnpj/' + soDigitos,
        method: 'GET',
        headers: { Accept: 'application/json', 'User-Agent': 'RotaPerferro/1.0' },
        timeout: 25,
      })
      fontes.push({ fonte: 'cnpjws', status: r2.statusCode })
      if (r2.statusCode >= 200 && r2.statusCode < 300 && r2.json) {
        achado = montar(r2.json)
        deOnde = 'cnpjws'
      }
    } catch (err2) {
      fontes.push({ fonte: 'cnpjws', status: 0, erro: String(err2).slice(0, 120) })
    }
  }

  if (!achado) {
    /**
     * 404 nas duas frentes tem dois significados possíveis, e eu não vou
     * escolher um no chute: pode ser CNPJ inexistente, ou as duas APIs
     * estarem fora do ar. A resposta diz o status de cada uma para a tela
     * mostrar a mensagem certa.
     */
    const todas404 = (function () {
      let n = 0
      for (let i = 0; i < fontes.length; i++) if (fontes[i].status === 404) n++
      return n === fontes.length && fontes.length > 0
    })()
    return e.json(404, {
      ok: false,
      motivo: todas404
        ? 'CNPJ nao encontrado na base da Receita. Confira o numero.'
        : 'Nao foi possivel consultar agora. As fontes de consulta nao responderam — tente de novo em instantes, ou preencha a mao.',
      fontes: fontes,
    })
  }

  return e.json(200, {
    ok: true,
    fonte: deOnde,
    dados: achado,
    fontes_consultadas: fontes,
    aviso: achado.email
      ? ''
      : 'A Receita nao tem e-mail cadastrado para esta empresa. Preencha a mao se precisar.',
    consultado_em: new Date().toISOString(),
  })
})
