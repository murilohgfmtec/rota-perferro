/// <reference path="../pb_data/types.d.ts" />

/**
 * Chat do Assistente Rota dentro do sistema.
 *
 * O agente roda como o usuário logado (actAs: 'user'), então cada ferramenta
 * obedece as regras de coleção do PocketBase. Este hook existe por UMA razão:
 * a sincronização sob demanda do Bling.
 *
 * O PROBLEMA QUE ELE RESOLVE, nas palavras do dono (19/11/2026): "o assistente
 * não atualizava os dados dos pedidos". O agente só enxerga o que está na
 * coleção `bling_pedidos` — e o cache tinha 10 dias. Ele não tem botão. Quando
 * a mensagem do usuário cita um pedido de venda, este hook busca aquele pedido
 * no Bling ANTES de chamar o agente, e grava no cache `bling_pedidos`. Assim o
 * assistente sempre enxerga o pedido que a pessoa acabou de citar, sem
 * depender de sincronização manual.
 *
 * Custo controlado, porque o Bling limita 3 req/s e 120 mil/dia POR CONTA:
 *  - número citado  → no máximo 2 chamadas (lista por número + detalhe);
 *  - pedido já completo no cache → 0 chamadas;
 *  - pedido em cache mas sem itens → 1 chamada (só o detalhe);
 *  - menção genérica a "pedidos" → 1 chamada de lista, e só se a última
 *    sincronização tiver mais de 10 minutos.
 *
 * Falha do Bling NUNCA derruba o chat: se a busca não der certo, o agente
 * responde com o que houver no cache e a pessoa é avisada pelo próprio agente.
 *
 * Rotas:
 *  POST /backend/v1/assistente/chat           — conversa (streaming SSE)
 *  GET  /backend/v1/assistente/conversas      — lista as conversas do usuário
 *  GET  /backend/v1/assistente/conversas/:id  — histórico de uma conversa
 */

routerAdd(
  'POST',
  '/backend/v1/assistente/chat',
  (e) => {
    const API = 'https://api.bling.com.br/Api/v3'
    const body = e.requestInfo().body || {}
    const userId = e.auth?.id
    if (!userId) return e.unauthorizedError('auth required')
    if (!body.message || !String(body.message).trim()) {
      return e.badRequestError('message is required')
    }

    const mensagem = String(body.message)

    // ---------- sincronização sob demanda ----------
    // Tudo dentro do callback: o JSVM não enxerga função de topo.
    let avisoSync = ''
    try {
      // Token com renovação automática. O refresh_token fica cifrado em
      // bling_config porque hook não escreve em $secrets.
      let token = ''
      {
        let cfgT = null
        try {
          cfgT = $app.findFirstRecordByFilter('bling_config', 'chave = {:c}', { c: 'bling' })
        } catch (_) {}
        const segredo = $secrets.get('BLING_CLIENT_SECRET') || ''
        // AES-256-GCM aceita chave de 16/24/32 bytes; o secret tem 60.
        // Deriva uma chave de 32 bytes com SHA-256.
        const chaveCripto = $security.sha256(segredo).slice(0, 32)
        if (cfgT && segredo) {
          try {
            const bruto = cfgT.getString('access_token_cifrado') || ''
            if (bruto) token = $security.decrypt(bruto, chaveCripto)
          } catch (_) {}
        }
        if (!token) token = $secrets.get('BLING_ACCESS_TOKEN') || ''

        const exp = cfgT ? cfgT.getString('expira_em') : ''
        if (cfgT && exp && Date.now() > new Date(exp).getTime() - 10 * 60 * 1000) {
          let refresh = ''
          try {
            const brutoR = cfgT.getString('refresh_token_cifrado') || ''
            if (brutoR && segredo) refresh = $security.decrypt(brutoR, chaveCripto)
          } catch (_) {}
          if (!refresh) refresh = $secrets.get('BLING_REFRESH_TOKEN') || ''
          const cid = $secrets.get('BLING_CLIENT_ID') || ''
          if (refresh && cid && segredo) {
            const ren = $http.send({
              url: API + '/oauth/token',
              method: 'POST',
              headers: {
                Authorization: 'Basic ' + btoa(cid + ':' + segredo),
                Accept: 'application/json',
                'Content-Type': 'application/x-www-form-urlencoded',
              },
              body: 'grant_type=refresh_token&refresh_token=' + encodeURIComponent(refresh),
              timeout: 25,
            })
            if (
              ren.statusCode >= 200 &&
              ren.statusCode < 300 &&
              ren.json &&
              ren.json.access_token
            ) {
              token = String(ren.json.access_token)
              try {
                cfgT.set('access_token_cifrado', $security.encrypt(token, chaveCripto))
                if (ren.json.refresh_token) {
                  cfgT.set(
                    'refresh_token_cifrado',
                    $security.encrypt(String(ren.json.refresh_token), chaveCripto),
                  )
                }
                const seg = Number(ren.json.expires_in) || 21600
                cfgT.set('expira_em', new Date(Date.now() + seg * 1000).toISOString())
                cfgT.set('renovado_em', new Date().toISOString())
                cfgT.set('renovando_desde', '')
                $app.save(cfgT)
              } catch (_) {}
            }
          }
        }
      }

      const cab = { Authorization: 'Bearer ' + token, Accept: 'application/json' }

      /**
       * Acha número de pedido na mensagem.
       *
       * `\b` não serve: em "pedido nº 1209" o "º" não é \w, então \b casa no
       * meio e o número sai cortado. Uso as palavras-chave como ancora e exijo
       * 3 a 8 dígitos para não capturar "2" de "2 placas".
       */
      const achados = []
      const rePedido = /(?:pedido|pv|venda)\D{0,12}(\d{3,8})/gi
      let m = rePedido.exec(mensagem)
      while (m) {
        const n = String(m[1])
        if (achados.indexOf(n) < 0) achados.push(n)
        m = rePedido.exec(mensagem)
      }

      /**
       * Grava/atualiza um pedido no cache.
       *
       * `novo` evita sobrescrever `detalhe_carregado` sem motivo. `detalhe`
       * null significa "só liste" — nesse caso não toco nos itens.
       */
      const gravar = function (p, detalhe) {
        let col = null
        try {
          col = $app.findCollectionByNameOrId('bling_pedidos')
        } catch (_) {
          return
        }
        let reg = null
        let novo = false
        try {
          reg = $app.findFirstRecordByFilter('bling_pedidos', 'numero = {:n}', {
            n: String(p.numero || ''),
          })
        } catch (_) {
          reg = new Record(col)
          novo = true
        }
        reg.set('numero', String(p.numero || ''))
        reg.set('bling_id', String(p.id || ''))
        reg.set('data', String(p.data || ''))
        reg.set('data_saida', String(p.dataSaida || ''))
        /**
         * `dataPrevista` é o campo oficial de agendamento. O Bling manda
         * '0000-00-00' quando vazio: gravar isso faria o assistente agendar
         * um serviço em data impossível. Limpo para vazio.
         */
        const prev = String(p.dataPrevista || '')
        reg.set('data_prevista', prev.indexOf('0000') === 0 ? '' : prev)
        reg.set('total', Number(p.total || 0))
        reg.set('situacao_id', Number((p.situacao && p.situacao.id) || 0))

        // O nome da situação vem por id; quando o payload não traz o nome,
        // resolvo pelo mapa que já existe na tabela. Sem isso a lista de
        // pedidos mostra situação vazia.
        const mapaAssist = {
          6: 'Em aberto',
          9: 'Atendido',
          12: 'Cancelado',
          15: 'Em andamento',
          18: 'Venda Agenciada',
          21: 'Em digitação',
          24: 'Verificado',
        }
        const sidAssist = String((p.situacao && p.situacao.id) || '')
        const valorAssist = String((p.situacao && p.situacao.valor) || '')
        const nomeAssist = valorAssist || mapaAssist[sidAssist] || ''

        if (nomeAssist) {
          reg.set('situacao', nomeAssist)
          reg.set('situacao_nome', nomeAssist)
        }
        if (p.contato) {
          reg.set('contato_id', Number(p.contato.id || 0))
          reg.set('contato_nome', String(p.contato.nome || ''))
          reg.set('contato_documento', String(p.contato.numeroDocumento || ''))
          reg.set('contato_tipo_pessoa', String(p.contato.tipoPessoa || ''))
        }
        reg.set('sincronizado_em', new Date().toISOString())
        if (novo && !reg.getBool('detalhe_carregado')) reg.set('detalhe_carregado', false)

        if (detalhe) {
          const itens = Array.isArray(detalhe.itens)
            ? detalhe.itens.map(function (it) {
                return {
                  codigo: String((it.item && it.item.codigo) || ''),
                  descricao: String((it.item && it.item.descricao) || it.descricao || ''),
                  quantidade: Number(it.quantidade || 0),
                  valor: Number(it.valor || 0),
                  id_produto: it.item ? Number(it.item.id || 0) : 0,
                }
              })
            : []
          reg.set('itens', itens)
          reg.set(
            'itens_resumo',
            itens
              .map(function (it) {
                return String(it.quantidade) + 'x ' + it.descricao
              })
              .join(' | ')
              .slice(0, 1000),
          )
          reg.set('observacoes', String(detalhe.observacoes || '').slice(0, 2000))
          reg.set('detalhe_carregado', true)
        }
        $app.save(reg)
      }

      // Qualquer coisa que fale de pedido dispara a checagem.
      const falaDePedido = /pedido|bling/i.test(mensagem)

      if (achados.length > 0) {
        let sincronizados = 0
        for (let i = 0; i < achados.length; i++) {
          const num = achados[i]
          // 1) já está completo no cache?
          let completo = null
          try {
            completo = $app.findFirstRecordByFilter(
              'bling_pedidos',
              'numero = {:n} && detalhe_carregado = true',
              { n: num },
            )
          } catch (_) {}
          if (completo) continue

          // 2) lista por número (o Bling aceita filtro por numero)
          let base = null
          try {
            const r = $http.send({
              url: API + '/pedidos/vendas?numero=' + encodeURIComponent(num) + '&limite=5',
              method: 'GET',
              headers: cab,
              timeout: 30,
            })
            if (r.statusCode >= 200 && r.statusCode < 300) {
              const arr = (r.json && r.json.data) || []
              for (let j = 0; j < arr.length; j++) {
                if (String(arr[j].numero) === String(num)) {
                  base = arr[j]
                  break
                }
              }
            }
          } catch (_) {}

          if (!base) continue

          // 3) detalhe (itens) — o total do pedido não vem na lista
          let det = null
          try {
            const r2 = $http.send({
              url: API + '/pedidos/vendas/' + encodeURIComponent(String(base.id)),
              method: 'GET',
              headers: cab,
              timeout: 30,
            })
            if (r2.statusCode >= 200 && r2.statusCode < 300 && r2.json && r2.json.data) {
              det = r2.json.data
            }
          } catch (_) {}

          gravar(base, det)
          sincronizados++
        }

        if (sincronizados > 0) {
          avisoSync = 'Pedido consultado no Bling agora (' + sincronizados + ').'
        }
      } else if (falaDePedido) {
        // 2) Menção genérica a pedidos, sem número: atualiza a lista, mas só
        // se a última sincronização tiver mais de 10 minutos (evita gastar
        // requisição a cada mensagem).
        let ultima = ''
        try {
          const cfg = $app.findFirstRecordByFilter('bling_config', 'chave = {:c}', { c: 'bling' })
          ultima = cfg.getString('ultima_sincronizacao')
        } catch (_) {}
        /**
         * SEMPRE ATUALIZA ANTES DE LISTAR — mudado em 30/11/2026.
         *
         * Antes havia um TTL de 10 minutos: dentro dessa janela o assistente
         * respondia do CACHE, sem tocar no Bling. O dono relatou (30/11) que a
         * Tina "está carregando dados de cache que estão errados e
         * desatualizados" — e era exatamente isto.
         *
         * Custo de mudar a regra: 1 requisição ao Bling por mensagem que fale
         * de pedido. O limite da conta é 3/s e 120.000/dia; numa conversa de
         * 100 mensagens isso é 0,1% do teto. O custo de NÃO mudar: decisão de
         * negócio tomada sobre pedido que já mudou de situação.
         *
         * `velho` fica true sempre de propósito. Se um dia o limite do Bling
         * apertar, é esta linha que volta a ter um TTL — conscientemente.
         */
        const velho = true
        void ultima

        if (velho) {
          /**
           * A JANELA VAI PARA 30 DIAS, MAIS RECENTES PRIMEIRO — 30/11/2026.
           *
           * Duas correções:
           *
           * 1) JANELA DE 60 DIAS COM `limite=15` trazia os pedidos MAIS
           *    ANTIGOS do período — justamente os já atendidos — e deixava de
           *    fora os da semana. A janela de 30 dias cobre o ciclo comercial
           *    real e cabe nas 15 vagas.
           *
           * 2) `ordem=desc` no pedido à API faz o Bling devolver do mais novo
           *    para o mais velho. Sem ele, o assistente via o passado.
           */
          const de = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10)
          const ate = new Date().toISOString().slice(0, 10)
          const lista = $http.send({
            url:
              API +
              '/pedidos/vendas?dataInicial=' +
              de +
              '&dataFinal=' +
              ate +
              '&limite=15&pagina=1&ordem=desc',
            method: 'GET',
            headers: cab,
            timeout: 30,
          })
          if (lista.statusCode >= 200 && lista.statusCode < 300) {
            const arr = (lista.json && lista.json.data) || []
            for (let i = 0; i < arr.length; i++) gravar(arr[i], null)
            try {
              const cfg = $app.findFirstRecordByFilter('bling_config', 'chave = {:c}', {
                c: 'bling',
              })
              cfg.set('ultima_sincronizacao', new Date().toISOString())
              $app.save(cfg)
            } catch (_) {}
            avisoSync =
              'Lista de pedidos atualizada do Bling agora (' +
              new Date().toLocaleString('pt-BR') +
              '). Não há dado de cache anterior nesta resposta.'
          }
        }
      }
    } catch (err) {
      // Bling fora do ar ou token vencido NÃO pode impedir a conversa.
      $app.logger().warn('sincronização sob demanda falhou', 'erro', String(err))
    }
    // ---------- fim da sincronização ----------

    // ---------- CONSULTA DE CNPJ SOB DEMANDA (14/12/2026) ----------
    //
    // PROBLEMA REAL: o dono passou SÓ o CNPJ ao assistente e pediu o orçamento.
    // O cliente não estava cadastrado. O agente respondeu que faltavam dados e
    // travou a tarefa.
    //
    // POR QUE ELE NÃO CONSEGUIU, e não era culpa dele:
    //   1. As ferramentas do agente são SÓ coleções do banco (list/read/create).
    //      Ele NÃO executa rota HTTP. A busca de CNPJ é uma rota
    //      (`/backend/v1/cnpj/{cnpj}`) — ele não enxerga que ela existe.
    //   2. O prompt mandava "cadastre em clients com o que o usuário informou".
    //      O usuário informou um número: não há nome para gravar. `name` é o
    //      único campo obrigatório de `clients`. A tarefa era impossível.
    //
    // A CORREÇÃO é aqui, no hook, e é o mesmo padrão já usado para o Bling:
    // o servidor busca o dado ANTES da conversa e ENTREGA no texto. O agente
    // recebe pronto, sem precisar de rota nenhuma.
    //
    // REGRA DO DONO (14/12/2026): "faça a confirmação" — o agente NÃO cadastra
    // sozinho. Mostra o que achou e espera o "ok". Aqui só CONSULTA.
    let blocoCnpj = ''
    try {
      /**
       * Acha CNPJ formatado (00.000.000/0000-00) ou cru (14 dígitos).
       * `\b` não serve: barra e ponto contam como separador para ele.
       */
      const acharCnpj = function (txt) {
        const candidatos = []
        const formatado = String(txt).match(/\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}/g)
        if (formatado) {
          for (let i = 0; i < formatado.length; i++) {
            const d = formatado[i].replace(/[^0-9]/g, '')
            if (d.length === 14) candidatos.push(d)
          }
        }
        if (!candidatos.length) {
          const solto = String(txt).match(/(^|[^0-9])(\d{14})([^0-9]|$)/g)
          if (solto) {
            for (let j = 0; j < solto.length; j++) {
              const d = solto[j].replace(/[^0-9]/g, '')
              if (d.length === 14) candidatos.push(d)
            }
          }
        }
        return candidatos.length ? candidatos[0] : ''
      }

      /**
       * Dígito verificador — inline de propósito: função de topo não é visível
       * dentro do callback do routerAdd (Hook scoping error do JSVM).
       * CNPJ com DV errado é recusado ANTES da rede: não gasta consulta e não
       * devolve dado de outra empresa.
       */
      const cnpjOk = function (digitos) {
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

      const cnpjFalado = acharCnpj(mensagem)
      if (cnpjFalado && cnpjOk(cnpjFalado)) {
        // ── 1) Já existe no Rota? Se achar, é sinal forte e evita duplicar.
        let noRota = null
        try {
          const formatado = cnpjFalado.replace(
            /^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/,
            '$1.$2.$3/$4-$5',
          )
          const achadosC = $app.findRecordsByFilter(
            'clients',
            'document = {:a} || document = {:b}',
            '-id',
            3,
            0,
            { a: formatado, b: cnpjFalado },
          )
          if (achadosC && achadosC.length > 0) {
            const c = achadosC[0]
            noRota = {
              id: c.id,
              nome: c.getString('name'),
              razao: c.getString('company_name'),
              telefone: c.getString('phone'),
              email: c.getString('email'),
              cidade: c.getString('city'),
              uf: c.getString('state'),
            }
          }
        } catch (_) {}

        // ── 2) Consulta a Receita (BrasilAPI → CNPJ.ws).
        let receita = null
        let fonteReceita = ''
        let erroReceita = ''
        try {
          const rBr = $http.send({
            url: 'https://brasilapi.com.br/api/cnpj/v1/' + cnpjFalado,
            method: 'GET',
            headers: { Accept: 'application/json', 'User-Agent': 'RotaPerferro/1.0' },
            timeout: 20,
          })
          if (rBr.statusCode >= 200 && rBr.statusCode < 300 && rBr.json) {
            const d = rBr.json
            receita = {
              razao_social: d.razao_social || d.nome || '',
              nome_fantasia: d.nome_fantasia || '',
              situacao: d.descricao_situacao_cadastral || '',
              telefone: String(d.ddd_telefone_1 || '').replace(/[^0-9]/g, ''),
              email: d.email || '',
              cep: String(d.cep || '').replace(/[^0-9]/g, ''),
              logradouro: d.logradouro || '',
              numero: String(d.numero || ''),
              bairro: d.bairro || '',
              cidade: d.municipio || '',
              estado: d.uf || '',
            }
            fonteReceita = 'brasilapi'
          }
        } catch (errBr) {
          erroReceita = String(errBr).slice(0, 120)
        }

        if (!receita) {
          try {
            const rWs = $http.send({
              url: 'https://publica.cnpj.ws/cnpj/' + cnpjFalado,
              method: 'GET',
              headers: { Accept: 'application/json', 'User-Agent': 'RotaPerferro/1.0' },
              timeout: 20,
            })
            if (rWs.statusCode >= 200 && rWs.statusCode < 300 && rWs.json) {
              const d = rWs.json
              const est = d.estabelecimento || {}
              receita = {
                razao_social: d.razao_social || '',
                nome_fantasia: est.nome_fantasia || '',
                situacao: est.situacao_cadastral || '',
                telefone: String(est.telefone1 || '').replace(/[^0-9]/g, ''),
                email: est.email || '',
                cep: String(est.cep || '').replace(/[^0-9]/g, ''),
                logradouro: est.logradouro || '',
                numero: String(est.numero || ''),
                bairro: est.bairro || '',
                cidade: (est.cidade && est.cidade.nome) || '',
                estado: (est.estado && est.estado.sigla) || '',
              }
              fonteReceita = 'cnpjws'
            }
          } catch (errWs) {
            erroReceita = erroReceita || String(errWs).slice(0, 120)
          }
        }

        // ── 3) Também no Bling? O cache não prova nada: consulta ao vivo.
        let noBling = null
        try {
          let tokenC = ''
          const segC = $secrets.get('BLING_CLIENT_SECRET') || ''
          const chaveC = $security.sha256(segC).slice(0, 32)
          try {
            const cfgC = $app.findFirstRecordByFilter('bling_config', 'chave = {:c}', {
              c: 'bling',
            })
            const brutoC = cfgC.getString('access_token_cifrado') || ''
            if (brutoC) tokenC = $security.decrypt(brutoC, chaveC)
          } catch (_) {}
          if (!tokenC) tokenC = $secrets.get('BLING_ACCESS_TOKEN') || ''
          if (tokenC) {
            const rc = $http.send({
              url: API + '/contatos?numeroDocumento=' + cnpjFalado + '&limite=10',
              method: 'GET',
              headers: { Authorization: 'Bearer ' + tokenC, Accept: 'application/json' },
              timeout: 20,
            })
            if (rc.statusCode >= 200 && rc.statusCode < 300 && rc.json) {
              const itensC = (rc.json && rc.json.data) || []
              for (let k = 0; k < itensC.length; k++) {
                const docC = String(itensC[k].numeroDocumento || '').replace(/[^0-9]/g, '')
                if (docC === cnpjFalado) {
                  noBling = {
                    id: itensC[k].id,
                    nome: itensC[k].nome || '',
                    fantasia: itensC[k].fantasia || '',
                  }
                  break
                }
              }
            }
          }
        } catch (_) {}

        // ── 4) Texto que vai junto da mensagem do usuário.
        const linhas = []
        linhas.push(
          '[CONSULTA DE CNPJ FEITA PELO SISTEMA AGORA — ' +
            new Date().toLocaleString('pt-BR') +
            ']',
        )
        linhas.push('CNPJ informado pelo usuário: ' + cnpjFalado)

        if (noRota) {
          linhas.push('')
          linhas.push('ATENÇÃO: ESTE CLIENTE JÁ EXISTE NO ROTA.')
          linhas.push('  id: ' + noRota.id)
          linhas.push('  nome: ' + noRota.nome)
          if (noRota.razao) linhas.push('  razão social: ' + noRota.razao)
          if (noRota.telefone) linhas.push('  telefone: ' + noRota.telefone)
          if (noRota.email) linhas.push('  e-mail: ' + noRota.email)
          if (noRota.cidade) {
            linhas.push('  cidade: ' + noRota.cidade + (noRota.uf ? '/' + noRota.uf : ''))
          }
          linhas.push('NÃO cadastre outro cliente. Use este e siga com a negociação e o orçamento.')
        }

        if (receita) {
          linhas.push('')
          linhas.push('DADOS OFICIAIS DA RECEITA (fonte: ' + fonteReceita + '):')
          linhas.push('  razão social: ' + (receita.razao_social || 'não informado'))
          linhas.push('  nome fantasia: ' + (receita.nome_fantasia || 'não informado'))
          linhas.push('  situação: ' + (receita.situacao || 'não informado'))
          const telR = receita.telefone
          let telFmt = telR
          if (telR && telR.length >= 10) {
            const corte = telR.length === 11 ? 7 : 6
            telFmt = '(' + telR.slice(0, 2) + ') ' + telR.slice(2, corte) + '-' + telR.slice(corte)
          }
          linhas.push('  telefone: ' + (telFmt || 'não informado'))
          linhas.push('  e-mail: ' + (receita.email || 'NÃO INFORMADO pela Receita'))
          linhas.push(
            '  endereço: ' +
              (receita.logradouro || 'não informado') +
              (receita.numero ? ', ' + receita.numero : '') +
              (receita.bairro ? ' — ' + receita.bairro : ''),
          )
          linhas.push('  cidade/UF: ' + (receita.cidade || '?') + '/' + (receita.estado || '?'))
          linhas.push('  CEP: ' + (receita.cep || 'não informado'))
        } else {
          linhas.push('')
          linhas.push(
            'CONSULTA NA RECEITA NÃO RETORNOU DADOS agora' +
              (erroReceita ? ' (' + erroReceita + ')' : '') +
              '.',
          )
          linhas.push(
            'Não invente dado. Diga que a consulta não respondeu e pergunte se ele quer informar os dados à mão.',
          )
        }

        if (noBling) {
          linhas.push('')
          linhas.push(
            'TAMBÉM EXISTE NO BLING (contato id ' +
              noBling.id +
              '): ' +
              noBling.nome +
              (noBling.fantasia ? ' — fantasia: ' + noBling.fantasia : ''),
          )
        }

        linhas.push('')
        linhas.push('COMO PROCEDER (regra do dono, 14/12/2026):')
        linhas.push(
          '  1) NÃO cadastre nada ainda. Mostre ao usuário o que foi encontrado, em uma linha.',
        )
        linhas.push('  2) Pergunte: "uso estes dados?" e espere a confirmação.')
        linhas.push('  3) Com o "sim", cadastre o cliente em clients usando os dados da Receita.')
        linhas.push('  4) Depois siga para a negociação e o orçamento, como ele pediu.')
        linhas.push('  5) E-mail vazio na Receita: pergunte. Não invente e-mail.')

        blocoCnpj = linhas.join('\n')
        avisoSync = 'CNPJ consultado agora na Receita (' + (fonteReceita || 'sem retorno') + ').'
      }
    } catch (errCnpj) {
      // Falha na consulta NUNCA impede a conversa.
      $app.logger().warn('consulta de CNPJ falhou', 'erro', String(errCnpj))
    }
    // ---------- fim da consulta de CNPJ ----------

    // ---------- qual assistente ----------
    //
    // DOIS ASSISTENTES, UMA TELA (decisão do dono, 19/11/2026).
    // A tela manda o slug; o servidor valida contra o papel de quem pergunta.
    // Sem essa validação, um técnico chamaria o comercial só trocando o campo
    // no corpo da requisição.
    const papel = e.auth.getString('role')
    const pedido = String(body.agent || '')
    let slug = 'assistente-rota'
    if (pedido === 'assistente-comercial') slug = 'assistente-comercial'
    else if (pedido === 'assistente-rota') slug = 'assistente-rota'
    else if (papel === 'sales') slug = 'assistente-comercial'

    const podeComercial = papel === 'admin' || papel === 'sales'
    const podeCampo = papel === 'admin' || papel === 'technician'
    if (slug === 'assistente-comercial' && !podeComercial) {
      return e.forbiddenError('Seu perfil nao tem acesso ao assistente comercial.')
    }
    if (slug === 'assistente-rota' && !podeCampo) {
      return e.forbiddenError('Seu perfil nao tem acesso ao assistente de campo.')
    }

    const agent = $ai.agent(slug)

    try {
      // Título a partir da primeira mensagem.
      //
      // Sem isso o agente não nomeia a conversa e a lista vira uma parede de
      // "Conversa de 19/11 12:13". O SDK só aceita `title` na CRIAÇÃO, então
      // só passa quando a conversa ainda não existe.
      let tituloInicial = null
      if (!body.conversation_id) {
        const limpo = mensagem.replace(/\s+/g, ' ').trim()
        tituloInicial = limpo.length > 60 ? limpo.slice(0, 57).trimEnd() + '…' : limpo
      }

      // O runtime do PocketBase não suporta espalhamento condicional
      // (`...cond ? {a} : {}` falha com "is not defined"). Por isso os dois
      // caminhos são explícitos.
      // Nome diferente do `pedido` do topo do callback: os dois no mesmo
      // arquivo confundem a leitura e o JSVM reclama de redeclaração.
      const pedidoConversa =
        (body.conversation_id || null) === null
          ? { user_id: userId, title: tituloInicial || 'Conversa' }
          : { user_id: userId, id: body.conversation_id }

      const conv = agent.getOrCreateConversation(pedidoConversa)

      /**
       * EMPRESAS DO GRUPO (dono, 17/12/2026).
       *
       * "Alem da perferro, existe a GF CLIMATIZACAO matriz no Parana e filial
       * em Mato Grosso. Alguns pedidos de servicos e de produtos sao feitos no
       * CNPJ da GF e nao da perferro... Os assistentes e bots tambem precisam
       * saber da existencia das empresas e fazer corretamente quando o usuario
       * pedir indicando qual empresa sera o pedido, ou perguntar caso o usuario
       * nao fale."
       *
       * POR QUE VAI NO TEXTO DA MENSAGEM, e nao no prompt do agente: o prompt
       * dos dois agentes tem 60+ KB e reescrever esse arquivo inteiro ja me
       * custou uma rodada de reparo. Aqui o dado entra a cada mensagem, sempre
       * atualizado, e vale para os DOIS assistentes de uma vez.
       *
       * REGRA CENTRAL: a escolha muda documento fiscal. Por isso o agente
       * PERGUNTA quando nao estiver dito — e nao escolhe no chute.
       */
      let blocoEmpresas = ''
      try {
        const listaEmp = $app.findRecordsByFilter('empresa', 'ativa = true', 'ordem', 20, 0)
        if (listaEmp.length > 1) {
          const l = []
          l.push('EMPRESAS DO GRUPO (escolha sempre uma; nunca invente):')
          for (let i = 0; i < listaEmp.length; i++) {
            const emp = listaEmp[i]
            l.push(
              '  - ' +
                (emp.getString('apelido') || emp.getString('nome_fantasia')) +
                ' | CNPJ ' +
                emp.getString('cnpj') +
                (emp.getString('uf') ? ' | ' + emp.getString('uf') : ''),
            )
          }
          l.push('')
          l.push('REGRA DE EMPRESA (obrigatoria):')
          l.push(
            '  1) Se o usuario indicar a empresa, use a indicada. "Perferro" = a primeira; ' +
              '"GF" ou "matriz" = GF Matriz; "Mato Grosso", "MT" ou "filial" = GF MT.',
          )
          l.push(
            '  2) Se NAO indicar e a escolha mudar o resultado (OS, orcamento, pedido, ' +
              'cadastro, relatorio), PERGUNTE antes de agir: "E pela Perferro, pela GF Matriz (PR) ' +
              'ou pela GF de Mato Grosso?". Nunca escolha por conta propria.',
          )
          l.push(
            '  3) Se a conversa ja definiu a empresa, mantenha ate que o usuario mude explicitamente.',
          )
          l.push(
            '  4) Os NOMES FANTASIA das duas GF sao iguais ("CLIMATIZADORES PERFERRO"): ao confirmar, ' +
              'cite o CNPJ, nao so o nome — e o CNPJ que distingue.',
          )
          blocoEmpresas = l.join('\n')
        }
      } catch (errEmp) {
        $app.logger().warn('bloco de empresas falhou', 'erro', String(errEmp))
      }

      /**
       * O bloco de CNPJ vai JUNTO da mensagem, não como mensagem separada.
       * Motivo: mensagem separada faria o agente responder a ela como se fosse
       * o usuário falando, e o título da conversa (que sai da 1ª mensagem)
       * viraria "CONSULTA DE CNPJ FEITA PELO SISTEMA". Junto, o modelo lê como
       * dado de apoio e a pergunta do usuário continua sendo a pergunta.
       */
      const partes = []
      if (mensagem) partes.push(mensagem)
      if (blocoEmpresas) partes.push(blocoEmpresas)
      if (blocoCnpj) partes.push(blocoCnpj)
      const mensagemFinal = partes.join('\n\n')

      const iter = agent.chat({
        user_id: userId,
        conversation_id: conv.id,
        message: mensagemFinal,
        stream: true,
      })
      e.response.header().set('Content-Type', 'text/event-stream')
      e.response.header().set('Cache-Control', 'no-cache')
      e.response.header().set('X-Conversation-Id', conv.id)
      if (avisoSync) e.response.header().set('X-Bling-Sync', avisoSync)
      $response.stream(e, iter)
    } catch (err) {
      if (err instanceof SkipAiConfigError) {
        return e.json(503, { error: 'Assistente indisponível no momento.' })
      }
      if (err instanceof SkipAiAgentsError) {
        const status = err.status || 500
        return e.json(status, {
          error: status >= 500 ? 'Falha ao consultar o assistente.' : err.message,
        })
      }
      if (err instanceof SkipAiError) {
        const status = err.status || 502
        return e.json(status, {
          error: status >= 500 ? 'Assistente indisponível no momento.' : err.message,
        })
      }
      throw err
    }
  },
  $apis.requireAuth(),
)

/**
 * Expurgo do histórico — dado pessoal e de cliente não fica para sempre.
 *
 * Por que existe: uma conversa pode conter nome, CNPJ, endereço e o que foi
 * dito sobre o atendimento de um cliente. Guardar isso indefinidamente, sem
 * finalidade, é o oposto da LGPD. A janela é de 90 dias, decidida pelo dono.
 *
 * Roda por cron às 04:00 e também por rota, com o segredo do cron (para testar
 * sem esperar o horário).
 */
routerAdd('POST', '/backend/v1/assistente/expurgar', (e) => {
  const segredo = $secrets.get('CRON_SECRET') || ''
  const sentinela = e.request.header.get('X-Cron-Secret') || ''
  const ehCron = segredo !== '' && sentinela === segredo
  const ehAdmin = !!e.auth?.id && e.auth.getString('role') === 'admin'
  if (!ehCron && !ehAdmin) return e.forbiddenError('Sem permissão.')

  const dias = 90
  const corte = new Date(Date.now() - dias * 86400000).toISOString()
  let apagadas = 0
  let conversas = 0

  try {
    // Conversas antigas: apaga as mensagens antes (FK pode não ter cascade).
    const velhas = $app.findRecordsByFilter(
      '_agent_conversations',
      'updated < {:c}',
      '-id',
      200,
      0,
      { c: corte },
    )
    for (let i = 0; i < velhas.length; i++) {
      const cid = velhas[i].id
      try {
        const msgs = $app.findRecordsByFilter(
          '_agent_messages',
          'conversation_id = {:c}',
          '-id',
          500,
          0,
          { c: cid },
        )
        for (let j = 0; j < msgs.length; j++) {
          try {
            $app.delete(msgs[j])
            apagadas++
          } catch (_) {}
        }
      } catch (_) {}
      try {
        $app.delete(velhas[i])
        conversas++
      } catch (_) {}
    }
  } catch (err) {
    return e.json(500, { error: String(err).slice(0, 300) })
  }

  return e.json(200, {
    ok: true,
    janela_dias: dias,
    corte: corte,
    conversas_apagadas: conversas,
    mensagens_apagadas: apagadas,
  })
})

/**
 * Lista as conversas do usuário logado.
 *
 * A tela precisa disso para mostrar o histórico. O SDK devolve o formato dele,
 * e a tela normaliza — mas aqui já garanto que o usuário só vê as SUAS
 * conversas, porque o `user_id` sai do token, nunca do corpo.
 */
routerAdd(
  'GET',
  '/backend/v1/assistente/conversas',
  (e) => {
    if (!e.auth?.id) return e.unauthorizedError('auth required')
    const body = e.request.url.query()
    const agentSlug = String(body.get('agent') || '') || 'assistente-rota'
    const papel = e.auth.getString('role')
    let slug = 'assistente-rota'
    if (agentSlug === 'assistente-comercial') slug = 'assistente-comercial'
    if (slug === 'assistente-comercial' && !(papel === 'admin' || papel === 'sales')) {
      return e.forbiddenError('Seu perfil nao tem acesso ao assistente comercial.')
    }
    if (slug === 'assistente-rota' && !(papel === 'admin' || papel === 'technician')) {
      return e.forbiddenError('Seu perfil nao tem acesso ao assistente de campo.')
    }

    let lista = []
    try {
      const bruto = $ai.agent(slug).listConversations({ user_id: e.auth.id, limit: 30 })
      /**
       * O SDK mudou o formato entre versões do Skip e o dono relatou (24/11)
       * que "os chats aparecem mas a lista não carrega". Normalizar aqui evita
       * a tela quebrar quando o formato mudar de novo:
       * pode vir array puro, {items}, ou {conversations}.
       */
      if (Array.isArray(bruto)) lista = bruto
      else if (bruto && Array.isArray(bruto.items)) lista = bruto.items
      else if (bruto && Array.isArray(bruto.conversations)) lista = bruto.conversations
    } catch (err) {
      return e.json(200, { items: [], aviso: String(err).slice(0, 200) })
    }

    return e.json(200, { items: lista })
  },
  $apis.requireAuth(),
)

/**
 * Histórico de uma conversa.
 *
 * O id vem no caminho; o `user_id` sai do token. Sem essa checagem, trocar o
 * id na URL leria a conversa de outra pessoa.
 */
routerAdd(
  'GET',
  '/backend/v1/assistente/conversas/{id}',
  (e) => {
    if (!e.auth?.id) return e.unauthorizedError('auth required')
    const bruto = String(e.request.url.path || '')
    const conversaId = bruto.split('/').pop()
    if (!conversaId) return e.badRequestError('id is required')

    const q = e.request.url.query()
    const agentSlug = String(q.get('agent') || '') || 'assistente-rota'
    const papel = e.auth.getString('role')
    let slug = 'assistente-rota'
    if (agentSlug === 'assistente-comercial') slug = 'assistente-comercial'
    if (slug === 'assistente-comercial' && !(papel === 'admin' || papel === 'sales')) {
      return e.forbiddenError('Seu perfil nao tem acesso ao assistente comercial.')
    }
    if (slug === 'assistente-rota' && !(papel === 'admin' || papel === 'technician')) {
      return e.forbiddenError('Seu perfil nao tem acesso ao assistente de campo.')
    }

    let lista = []
    try {
      const ret = $ai.agent(slug).listMessages({
        user_id: e.auth.id,
        conversation_id: conversaId,
        limit: 100,
      })
      if (Array.isArray(ret)) lista = ret
      else if (ret && Array.isArray(ret.items)) lista = ret.items
      else if (ret && Array.isArray(ret.messages)) lista = ret.messages
      else if (ret && ret.items && Array.isArray(ret.items.messages)) lista = ret.items.messages
    } catch (err) {
      return e.json(200, { items: [], aviso: String(err).slice(0, 200) })
    }

    return e.json(200, { items: lista })
  },
  $apis.requireAuth(),
)
