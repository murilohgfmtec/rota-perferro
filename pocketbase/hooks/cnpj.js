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
 *
 * FONTES, EM ORDEM:
 *   1. BrasilAPI  — grátis, sem chave. Testada em 10/12/2026 com o CNPJ da
 *      FLASH COMPANY: devolveu razão social, situação, endereço e telefone.
 *      Mas não tem SLA: é mantida pela comunidade e pode oscilar.
 *   2. CNPJ.ws    — grátis, sem chave, 3 consultas por minuto. Cobre a queda.
 *
 * ARMADILHA DO JSVM (já me custou build vermelho): função declarada no TOPO do
 * arquivo NÃO é visível dentro do callback do routerAdd — o PocketBase roda os
 * callbacks em outro pool de VM. Por isso toda a lógica, inclusive a validação
 * do dígito verificador, fica DENTRO do callback.
 *
 * NUNCA grava nada. Só devolve dado para a tela preencher.
 */
routerAdd('GET', '/backend/v1/cnpj/{cnpj}', (e) => {
  // Exige login: consulta de CNPJ é recurso interno, não público.
  if (!e.auth?.id) return e.unauthorizedError('Precisa estar logado.')

  // pathParam não existe neste runtime: extraio o CNPJ do caminho da URL.
  const bruto = String(e.request.url.path || '')
  const soDigitos = (bruto.split('/').pop() || '').replace(/[^0-9]/g, '')
  if (soDigitos.length !== 14) {
    return e.json(400, {
      ok: false,
      motivo: 'CNPJ precisa ter 14 digitos.',
      recebido: soDigitos.length,
    })
  }

  /* Validação do dígito verificador — inline de propósito (ver comentário do topo). */
  const cnpjValido = function (digitos) {
    // Todos os dígitos iguais passam no cálculo, mas não existem.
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

  if (!cnpjValido(soDigitos)) {
    return e.json(400, {
      ok: false,
      motivo: 'CNPJ invalido: o digito verificador nao confere. Confira o numero digitado.',
    })
  }

  /* Normaliza a resposta das duas APIs para um formato só. */
  const montar = function (d) {
    const est = d.estabelecimento || {}
    const num = String(d.numero || '').trim()
    return {
      cnpj: soDigitos,
      razao_social: d.razao_social || d.nome || '',
      nome_fantasia: d.nome_fantasia || est.nome_fantasia || '',
      situacao: d.descricao_situacao_cadastral || est.situacao_cadastral || '',
      telefone: (function () {
        // BrasilAPI: ddd_telefone_1 = "4334257101"
        if (d.ddd_telefone_1) return String(d.ddd_telefone_1).replace(/[^0-9]/g, '')
        // CNPJ.ws: estabelecimento.telefone1 = "4334257101"
        if (est.telefone1) return String(est.telefone1).replace(/[^0-9]/g, '')
        return ''
      })(),
      email: d.email || est.email || '',
      cep: String(d.cep || est.cep || '').replace(/[^0-9]/g, ''),
      logradouro: d.logradouro || est.logradouro || '',
      numero: num,
      complemento: d.complemento || est.complemento || '',
      bairro: d.bairro || est.bairro || '',
      cidade: d.municipio || (est.cidade && est.cidade.nome) || '',
      estado: d.uf || (est.estado && est.estado.sigla) || '',
    }
  }

  const fontes = []
  let achado = null
  let deOnde = ''

  // ── FONTE 1: BrasilAPI ──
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
     * 404 nas duas frentes tem dois significados possíveis, e eu não escolho um
     * no chute: pode ser CNPJ inexistente, ou as duas APIs fora do ar. A
     * resposta diz o status de cada uma para a tela mostrar a mensagem certa.
     */
    let todas404 = fontes.length > 0
    for (let i = 0; i < fontes.length; i++) {
      if (fontes[i].status !== 404) todas404 = false
    }
    return e.json(404, {
      ok: false,
      motivo: todas404
        ? 'CNPJ nao encontrado na base da Receita. Confira o numero.'
        : 'Nao foi possivel consultar agora: as fontes de consulta nao responderam. Tente de novo em instantes, ou preencha os dados a mao.',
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

// Clientes novos precisam de documento. Cadastros legados continuam
// editáveis enquanto não houver mudança no CPF/CNPJ.
onRecordCreate((e) => {
  // CRM inline: documentoValido
  function documentoValido(valor) {
    const documento = String(valor || '').replace(/\D/g, '')
    if (![11, 14].includes(documento.length) || /^(\d)\1+$/.test(documento)) return false

    function digito(base, pesos) {
      const resto = pesos.reduce((soma, peso, i) => soma + Number(base[i]) * peso, 0) % 11
      return resto < 2 ? 0 : 11 - resto
    }

    const cpf = documento.length === 11
    const base = documento.slice(0, -2)
    const pesos = cpf ? [10, 9, 8, 7, 6, 5, 4, 3, 2] : [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
    const primeiro = digito(base, pesos)
    const segundo = digito(base + primeiro, [cpf ? 11 : 6, ...pesos])
    return documento === base + primeiro + segundo
  }
  // Fim CRM inline
  if (!documentoValido(e.record.getString('document'))) {
    throw new BadRequestError('Informe um CPF ou CNPJ válido no cadastro do cliente.')
  }
  e.next()
}, 'clients')

onRecordUpdate((e) => {
  // CRM inline: documentoValido
  function documentoValido(valor) {
    const documento = String(valor || '').replace(/\D/g, '')
    if (![11, 14].includes(documento.length) || /^(\d)\1+$/.test(documento)) return false

    function digito(base, pesos) {
      const resto = pesos.reduce((soma, peso, i) => soma + Number(base[i]) * peso, 0) % 11
      return resto < 2 ? 0 : 11 - resto
    }

    const cpf = documento.length === 11
    const base = documento.slice(0, -2)
    const pesos = cpf ? [10, 9, 8, 7, 6, 5, 4, 3, 2] : [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
    const primeiro = digito(base, pesos)
    const segundo = digito(base + primeiro, [cpf ? 11 : 6, ...pesos])
    return documento === base + primeiro + segundo
  }
  // Fim CRM inline
  const documento = e.record.getString('document')
  if (
    documento !== e.record.original().getString('document') &&
    !documentoValido(documento)
  ) {
    throw new BadRequestError('Informe um CPF ou CNPJ válido no cadastro do cliente.')
  }
  e.next()
}, 'clients')
