/// <reference path="../pb_data/types.d.ts" />

/**
 * PRODUTOS DO BLING — sincronização e conciliação com o catálogo do Rota.
 *
 * PEDIDO DO DONO (27/11/2026): criar pedido de venda no Bling pelo assistente.
 *
 * POR QUE ESTA ROTA É O PASSO QUE DESTRAVA TUDO: item de pedido no Bling exige
 * `id` do PRODUTO do Bling. O catálogo do Rota tem nome e código do fornecedor,
 * mas não o id. Sem conciliar, criar pedido é impossível (ou sai sem item).
 *
 * O QUE ELA FAZ:
 *   POST /backend/v1/bling/produtos/sincronizar
 *     1) baixa os produtos do Bling (paginado, respeitando 3 req/s);
 *     2) grava/atualiza em `bling_produtos`;
 *     3) tenta conciliar cada produto com um item de `catalog_items`:
 *        - primeiro por CÓDIGO exato (é o vínculo mais confiável);
 *        - depois por NOME normalizado (sem acento, sem caixa);
 *     4) devolve o resumo: quantos casaram por código, quantos por nome,
 *        quantos ficaram sem par — para o dono decidir o resto.
 *
 * NÃO ESCREVE NADA NO BLING. É leitura pura: nenhum risco de dado errado.
 *
 * CONCILIAÇÃO NÃO ADIVINHA: só grava o vínculo quando tem certeza (código
 * exato ou nome idêntico normalizado). Nome parecido fica de fora e entra na
 * lista de "não conciliados" — melhor o dono decidir do que eu casar Correia A57
 * com Correia A58.
 */
routerAdd(
  'POST',
  '/backend/v1/bling/produtos/sincronizar',
  (e) => {
    const userId = e.auth?.id
    if (!userId) return e.unauthorizedError('auth required')
    if (e.auth.getString('role') !== 'admin') {
      return e.forbiddenError('Apenas administrador sincroniza o catálogo do Bling.')
    }

    const BASE = 'https://api.bling.com.br/Api/v3'
    const chaveCripto = $security.sha256($secrets.get('BLING_CLIENT_SECRET') || '').slice(0, 32)
    const segredoToken = $secrets.get('BLING_CLIENT_SECRET') || ''

    let accessToken = ''
    try {
      const cfg = $app.findFirstRecordByFilter('bling_config', 'chave = {:c}', { c: 'bling' })
      const bruto = cfg.getString('access_token_cifrado') || ''
      if (bruto) accessToken = $security.decrypt(bruto, chaveCripto)
    } catch (_) {}
    if (!accessToken) accessToken = $secrets.get('BLING_ACCESS_TOKEN') || ''
    if (!accessToken) return e.json(400, { error: 'Bling não autorizado. Reconecte.' })

    const q = e.request.url.query()
    const limitePaginas = Math.min(Number(q.get('paginas') || 20), 50)

    const baixados = []
    let erroApi = ''
    let paginasLidas = 0

    for (let pagina = 1; pagina <= limitePaginas; pagina++) {
      let r = null
      try {
        r = $http.send({
          url: BASE + '/produtos?pagina=' + pagina + '&limite=100',
          method: 'GET',
          headers: { Authorization: 'Bearer ' + accessToken, Accept: 'application/json' },
          timeout: 30,
        })
      } catch (err) {
        erroApi = 'falha de rede na pagina ' + pagina + ': ' + String(err)
        break
      }

      if (r.statusCode === 429) {
        /**
         * Limite do Bling: 3 req/s por conta. Espera e repete a página.
         *
         * `$sleep` NÃO EXISTE neste JSVM — foi o erro que derrubou a primeira
         * execução desta rota ("ReferenceError: $sleep is not defined"). A
         * espera é por laço de relógio, que é o padrão que funciona aqui.
         */
        const inicio = Date.now()
        while (Date.now() - inicio < 1500) {
          /* espera ativa: 1,5 s para o limite de 3 req/s do Bling */
        }
        pagina--
        continue
      }
      if (r.statusCode < 200 || r.statusCode >= 300) {
        erroApi = 'Bling respondeu ' + r.statusCode + ' na pagina ' + pagina
        break
      }

      let dados = []
      try {
        dados = (r.json && r.json.data) || []
      } catch (_) {
        dados = []
      }
      paginasLidas++
      if (!dados.length) break

      for (let i = 0; i < dados.length; i++) baixados.push(dados[i])
      if (dados.length < 100) break
    }

    // ---- grava/atualiza o espelho
    let gravados = 0
    for (let i = 0; i < baixados.length; i++) {
      const p = baixados[i] || {}
      const idBling = String(p.id || '')
      if (!idBling) continue

      let rec = null
      try {
        rec = $app.findFirstRecordByFilter('bling_produtos', 'bling_id = {:i}', { i: idBling })
      } catch (_) {
        rec = null
      }
      if (!rec) {
        try {
          rec = new Record($app.findCollectionByNameOrId('bling_produtos'))
        } catch (_) {
          continue
        }
      }
      try {
        rec.set('bling_id', idBling)
        rec.set('nome', String(p.nome || ''))
        rec.set('codigo', String(p.codigo || ''))
        rec.set('unidade', String(p.unidade || ''))
        rec.set('descricao_curta', String(p.descricaoCurta || ''))
        rec.set('situacao', String(p.situacao || ''))
        rec.set('tipo', String(p.tipo || ''))
        rec.set('preco', Number(p.preco || 0))
        rec.set('sincronizado_em', new Date().toISOString())
        $app.save(rec)
        gravados++
      } catch (err) {
        // Guarda o primeiro erro para devolver ao dono, em vez de falhar calado.
        if (!erroApi) erroApi = 'falha ao gravar produto ' + idBling + ': ' + String(err)
      }
    }

    // ---- conciliação com o catálogo do Rota
    const normalizar = function (txt) {
      let s = String(txt || '').toUpperCase()
      s = s
        .replace(/[ÁÀÂÃÄ]/g, 'A')
        .replace(/[ÉÈÊË]/g, 'E')
        .replace(/[ÍÌÎÏ]/g, 'I')
        .replace(/[ÓÒÔÕÖ]/g, 'O')
        .replace(/[ÚÙÛÜ]/g, 'U')
        .replace(/Ç/g, 'C')
        .replace(/[^A-Z0-9 ]/g, ' ')
      return s.replace(/\s+/g, ' ').trim()
    }

    let catalogo = []
    try {
      catalogo = $app.findRecordsByFilter('catalog_items', 'id != ""', 'name', 500, 0)
    } catch (_) {
      catalogo = []
    }
    /**
     * COMPARAÇÃO EM TRÊS NÍVEIS — o segundo nível é o que recupera as correias.
     *
     * O dono explicou em 27/11/2026: "os produtos do tipo CORREIA não têm espaço
     * no modelo, o correto é CORREIA A57 com a letra e o número junto". O Rota
     * guarda "CORREIA A 57" e o Bling guarda "CORREIA A57" — mesmo produto,
     * mesmo código no Bling (1106), e a comparação de nome falhava por um
     * espaço. Eram 19 itens sem par por causa disso e de casos parecidos.
     *
     * Níveis, do mais confiável ao menos:
     *   1) CÓDIGO exato — não tem erro possível;
     *   2) NOME COMPACTO (sem espaço nem pontuação) — "CORREIAA57" nos dois
     *      lados. Recupera correia, hélice e grade escritos com espaço diferente;
     *   3) NOME normalizado idêntico.
     *
     * Continua SEM casar por semelhança parcial: "GRADE DIFUSORA (TETO)" não
     * pode virar "GRADE DIFUSORA CP800". Produto errado no pedido é pior que
     * item sem par.
     */
    const compactar = function (txt) {
      return normalizar(txt).replace(/[^A-Z0-9]/g, '')
    }

    const porCodigo = {}
    const porNome = {}
    const porCompacto = {}
    for (let i = 0; i < catalogo.length; i++) {
      const c = catalogo[i]
      const cod = String(c.getString('code') || '').trim()
      if (cod) porCodigo[cod] = c
      const nome = normalizar(c.getString('name'))
      if (nome) porNome[nome] = c
      const comp = compactar(c.getString('name'))
      if (comp) porCompacto[comp] = c
    }

    let porCodigoQtd = 0
    let porNomeQtd = 0
    let porCompactoQtd = 0
    let semPar = 0

    let produtos = []
    try {
      produtos = $app.findRecordsByFilter('bling_produtos', 'id != ""', '', 2000, 0)
    } catch (_) {
      produtos = []
    }

    for (let i = 0; i < produtos.length; i++) {
      const prod = produtos[i]
      const cod = String(prod.getString('codigo') || '').trim()
      const nome = normalizar(prod.getString('nome'))
      const comp = compactar(prod.getString('nome'))
      let par = null
      let como = ''
      if (cod && porCodigo[cod]) {
        par = porCodigo[cod]
        como = 'codigo'
      } else if (nome && porNome[nome]) {
        par = porNome[nome]
        como = 'nome'
      } else if (comp && porCompacto[comp]) {
        par = porCompacto[comp]
        como = 'compacto'
      }
      if (par) {
        if (como === 'codigo') porCodigoQtd++
        else if (como === 'nome') porNomeQtd++
        else porCompactoQtd++
        try {
          const jaVinculado = prod.getString('catalog_item_id')
          if (jaVinculado !== par.id) {
            prod.set('catalog_item_id', par.id)
            $app.save(prod)
          }
          // Espelha o id do Bling no item do catálogo: é o que o pedido usa.
          const c = $app.findRecordById('catalog_items', par.id)
          if (
            String(c.getString('bling_produto_id') || '') !== String(prod.getString('bling_id'))
          ) {
            c.set('bling_produto_id', prod.getString('bling_id'))
            $app.save(c)
          }
        } catch (_) {}
      } else {
        semPar++
      }
    }

    // Produtos do Rota que NÃO existem no Bling: lista para o dono decidir.
    const idsVinculados = {}
    for (let i = 0; i < produtos.length; i++) {
      const v = produtos[i].getString('catalog_item_id')
      if (v) idsVinculados[v] = true
    }
    /**
     * LISTA ACIONÁVEL dos itens do Rota sem par.
     *
     * Para cada um, procuro candidatos no Bling pela PRIMEIRA palavra
     * significativa do nome (CORREIA, HELICE, GRADE...) e devolvo até 5 nomes.
     * Assim o dono decide "esse é esse" em vez de eu adivinhar. Sem candidato
     * quer dizer que o produto provavelmente não existe no Bling.
     */
    const semBling = []
    for (let i = 0; i < catalogo.length; i++) {
      if (idsVinculados[catalogo[i].id]) continue
      const nomeCat = catalogo[i].getString('name')

      /**
       * CANDIDATOS — busca que NÃO seja só a primeira palavra.
       *
       * A primeira versão usava só "GRADE" e devolvia GRADE DUPLA, GRADE
       * EXAUSTOR, GRADE EXTERNA — inútil para decidir. Agora uso as DUAS
       * primeiras palavras significativas e as medidas: "GRADE DIFUSORA" acha
       * GRADE DIFUSORA CP800 / CP900, e "GRADE DUPLA 0,86" filtra por 0,86.
       */
      const uteis = []
      const partes = normalizar(nomeCat).split(' ')
      for (let p = 0; p < partes.length && uteis.length < 2; p++) {
        const w = partes[p]
        // descarta preposições e palavras de uma letra
        if (w.length < 3 || w === 'COM' || w === 'PARA' || w === 'DOS' || w === 'DAS') continue
        uteis.push(w)
      }
      // medidas tipo 0,86 / 1,05 para refinar
      const medidas = normalizar(nomeCat).match(/[0-9]+[,.][0-9]+/g) || []

      const candidatos = []
      if (uteis.length) {
        const pontuados = []
        for (let k = 0; k < produtos.length; k++) {
          const nb = normalizar(produtos[k].getString('nome'))
          let bate = 0
          for (let u = 0; u < uteis.length; u++) {
            if (nb.indexOf(uteis[u]) >= 0) bate++
          }
          if (bate < uteis.length) continue // exige TODAS as palavras úteis
          let pontoMedida = 0
          for (let m = 0; m < medidas.length; m++) {
            if (nb.indexOf(medidas[m]) >= 0) pontoMedida++
          }
          pontuados.push({ p: pontoMedida, rec: produtos[k] })
        }
        // ordena: quem tem a medida primeiro
        pontuados.sort(function (a, b) {
          return b.p - a.p
        })
        for (let k = 0; k < pontuados.length && candidatos.length < 5; k++) {
          candidatos.push({
            bling_id: pontuados[k].rec.getString('bling_id'),
            nome: pontuados[k].rec.getString('nome'),
            codigo: pontuados[k].rec.getString('codigo'),
            tem_medida: pontuados[k].p > 0,
          })
        }
      }

      semBling.push({
        id: catalogo[i].id,
        nome: nomeCat,
        codigo: catalogo[i].getString('code'),
        candidatos_no_bling: candidatos,
        observacao:
          candidatos.length === 0
            ? 'Nenhum produto com essa palavra no Bling — provavelmente não existe lá.'
            : 'Confira qual é o mesmo produto, se houver.',
      })
    }

    return e.json(200, {
      ok: erroApi === '',
      paginas_lidas: paginasLidas,
      produtos_do_bling: baixados.length,
      gravados: gravados,
      conciliados_por_codigo: porCodigoQtd,
      conciliados_por_nome: porNomeQtd,
      conciliados_por_nome_compacto: porCompactoQtd,
      produtos_bling_sem_par: semPar,
      itens_do_rota_sem_bling: semBling.length,
      itens_do_rota_sem_bling_lista: semBling.slice(0, 200),
      erro: erroApi,
    })
  },
  $apis.requireAuth(),
)
