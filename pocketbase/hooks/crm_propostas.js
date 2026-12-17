/// <reference path="../pb_data/types.d.ts" />

/**
 * Orçamento (proposta) — montar, salvar e emitir.
 *
 * O documento tem DOIS modos, e o mesmo código serve para os dois:
 *
 *   REVENDEDOR: logo da Perferro + logo do revendedor, e os dados do
 *               representante de quem atendeu.
 *   INTERNO:    só a logo da Perferro.
 *
 * O modo é decidido pelo campo `revendedor_id` da proposta — não por uma tela
 * diferente. Isso evita duas telas para manter e dois PDFs para consertar.
 *
 * FOTOS
 *  - cada item do orçamento carrega a foto do MODELO, vinda do cadastro do
 *    catálogo (`catalog_items.fotos`). O vendedor não procura arquivo.
 *  - o vendedor ainda pode anexar projeto, simulação 3D, planta ou memorial
 *    (`crm_propostas.anexos`), que entram como página de anexo no PDF.
 *
 * Rotas:
 *   GET  /backend/v1/crm/propostas/{id}/dados   — tudo que o PDF precisa
 *   POST /backend/v1/crm/propostas              — cria ou atualiza a proposta
 */

routerAdd(
  'GET',
  '/backend/v1/crm/propostas/{id}/dados',
  (e) => {
    const userId = e.auth?.id
    if (!userId) return e.unauthorizedError('auth required')

    const id = e.request.pathValue('id')
    let prop = null
    try {
      prop = $app.findRecordById('crm_propostas', id)
    } catch (_) {
      return e.json(404, { error: 'Orçamento não encontrado.' })
    }

    // Permissão: quem vê a negociação vê o orçamento dela.
    const negId = prop.getString('negociacao_id')
    let neg = null
    try {
      neg = $app.findRecordById('crm_negociacoes', negId)
    } catch (_) {
      return e.json(404, { error: 'A negociação deste orçamento não existe mais.' })
    }
    const role = e.auth.getString('role')
    const verTudo = role === 'admin' || e.auth.getBool('permissions', 'crm', 'view') === true
    const dono = neg.getString('responsavel_id') === userId
    if (!verTudo && !dono) {
      return e.forbiddenError('Você só vê os orçamentos que pode acompanhar.')
    }

    // ---------- cliente ----------
    const clienteId = neg.getString('client_id')
    let cliente = { nome: '', documento: '', endereco: '', cidade: '', telefone: '', email: '' }
    if (clienteId) {
      try {
        const c = $app.findRecordById('clients', clienteId)
        cliente = {
          nome: c.getString('name'),
          documento: c.getString('document'),
          endereco: c.getString('address'),
          cidade: [c.getString('city'), c.getString('state')].filter(Boolean).join(' / '),
          telefone: c.getString('phone'),
          email: c.getString('email'),
        }
      } catch (_) {}
    }

    // ---------- revendedor (opcional) ----------
    // Sem revendedor, o orçamento é interno: só a marca Perferro.
    const revId = prop.getString('revendedor_id')
    let revendedor = null
    if (revId) {
      try {
        const r = $app.findRecordById('crm_revendedores', revId)
        // Todos os campos do parceiro vão para o PDF: a seção "Parceiro
        // comercial" do documento precisa identificar quem vendeu (CNPJ,
        // endereço, contato), não só o nome.
        const logoRev = ''
        let logoArquivo = ''
        try {
          const nomesLogo = r.getStringSlice('logo')
          if (nomesLogo && nomesLogo.length) logoArquivo = String(nomesLogo[0])
        } catch (_) {}
        if (!logoArquivo) {
          const brutoLogo = r.getString('logo')
          if (brutoLogo) logoArquivo = String(brutoLogo).split(',')[0]
        }
        revendedor = {
          id: r.id,
          nome: r.getString('nome'),
          razao_social: r.getString('razao_social'),
          cnpj: r.getString('cnpj'),
          telefone: r.getString('telefone'),
          email: r.getString('email'),
          cidade: r.getString('cidade'),
          observacoes: r.getString('observacoes'),
          logo: logoArquivo
            ? '/api/files/' +
              r.collection().id +
              '/' +
              r.id +
              '/' +
              encodeURIComponent(logoArquivo.trim())
            : '',
          // Representante: o cadastrado no revendedor serve de padrão; o da
          // proposta sobrepõe quando o vendedor preencheu.
          representante: r.getString('representante'),
          representante_telefone: r.getString('representante_telefone'),
          representante_email: r.getString('representante_email'),
        }
        void logoRev
      } catch (_) {}
    }

    const representante = {
      nome: prop.getString('representante_nome') || (revendedor ? revendedor.representante : ''),
      telefone:
        prop.getString('representante_telefone') ||
        (revendedor ? revendedor.representante_telefone : ''),
      email:
        prop.getString('representante_email') || (revendedor ? revendedor.representante_email : ''),
    }
    // Se ninguém preencheu, usa quem criou a negociação.
    if (!representante.nome) {
      const respId = neg.getString('responsavel_id')
      if (respId) {
        try {
          const u = $app.findRecordById('users', respId)
          representante.nome = u.getString('name')
          representante.telefone = u.getString('phone')
        } catch (_) {}
      }
    }

    // ---------- itens com foto do modelo ----------
    // O item guarda `catalog_item_id` quando veio do catálogo. A foto vem do
    // cadastro, não do orçamento: assim atualizar a foto do modelo atualiza
    // todos os orçamentos futuros.
    // ARMADILHA GRAVE (custou 3 versões): campo `json` no hook do PocketBase
    // NÃO chega como array JS nem como string. Ele chega como os BYTES do
    // texto JSON — um array de números onde 91 é '[' e 123 é '{'.
    //
    // Por isso `Array.isArray(valor)` dava true, `valor.length` dava o tamanho
    // do TEXTO, e iterar gerava "item" por caractere: 214 itens "Item" com
    // valor zero, em vez dos 2 itens reais.
    //
    // REGRA: para campo `json`, sempre `getString()` + `JSON.parse`. Nunca
    // `get()`, nunca `Array.isArray` para decidir.
    let itens = []
    try {
      const texto = prop.getString('itens')
      if (texto) {
        const convertido = JSON.parse(texto)
        if (Array.isArray(convertido)) itens = convertido
      }
    } catch (_) {
      itens = []
    }

    const itensFinais = []
    for (let i = 0; i < itens.length; i++) {
      const it = itens[i] || {}
      let foto = it.foto_url || ''
      let especificacoes = it.especificacoes || ''
      let descricao = it.descricao || ''

      /**
       * ITEM ESCOLHIDO NO CATÁLOGO — tudo vem do cadastro (02/12/2026).
       *
       * ERRO APONTADO PELO DONO: "o orçamento continua escrevendo o modelo na
       * descrição e não adicionando o item". A causa: a tela preenchia o campo
       * editável com `c.name` — só o MODELO ("CP1500") — e mandava essa string
       * como descrição. O cadastro tinha uma descrição comercial completa, mas
       * ninguém a usava. O vendedor podia editar por cima e aí o item deixava
       * de refletir o produto cadastrado.
       *
       * AGORA: quando o item veio do catálogo, descrição, especificações e
       * FOTOS saem do cadastro e a tela não deixa editar. Quem quiser texto
       * diferente cancela o vínculo e escreve à mão — assim fica claro que é
       * texto livre, e não o produto.
       *
       * FOTOS: o dono pediu as TRÊS (as mesmas que estão no cadastro), não só a
       * primeira. Antes este bloco pegava nomes[0] e descartava o resto — o PDF
       * imprimia uma foto enquanto o cadastro tinha três.
       */
      const catId = it.catalog_item_id || ''
      let fotosModelo = []
      /** Modelo do produto no cadastro — é o título do item no documento. */
      let ciModelo = ''
      if (catId) {
        try {
          const ci = $app.findRecordById('catalog_items', catId)
          // `model` é o campo novo (migration 0081). Cadastro antigo sem ele
          // cai no `name`, que também é o modelo ("CP1500").
          ciModelo = ci.getString('model') || ci.getString('name')
          // Campo `file` não sai em getString: precisa de getStringSlice, que
          // devolve a lista de nomes de arquivo.
          let nomes = []
          try {
            const viaSlice = ci.getStringSlice('fotos')
            if (viaSlice && viaSlice.length) nomes = viaSlice
          } catch (_) {}
          if (!nomes.length) {
            const brutoArquivo = ci.getString('fotos')
            if (brutoArquivo) nomes = String(brutoArquivo).split(',')
          }
          for (let n = 0; n < nomes.length; n++) {
            const nomeArq = String(nomes[n]).trim()
            if (!nomeArq) continue
            fotosModelo.push(
              '/api/files/' + ci.collection().id + '/' + ci.id + '/' + encodeURIComponent(nomeArq),
            )
          }
          /**
           * A FOTO ESCOLHIDA NO ITEM VENCE O CADASTRO — corrigido em 02/12/2026.
           *
           * Mesma regra que já valia para `especificacoes`: só cai no cadastro
           * quando o item não traz o seu. Aqui a condição era `!foto`, mas
           * `foto` já vinha preenchida com o primeiro arquivo do catálogo mais
           * abaixo, então a foto do item era descartada em silêncio — o
           * vendedor trocava a imagem e o PDF saía com a antiga.
           */
          if (!foto && fotosModelo.length) foto = fotosModelo[0]
          if (!especificacoes) especificacoes = ci.getString('especificacoes')
          /**
           * DESCRIÇÃO COMERCIAL — sempre do cadastro (02/12/2026).
           *
           * BUG: aqui estava `if (!descricao)`, e `descricao` já vinha
           * preenchida com o texto que o formulário mandou (no caso o modelo,
           * "CP1500"). O teste nunca dava verdadeiro e a descrição do cadastro
           * — o parágrafo inteiro — nunca era lida. O PDF saía com "CP1500" nos
           * dois campos: título e texto de apoio iguais.
           *
           * Item de catálogo usa SEMPRE o texto do cadastro; o que o vendedor
           * digitou só vale para item livre, que não tem cadastro de onde puxar.
           */
          const doCadastro = ci.getString('description')
          if (doCadastro) descricao = doCadastro
        } catch (_) {}
      }

      /**
       * QUAL DESCRIÇÃO MANDA (02/12/2026).
       *
       * Item vindo do catálogo usa a descrição DO CADASTRO, não a que veio no
       * corpo da requisição: era exatamente aqui que o modelo ("CP1500")
       * sobrescrevia a descrição comercial, e o orçamento saía descrevendo o
       * item por um código de modelo.
       *
       * Item livre (sem catálogo) usa o texto digitado — é o caso do serviço
       * avulso, que não tem cadastro para copiar.
       */
      /**
       * TÍTULO DO ITEM = MODELO. DESCRIÇÃO = TEXTO DE APOIO.
       *
       * CORREÇÃO DO DONO (02/12/2026): "o item deve ser apenas o modelo do
       * equipamento, nesse caso CP1500. O restante das informações que devem
       * ser colocadas no campo de descrição do item".
       *
       * Eu havia feito o inverso: enfiei a descrição comercial inteira na
       * coluna DESCRIÇÃO da tabela, e especificação e descrição passaram a
       * repetir os mesmos dados (vazão, medidas, peso apareciam duas vezes no
       * mesmo item). A tabela ficou ilegível.
       *
       * ESTRUTURA CORRETA no documento:
       *   DESCRIÇÃO (coluna)  -> só o modelo: "CP1500"
       *   descrição do item   -> o texto do cadastro (o que o produto é)
       *   especificações      -> a ficha técnica (linha a linha)
       */
      const modeloTitulo = it.modelo || (ciModelo ? ciModelo : '') || it.descricao || 'Item'

      itensFinais.push({
        descricao: modeloTitulo,
        // O texto comercial do cadastro, separado do título.
        descricao_completa: descricao || '',
        quantidade: Number(it.quantidade || 1),
        valor_unitario: Number(it.valor_unitario || it.valor || 0),
        total: Number(it.quantidade || 1) * Number(it.valor_unitario || it.valor || 0),
        foto: foto,
        /**
         * FOTO DO ITEM VENCE A DO CADASTRO — corrigido em 02/12/2026.
         *
         * O PDF monta a galeria a partir de `fotos`, e essa lista vinha SEMPRE
         * do catálogo. Resultado: o vendedor informava a foto daquele
         * orçamento (campo `foto_url` do item), ela aparecia em `foto`, e a
         * galeria imprimia a do cadastro — a troca não tinha efeito nenhum.
         *
         * Agora: se o item trouxe a sua foto, a galeria usa SÓ ela; sem foto no
         * item, continua valendo o catálogo (todas as que houver).
         */
        fotos: it.foto_url ? [it.foto_url] : fotosModelo,
        especificacoes: especificacoes,
        observacao: it.observacao || '',
        catalog_item_id: catId,
      })
    }

    // ---------- anexos do vendedor ----------
    // Campo `file` não sai em getString (volta vazio). A leitura correta é
    // getStringSlice, que devolve a lista de nomes. Custou uma versão: o anexo
    // subia e ficava gravado, mas nunca chegava ao PDF.
    const anexos = []
    let nomesAnexo = []
    try {
      const viaSlice = prop.getStringSlice('anexos')
      if (viaSlice && viaSlice.length) nomesAnexo = viaSlice
    } catch (_) {}
    if (!nomesAnexo.length) {
      // Recurso de compatibilidade: se algum runtime devolver em texto.
      const bruto = prop.getString('anexos')
      if (bruto) nomesAnexo = String(bruto).split(',')
    }
    for (let i = 0; i < nomesAnexo.length; i++) {
      const nome = String(nomesAnexo[i]).trim()
      if (!nome) continue
      anexos.push({
        nome: nome,
        url: '/api/files/' + prop.collection().id + '/' + prop.id + '/' + encodeURIComponent(nome),
      })
    }

    const total = itensFinais.reduce(function (s, it) {
      return s + it.total
    }, 0)

    /**
     * EMITENTE — o elo que faltava (02/12/2026).
     *
     * O gerador de PDF já sabia desenhar a linha da emitente (CNPJ, endereço,
     * telefone), mas esta rota NUNCA mandava o dado: `gerarHtmlOrcamento` só
     * imprime o bloco quando recebe `emitente`, e ninguém preenchia. Resultado:
     * a coleção `empresa` ficou populada e o PDF continuou saindo sem CNPJ —
     * um recurso que existe e não funciona, que é pior do que não existir,
     * porque todo mundo acha que está resolvido.
     *
     * Achado pela Tina em 02/12/2026 conferindo o bundle do preview.
     *
     * POR QUE AQUI E NÃO NO SERVIÇO: a rota `/dados` já é a fonte única do que
     * o PDF precisa (proposta, cliente, revendedor, representante, itens). Se o
     * front tivesse de buscar `empresa` numa segunda chamada, a tela e o PDF
     * poderiam divergir — e um sairia com emitente e o outro sem.
     *
     * REGISTRO ÚNICO: pega o primeiro. Se um dia houver filial emitindo, será
     * uma decisão com data e motivo, não um `findFirst` silencioso.
     */
    let emitente = null
    try {
      /**
       * EMPRESA DA NEGOCIAÇÃO, NÃO “A PRIMEIRA DA LISTA” (dono, 17/12/2026).
       *
       * DEFEITO RELATADO: “todo orçamento está saindo com as informações da GF
       * ao invés da perferro mesmo selecionando a perferro”.
       *
       * CAUSA MEDIDA: esta linha buscava `Sort: 'id'` e usava `listaEmp[0]`.
       * Os ids do PocketBase são gerados aleatoriamente, então “o primeiro por
       * id” não é a Perferro nem a GF — é o que o sorteio puser na frente. Na
       * prática o orçamento saía com o cabeçalho da GF Matriz
       * (48.059.076/0001-19), como o dono viu no PDF.
       *
       * A REGRA CERTA: o documento sai pelo CNPJ de quem VENDEU. A negociação
       * tem `empresa_id` (migration 0121), e é ele que manda. Só quando a
       * negociação antiga não tem empresa é que cai na Perferro, que é a
       * operação principal e o padrão de backfill definido pelo dono.
       */
      let emp = null
      const empresaNeg = neg.getString('empresa_id')
      if (empresaNeg) {
        try {
          emp = $app.findRecordById('empresa', empresaNeg)
        } catch (_) {
          emp = null
        }
      }
      if (!emp) {
        // Negociação sem empresa (anteriores à 0121): a Perferro é a dona da
        // operação. Busco por CNPJ, e não por id, porque id aleatório não
        // garante ordem nenhuma.
        try {
          emp = $app.findFirstRecordByFilter('empresa', 'cnpj = {:c}', { c: '22.159.872/0001-30' })
        } catch (_) {
          emp = null
        }
      }
      if (!emp) {
        // Último recurso: a de menor `ordem` (Perferro é ordem 1). Ordenar por
        // `ordem` é determinístico; por `id` não era.
        try {
          const porOrdem = $app.findRecordsByFilter('empresa', 'id != ""', 'ordem', 1, 0)
          if (porOrdem && porOrdem.length) emp = porOrdem[0]
        } catch (_) {}
      }
      if (emp) {
        emitente = {
          razao_social: emp.getString('razao_social'),
          nome_fantasia: emp.getString('nome_fantasia'),
          cnpj: emp.getString('cnpj'),
          inscricao_estadual: emp.getString('inscricao_estadual'),
          endereco: emp.getString('endereco'),
          numero: emp.getString('numero'),
          complemento: emp.getString('complemento'),
          bairro: emp.getString('bairro'),
          cidade: emp.getString('cidade'),
          uf: emp.getString('uf'),
          cep: emp.getString('cep'),
          telefone: emp.getString('telefone'),
          whatsapp: emp.getString('whatsapp'),
          email: emp.getString('email'),
          site: emp.getString('site'),
          logo: emp.getString('logo'),
          rodape_orcamento: emp.getString('rodape_orcamento'),
        }
      }
    } catch (_) {
      // Sem a coleção o PDF sai como antes (só logo). Não derruba o orçamento
      // por causa do cabeçalho.
    }

    return e.json(200, {
      proposta: {
        id: prop.id,
        numero: prop.getString('numero'),
        validade: prop.getString('validade'),
        status: prop.getString('status'),
        condicoes: prop.getString('condicoes'),
        observacoes: prop.getString('observacoes'),
        // 'revendedor' ou 'interno': é a tela que decide qual cabeçalho montar.
        modo: revendedor ? 'revendedor' : 'interno',
        total: total,
      },
      cliente: cliente,
      /**
       * CONTATO DA PESSOA NESTE ORÇAMENTO (dono, 15/12/2026).
       *
       * Vai para o PDF só quando preenchido. Vazio = o documento sai como
       * sempre saiu, sem bloco de contato nenhum.
       */
      contato: {
        nome: prop.getString('contato_nome'),
        telefone: prop.getString('contato_telefone'),
      },
      revendedor: revendedor,
      representante: representante,
      // Dados da Perferro para o cabeçalho do PDF (coleção `empresa`).
      emitente: emitente,
      negociacao: {
        id: neg.id,
        titulo: neg.getString('titulo'),
        tipo_servico: neg.getString('tipo_servico'),
      },
      itens: itensFinais,
      anexos: anexos,
    })
  },
  $apis.requireAuth(),
)

routerAdd(
  'GET',
  '/backend/v1/crm/revendedores',
  (e) => {
    const userId = e.auth?.id
    if (!userId) return e.unauthorizedError('auth required')

    const role = e.auth.getString('role')
    const pode =
      role === 'admin' || role === 'sales' || e.auth.getBool('permissions', 'crm', 'view') === true
    if (!pode) return e.forbiddenError('Sem acesso aos revendedores.')

    let regs = []
    try {
      regs = $app.findRecordsByFilter('crm_revendedores', 'ativo = true', 'nome', 100, 0)
    } catch (_) {
      regs = []
    }

    const lista = []
    for (let i = 0; i < regs.length; i++) {
      const r = regs[i]
      const logo = r.getString('logo')
      lista.push({
        id: r.id,
        nome: r.getString('nome'),
        razao_social: r.getString('razao_social'),
        cnpj: r.getString('cnpj'),
        telefone: r.getString('telefone'),
        email: r.getString('email'),
        cidade: r.getString('cidade'),
        representante: r.getString('representante'),
        representante_telefone: r.getString('representante_telefone'),
        representante_email: r.getString('representante_email'),
        logo: logo
          ? '/api/files/' + r.collection().id + '/' + r.id + '/' + encodeURIComponent(logo)
          : '',
        ativo: r.getBool('ativo'),
      })
    }
    return e.json(200, { revendedores: lista })
  },
  $apis.requireAuth(),
)

/**
 * LISTA OS ORÇAMENTOS DE UMA NEGOCIAÇÃO — o histórico pedido pelo dono.
 *
 * GET /backend/v1/crm/negociacoes/{id}/propostas
 *
 * Devolve cada versão com número, data de criação, quem criou, valor, status e
 * a quantidade de itens. A tela usa isso para "reenviar o orçamento de antes"
 * — abre a versão e regenera o PDF, sem redigitar os itens.
 *
 * Ordenação: `versao` decrescente seria ideal, mas o JSVM não aceita DESC no
 * filtro de forma confiável; ordeno em memória, como já se faz no histórico.
 */
routerAdd(
  'GET',
  '/backend/v1/crm/negociacoes/{id}/propostas',
  (e) => {
    const userId = e.auth?.id
    if (!userId) return e.unauthorizedError('auth required')

    const negociacaoId = e.request.pathValue('id')
    let neg = null
    try {
      neg = $app.findRecordById('crm_negociacoes', negociacaoId)
    } catch (_) {
      return e.json(404, { error: 'Negociação não encontrada.' })
    }

    // Mesma regra do dossiê: quem acompanha a negociação vê os orçamentos.
    const role = e.auth.getString('role')
    const verTudo = role === 'admin' || e.auth.getBool('permissions', 'crm', 'view') === true
    const dono = neg.getString('responsavel_id') === userId
    if (!verTudo && !dono) {
      return e.forbiddenError('Você só vê os orçamentos que pode acompanhar.')
    }

    const lista = []
    try {
      const regs = $app.findRecordsByFilter(
        'crm_propostas',
        'negociacao_id = {:n}',
        'versao',
        200,
        0,
        { n: negociacaoId },
      )
      for (let i = 0; i < regs.length; i++) {
        const r = regs[i]
        let itens = []
        // `json` NUNCA sai com get(): vem em bytes e iterar gera 1 item por
        // caractere. Sempre getString + JSON.parse.
        try {
          const bruto = r.getString('itens')
          if (bruto) {
            const conv = JSON.parse(bruto)
            itens = Array.isArray(conv) ? conv : []
          }
        } catch (_) {}

        lista.push({
          id: r.id,
          numero: r.getString('numero'),
          versao: Number(r.get('versao') || 1),
          criado_em: r.getString('criado_em'),
          status: r.getString('status') || 'rascunho',
          valor_total: r.get('valor_total') || 0,
          qtd_itens: itens.length,
          representante: r.getString('representante_nome'),
          revendedor_id: r.getString('revendedor_id'),
          validade: r.getString('validade'),
          // A tela mostra "enviado em" quando existir; hoje o status é manual.
          enviada_em: r.getString('enviada_em'),
        })
      }
    } catch (err) {
      return e.json(200, {
        propostas: [],
        aviso: 'Não foi possível listar os orçamentos: ' + String(err),
      })
    }

    // Mais recente primeiro.
    lista.sort(function (a, b) {
      return b.versao - a.versao
    })

    return e.json(200, { propostas: lista, total: lista.length })
  },
  $apis.requireAuth(),
)

routerAdd(
  'POST',
  '/backend/v1/crm/propostas',
  (e) => {
    const userId = e.auth?.id
    if (!userId) return e.unauthorizedError('auth required')

    const role = e.auth.getString('role')
    const pode =
      role === 'admin' ||
      role === 'sales' ||
      e.auth.getBool('permissions', 'crm', 'create') === true
    if (!pode) return e.forbiddenError('Seu perfil não cria orçamento.')

    const body = e.requestInfo().body || {}
    const negociacaoId = String(body.negociacao_id || '')
    if (!negociacaoId) return e.json(400, { error: 'Informe a negociação.' })

    let neg = null
    try {
      neg = $app.findRecordById('crm_negociacoes', negociacaoId)
    } catch (_) {
      return e.json(400, { error: 'Negociação não encontrada.' })
    }

    // O corpo pode chegar com `itens` como array (o normal) ou como string
    // JSON, dependendo de como a tela envia. Os dois casos valem.
    let itens = []
    if (Array.isArray(body.itens)) {
      itens = body.itens
    } else if (typeof body.itens === 'string' && body.itens) {
      try {
        const convertido = JSON.parse(body.itens)
        itens = Array.isArray(convertido) ? convertido : []
      } catch (_) {
        itens = []
      }
    }
    if (!itens.length) return e.json(400, { error: 'O orçamento precisa de pelo menos um item.' })

    // ---------- valores impossíveis ----------
    //
    // ACHADO PELO TESTE ADVERSÁRIO (19/11/2026): quantidade -3 com valor -100
    // gerava total POSITIVO de R$ 300 (menos com menos dá mais), e o orçamento
    // era salvo. Um erro de digitação virava documento com valor inventado.
    //
    // Aqui a conta é feita com o que o usuário DE FATO digitou, e o servidor
    // recusa o impossível em vez de tentar consertar sozinho: preço negativo
    // não é decisão do sistema, é erro de quem digitou.
    for (let i = 0; i < itens.length; i++) {
      const it = itens[i] || {}
      const qtd = Number(it.quantidade)
      const unit = Number(it.valor_unitario)
      const linha = 'Item ' + (i + 1) + ' ("' + String(it.descricao || '').slice(0, 30) + '"): '
      if (isNaN(qtd) || qtd <= 0) {
        return e.json(400, {
          error: linha + 'a quantidade precisa ser maior que zero. Recebi: ' + it.quantidade,
        })
      }
      if (isNaN(unit) || unit < 0) {
        return e.json(400, {
          error: linha + 'o valor unitário não pode ser negativo. Recebi: ' + it.valor_unitario,
        })
      }
      // Descrição vazia vira "Item" no documento final — o cliente recebe um
      // orçamento com "Item 1, Item 2" e não sabe o que está comprando.
      if (!String(it.descricao || '').trim()) {
        return e.json(400, {
          error: linha + 'escreva a descrição do que está sendo vendido.',
        })
      }
      // Trava de sanidade: 1 milhão por item é muito acima de qualquer
      // climatizador; acima disso é dedo escorregado no teclado.
      if (unit > 1000000) {
        return e.json(400, {
          error: linha + 'o valor unitário passou de R$ 1.000.000,00. Confira o valor digitado.',
        })
      }
    }

    const col = $app.findCollectionByNameOrId('crm_propostas')

    /*
     * UM ORÇAMENTO POR NEGOCIAÇÃO — SEM HISTÓRICO (07/12/2026).
     *
     * PEDIDO DO DONO: "retire o histórico de orçamentos, agora ao criar um
     * orçamento ele é único, e ao abrir orçamentos novamente, ele já abre
     * preenchido com as alterações do orçamento criado".
     *
     * O QUE EXISTIA (27/11/2026 → 07/12/2026): cada salvamento criava um
     * registro novo com `versao` crescente, e a tela listava todos. O dono
     * mudou de ideia depois de usar: o vendedor ajusta o mesmo orçamento várias
     * vezes e a lista de versões virava ruído — para saber o valor final era
     * preciso abrir a última.
     *
     * AGORA: existe UM registro por negociação. Salvar de novo ATUALIZA o
     * mesmo registro. Reabrir traz o que foi salvo da última vez, porque é o
     * único que existe.
     *
     * O QUE ACONTECE COM O HISTÓRICO ANTIGO: as versões já gravadas continuam
     * no banco (nada é apagado — o que o cliente recebeu é registro). A tela
     * deixa de listar; ao abrir, carrega a MAIOR versão existente.
     *
     * `versao` CONTINUA SENDO ESCRITO, sempre 1: o campo existe na coleção e o
     * índice único é (numero, versao). Gravar 1 mantém a integridade sem
     * precisar de migration.
     */
    const revendedorPedido = String(body.revendedor_id || '')

    // Orçamento único: procura o registro da negociação, do mais recente para
    // o mais antigo. Se existir, ATUALIZA. Se não, cria o primeiro.
    let prop = null
    try {
      const anteriores = $app.findRecordsByFilter(
        'crm_propostas',
        'negociacao_id = {:n}',
        'versao',
        200,
        0,
        { n: negociacaoId },
      )
      for (let i = 0; i < anteriores.length; i++) {
        const v = Number(anteriores[i].get('versao') || 0)
        if (!prop || v > Number(prop.get('versao') || 0)) {
          prop = anteriores[i]
        }
      }
    } catch (_) {}
    const editando = !!prop
    if (!prop) prop = new Record(col)

    // Versão fica sempre 1: um orçamento, um registro.
    if (prop.getString('numero') === '' || !prop.getString('numero')) {
      prop.set('versao', 1)
    } else {
      prop.set('versao', Number(prop.get('versao') || 1))
    }
    // `created` é autodate e não sai legível no hook: data própria em texto.
    prop.set('criado_em', new Date().toISOString())

    // ---------- número do orçamento ----------
    //
    // PEDIDO DO DONO (19/11/2026): "o código do orçamento também está sendo
    // criado de forma aleatória como as OS anteriormente. Assim como a OS,
    // precisa ter um campo colocar o código da forma como estamos acostumados
    // a padronizar."
    //
    // Então o código é DIGITADO. A geração automática só entra quando o campo
    // vem vazio — mesmo comportamento do número da OS. E a unicidade é
    // verificada no SERVIDOR: código repetido faz dois orçamentos parecerem o
    // mesmo documento, e a tela não é lugar de garantir isso.
    const numeroPedido = String(body.numero || '').trim()
    const numeroAtual = prop.getString('numero')

    if (numeroPedido) {
      /**
       * UNICIDADE: o código não pode estar em uso por OUTRO orçamento.
       *
       * Antes a checagem era por (numero, versao), porque existiam versões do
       * mesmo documento. Sem histórico, o código é único no sistema inteiro —
       * e o próprio registro que está sendo editado não conta (senão salvar
       * duas vezes o mesmo orçamento daria "código já em uso").
       */
      /**
       * O CÓDIGO PERTENCE AO ORÇAMENTO, NÃO À VERSÃO.
       *
       * Antes de 07/12/2026 a mesma negociação podia ter várias versões, todas
       * com o MESMO número (o código do documento não muda entre versões).
       * Sem histórico esses registros continuam no banco, mas invisíveis — e
       * uma checagem ingênua ("o número existe em outro registro?") recusaria
       * salvar o próprio orçamento do cliente com "código já em uso", culpa de
       * um resquício que ninguém vê na tela.
       *
       * REGRA: só bloqueia se o número estiver em OUTRA NEGOCIAÇÃO. Registros
       * da mesma negociação são o mesmo orçamento ao longo do tempo.
       */
      let ocupado = false
      try {
        const achados = $app.findRecordsByFilter('crm_propostas', 'numero = {:n}', '', 50, 0, {
          n: numeroPedido,
        })
        for (let i = 0; i < achados.length; i++) {
          const outraNeg = achados[i].getString('negociacao_id')
          if (outraNeg && outraNeg !== negociacaoId) ocupado = true
        }
      } catch (_) {}
      if (ocupado) {
        return e.json(409, {
          error: 'O código "' + numeroPedido + '" já está em uso por outro orçamento.',
          codigo_duplicado: true,
        })
      }
      prop.set('numero', numeroPedido)
    } else if (!numeroAtual) {
      const ano = new Date().getFullYear()
      let numero = ''
      for (let t = 0; t < 12; t++) {
        const cand = 'ORC-' + ano + '-' + Math.floor(1000 + Math.random() * 9000)
        let existe = false
        try {
          const achados = $app.findRecordsByFilter('crm_propostas', 'numero = {:n}', '', 1, 0, {
            n: cand,
          })
          if (achados.length) existe = true
        } catch (_) {}
        if (!existe) {
          numero = cand
          break
        }
      }
      prop.set('numero', numero || 'ORC-' + ano + '-' + String(Date.now()).slice(-4))
    }

    const total = itens.reduce(function (s, it) {
      return s + Number(it.quantidade || 1) * Number(it.valor_unitario || 0)
    }, 0)

    prop.set('negociacao_id', negociacaoId)
    prop.set('itens', itens)
    prop.set('valor_total', total)
    prop.set('status', 'rascunho')
    if (body.validade) prop.set('validade', String(body.validade))
    if (body.condicoes) prop.set('condicoes', String(body.condicoes))
    if (body.observacoes) prop.set('observacoes', String(body.observacoes))
    if (body.representante_nome) prop.set('representante_nome', String(body.representante_nome))
    if (body.representante_telefone) {
      prop.set('representante_telefone', String(body.representante_telefone))
    }
    if (body.representante_email) prop.set('representante_email', String(body.representante_email))
    // CONTATO DA PESSOA NESTE ORÇAMENTO (dono, 15/12/2026).
    //
    // Opcional e independente do contato da negociação: é quem atende do lado
    // do cliente PARA ESTE documento. Vazio limpa o campo, porque o vendedor
    // pode ter apagado ao reabrir — e orçamento sem contato não mostra bloco
    // nenhum no PDF, que é a regra pedida.
    prop.set(
      'contato_nome',
      String(body.contato_nome || '')
        .trim()
        .slice(0, 120),
    )
    prop.set(
      'contato_telefone',
      String(body.contato_telefone || '')
        .trim()
        .slice(0, 40),
    )
    // Revendedor é OPCIONAL: vazio significa orçamento interno, e nesse caso o
    // campo é LIMPO (não herda o do rascunho anterior).
    prop.set('revendedor_id', revendedorPedido)
    if (!revendedorPedido) {
      // Sem revendedor, o representante é quem vendeu pela Perferro.
      const respId = neg.getString('responsavel_id')
      if (respId && !body.representante_nome) {
        try {
          const u = $app.findRecordById('users', respId)
          prop.set('representante_nome', u.getString('name'))
          prop.set('representante_telefone', u.getString('phone'))
        } catch (_) {}
      }
    }

    try {
      $app.save(prop)
    } catch (err) {
      return e.json(400, { error: 'Não foi possível salvar o orçamento: ' + String(err) })
    }

    return e.json(200, {
      ok: true,
      /** `atualizado` diz à tela se foi criação ou edição — a mensagem muda. */
      atualizado: editando,
      proposta: {
        id: prop.id,
        numero: prop.getString('numero'),
        total: total,
        versao: Number(prop.get('versao') || 1),
      },
    })
  },
  $apis.requireAuth(),
)

/**
 * APAGAR UMA VERSÃO DO HISTÓRICO — pedido do dono (02/12/2026).
 *
 * "Colocar a opção de apagar do histórico os PDFs de orçamentos criados nas
 * negociações." O "PDF" aqui é a VERSÃO: o documento é gerado na hora a partir
 * do registro, então apagar a versão é o que apaga o PDF de fato (e o número
 * dela pode ser reaproveitado, porque histórico apagado não deve ocupar código).
 *
 * QUEM PODE APAGAR: admin, ou quem criou aquele orçamento. Vendedor não apaga
 * orçamento alheio — é o registro do que foi oferecido ao cliente.
 *
 * O QUE NÃO FAZ: não apaga a negociação nem as outras versões. Cada linha do
 * histórico é independente, e a versão que o cliente recebeu pode ser justamente
 * a que fica.
 *
 * SEM `$apis.requireAuth()` A ROTA RESPONDE 404, não erro de build — armadilha
 * já registrada no runbook. Por isso o terceiro parâmetro.
 */
routerAdd(
  'DELETE',
  '/backend/v1/crm/propostas/{id}',
  (e) => {
    const userId = e.auth?.id
    if (!userId) return e.unauthorizedError('auth required')

    const id = e.request.pathValue('id')
    let prop = null
    try {
      prop = $app.findRecordById('crm_propostas', id)
    } catch (_) {
      return e.json(404, { error: 'Orçamento não encontrado.' })
    }

    let ehAdmin = false
    try {
      ehAdmin = e.auth.getString('role') === 'admin'
    } catch (_) {
      ehAdmin = false
    }
    let criadoPor = ''
    try {
      criadoPor = prop.getString('criado_por')
    } catch (_) {
      criadoPor = ''
    }
    // Registro antigo, de antes do campo `criado_por`, fica só para admin:
    // sem autor conhecido, não se atribui a permissão a ninguém.
    if (!ehAdmin && criadoPor !== userId) {
      return e.json(403, {
        error: 'Só o administrador ou quem criou este orçamento pode apagá-lo.',
      })
    }

    const numero = prop.getString('numero')
    const versao = prop.get('versao')

    try {
      $app.delete(prop)
    } catch (erro) {
      return e.json(500, { error: 'Não foi possível apagar: ' + String(erro) })
    }

    // Log: exclusão de documento comercial precisa deixar rastro de quem fez.
    try {
      $app
        .logger()
        .info(
          'Versao de orcamento apagada',
          'crm_propostas',
          String(numero) + ' v' + String(versao) + ' por ' + String(userId),
        )
    } catch (_) {}

    return e.json(200, { ok: true, numero: numero, versao: versao })
  },
  $apis.requireAuth(),
)
