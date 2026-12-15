/// <reference path="../pb_data/types.d.ts" />

/**
 * SANEAMENTO DO ORCAMENTO CRIADO FORA DA ROTA (15/12/2026).
 *
 * Mesma causa do saneamento da negociacao: o agente grava na COLECAO, e a rota
 * `/crm/propostas` era quem gerava numero sequencial, condicao padrao, status e
 * versao. Sem isso o orcamento nasce:
 *   - SEM CONDICOES DE PAGAMENTO -> o PDF vai para o cliente incompleto. O
 *     agente so PERGUNTA a condicao DEPOIS de gravar; se a resposta vier tarde,
 *     o registro ja ficou vazio;
 *   - SEM NUMERO -> orcamento sem codigo, impossivel citar numa conversa;
 *   - SEM STATUS -> a tela nao sabe se e rascunho;
 *   - SEM VERSAO -> o indice unico (numero, versao) fica com NULL nos dois.
 *
 * NUMERO AQUI E O MAIOR DO ANO + 1 (formato do dono: ORC-<ano>-<4 digitos>).
 * A rota usa sorteio com conferencia; as duas coisas convivem porque cada uma
 * confere se o numero ja existe antes de gravar.
 *
 * SO PREENCHE O QUE ESTA VAZIO. O que a rota gravou e preservado.
 *
 * ARMADILHAS DO JSVM RESPEITADAS: logica inline; `-id` como sort; nada de laco
 * de espera; `e.next()` sempre.
 */

onRecordAfterCreateSuccess((e) => {
  try {
    const prop = e.record
    const alterou = []

    // ── 1) CONDIÇÃO DE PAGAMENTO ──
    //
    // O orçamento é o documento que vai para o cliente. Sem condição de
    // pagamento ele sai incompleto do PDF — e o agente só PERGUNTA depois de
    // gravar, então quando o vendedor responde tarde o registro já está vazio.
    // A condição padrão da empresa é fonte única em `condicoesComerciais.ts`;
    // aqui uso o mesmo texto, porque hook não importa TypeScript.
    if (!prop.getString('condicoes')) {
      prop.set('condicoes', 'Pagamento: 30% na entrega, restante em 5x sem juros no boleto.')
      alterou.push('condicoes')
    }

    // ── 2) STATUS: rascunho ──
    if (!prop.getString('status')) {
      prop.set('status', 'rascunho')
      alterou.push('status')
    }

    // ── 3) VERSÃO: o índice único é (numero, versao) ──
    if (!prop.get('versao')) {
      prop.set('versao', 1)
      alterou.push('versao')
    }

    // ── 4) NÚMERO: só gera se o hook da rota não gerou ──
    //
    // Formato do dono: ORC-<ano>-<4 dígitos>. Aqui o número é o MAIOR do ano + 1
    // (o hook da rota usa sorteio com conferência; quando o registro vem pela
    // coleção, ninguém numerou e o orçamento ficaria sem código).
    if (!prop.getString('numero')) {
      const ano = new Date().getFullYear()
      let maior = 0
      try {
        const doAno = $app.findRecordsByFilter('crm_propostas', 'numero ~ {:p}', '-id', 500, 0, {
          p: 'ORC-' + ano + '-',
        })
        for (let i = 0; i < doAno.length; i++) {
          const txt = doAno[i].getString('numero') || ''
          const partes = txt.split('-')
          const n = Number(partes[partes.length - 1])
          if (!isNaN(n) && n > maior) maior = n
        }
      } catch (_) {}
      const proximo = maior + 1
      let numero = 'ORC-' + ano + '-' + String(proximo)
      // Se por qualquer motivo colidir, avança até achar livre.
      for (let t = 0; t < 20; t++) {
        let existe = false
        try {
          const achados = $app.findRecordsByFilter('crm_propostas', 'numero = {:n}', '-id', 1, 0, {
            n: numero,
          })
          if (achados.length) existe = true
        } catch (_) {}
        if (!existe) break
        numero = 'ORC-' + ano + '-' + String(proximo + t + 1)
      }
      prop.set('numero', numero)
      alterou.push('numero=' + numero)
    }

    if (alterou.length) {
      $app.save(prop)
      $app.logger().info('saneia proposta: preencheu ' + alterou.join(', '), 'id', prop.id)
    }
  } catch (err) {
    $app.logger().warn('saneia proposta falhou', 'erro', String(err))
  }
  e.next()
})
