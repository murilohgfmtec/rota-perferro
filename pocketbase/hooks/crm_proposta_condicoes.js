/// <reference path="../pb_data/types.d.ts" />

/**
 * CONDICAO DE PAGAMENTO COM VALORES + OBSERVACOES EM TOPICOS
 * (regra do dono, 15/12/2026).
 *
 * "Sempre coloque na forma de pagamento os valores, exemplo se for a forma
 * padrão, coloque o valor da entrada e das parcelas. Isso para cada forma de
 * pagamento."
 * "Sempre escrever as observações em forma de tópicos e não um único texto
 * corrido."
 * "As observações em tópicos precisam estar uma abaixo da outra."
 *
 * VALE PARA TODOS que criam orcamento no Rota: a tela e os assistentes Tina,
 * VALDECIR, VALDECIR ORÇAMENTOS e Vendas. Ficou no SERVIDOR de proposito: as
 * ferramentas dos assistentes gravam direto na colecao, e ensinar cada bot no
 * prompt faria a regra valer so para quem foi ensinado.
 *
 * O QUE NAO FAZ: nao troca forma de pagamento (e decisao comercial), nao
 * inventa juro, nao mexe em condicao que ja tem valor e nao apaga texto do
 * vendedor. So acrescenta e organiza.
 *
 * ARMADILHA DO JSVM: callback nao enxerga funcao declarada no topo do arquivo
 * ("Hook scoping error"). Por isso os helpers sao `const` DENTRO de cada
 * callback, repetidos de proposito.
 */

onRecordCreateRequest((e) => {
  try {
    const rec = e.record

    // ---- helper: frase por frase, sem quebrar "R$ 1.200,00" ----
    const _frases = function (texto) {
      const saida = []
      let ini = 0
      for (let i = 0; i < texto.length; i++) {
        const c = texto.charAt(i)
        if (c !== '.' && c !== '!' && c !== '?') continue
        let j = i + 1
        while (j < texto.length && texto.charAt(j) === ' ') j++
        if (j >= texto.length) {
          saida.push(texto.slice(ini, i + 1))
          ini = j
          continue
        }
        const prox = texto.charAt(j)
        const maiuscula = prox === prox.toUpperCase() && prox !== prox.toLowerCase()
        if (maiuscula) {
          saida.push(texto.slice(ini, i + 1))
          ini = j
        }
      }
      const resto = texto.slice(ini).trim()
      if (resto) saida.push(resto)
      const limpa = []
      for (let k = 0; k < saida.length; k++) {
        const t = saida[k].trim()
        if (t) limpa.push(t)
      }
      return limpa
    }

    // ---- helper: observacoes em TOPICOS, uma por linha (regra 2 do dono) ----
    //
    // O dono reforcou em 15/12/2026: "As observações em tópicos precisam
    // estar uma abaixo da outra." Entao a funcao NAO se limita a converter
    // texto corrido: ela NORMALIZA a lista inteira, um topico por linha.
    //
    // O CASO QUE ISSO CONSERTA: o agente escreve os topicos todos na MESMA
    // linha ("• Frete CIF. • Embarque em 40 dias."). Na tela e no PDF aquilo
    // vira um paragrafo so, porque o campo e texto e a quebra e o \n. Antes a
    // funcao via que a linha ja comecava com "•" e nao tocava — resultado:
    // tudo colado.
    const _topicos = function (texto) {
      // 1. Se ha bullets no meio da linha, cada um abre um topico novo.
      const comQuebra = texto.replace(/\s*•\s*/g, '\n• ')
      const paragrafos = comQuebra.split(/\n+/)
      const bons = []
      for (let i = 0; i < paragrafos.length; i++) {
        const t = paragrafos[i].trim()
        if (t) bons.push(t)
      }
      if (!bons.length) return texto

      // 2. Monta a lista final: cada topico numa linha.
      const saida = []
      for (let i = 0; i < bons.length; i++) {
        const p = bons[i]
        const c0 = p.charAt(0)
        // Ja e topico: limpa o marcador e reescreve com um so.
        if (c0 === '•' || c0 === '-' || c0 === '*') {
          const corpo = p.replace(/^[•*\-]\s*/, '').trim()
          if (corpo) saida.push('• ' + corpo)
          continue
        }
        if (/^\d+[.)]/.test(p)) {
          saida.push(p)
          continue
        }
        // Texto corrido: quebra em frases e cada uma vira topico.
        const fr = _frases(p)
        for (let k = 0; k < fr.length; k++) {
          const f = fr[k]
          if (f.length < 4 && saida.length) {
            saida[saida.length - 1] = saida[saida.length - 1] + ' ' + f
            continue
          }
          saida.push('• ' + f)
        }
      }
      return saida.join('\n')
    }

    // ---- helper: real brasileiro (o JSVM pode nao ter toLocaleString) ----
    const _brl = function (v) {
      const n = Math.round((Number(v) || 0) * 100) / 100
      const s = n.toFixed(2)
      const partes = s.split('.')
      const inteiro = partes[0]
      const cents = partes[1]
      let saida = ''
      let cont = 0
      for (let i = inteiro.length - 1; i >= 0; i--) {
        saida = inteiro.charAt(i) + saida
        cont++
        if (cont === 3 && i > 0) {
          saida = '.' + saida
          cont = 0
        }
      }
      return 'R$ ' + saida + ',' + cents
    }

    // ---- TOTAL: do campo e, se vier vazio, somado dos itens ----
    // Medido em 15/12/2026: criando pela COLECAO (caminho do assistente) o
    // cliente nao manda `valor_total` — quem somava era a rota. Sem isto a
    // regra de "por os valores na condicao" nao disparava.
    let total = Number(rec.get('valor_total') || 0)
    if (!total) {
      try {
        const bruto = rec.getString('itens')
        if (bruto) {
          const lista = JSON.parse(bruto)
          if (lista && lista.length) {
            for (let i = 0; i < lista.length; i++) {
              const it = lista[i] || {}
              total += Number(it.quantidade || 1) * Number(it.valor_unitario || 0)
            }
            total = Math.round(total * 100) / 100
          }
        }
      } catch (_) {}
    }

    // ---- REGRA 1: condicao de pagamento COM OS VALORES ----
    //
    // So completa quando a condicao cita o parcelamento padrao SEM valor: e o
    // caso do agente que escreve "30% na entrada, 5x sem juros no boleto" e o
    // cliente recebe boleto sem saber quanto e. Condicao que ja tem valor, ou
    // que tem outra forma de pagamento, NAO e tocada.
    const cond = rec.getString('condicoes') || ''
    if (cond && total > 0) {
      const normal = cond
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
      const temValor = normal.indexOf('r$') >= 0 || /[0-9],[0-9]{2}/.test(normal)
      const temEntrada = normal.indexOf('entrada') >= 0 || normal.indexOf('30%') >= 0
      const temCinco = normal.indexOf('5x') >= 0 || normal.indexOf('5 parcelas') >= 0
      const ehPadrao = !temValor && temEntrada && temCinco
      if (ehPadrao) {
        const entrada = Math.round(total * 0.3 * 100) / 100
        const restante = Math.round((total - entrada) * 100) / 100
        const parcela = Math.floor((restante / 5) * 100) / 100
        // A ultima absorve os centavos, para a soma fechar exatamente.
        const ultima = Math.round((restante - parcela * 4) * 100) / 100
        rec.set(
          'condicoes',
          'Pagamento:\n' +
            'Entrada: ' +
            _brl(entrada) +
            ' (30%) na montagem do equipamento, em boleto bancário.\n' +
            '5 parcelas de ' +
            _brl(parcela) +
            ' sem juros, em boleto bancário' +
            (ultima !== parcela ? ' (última de ' + _brl(ultima) + ').' : '.') +
            '\n' +
            'Total: ' +
            _brl(total) +
            '.',
        )
      } else if (!temValor && (normal.indexOf('parcela') >= 0 || normal.indexOf('cartao') >= 0)) {
        // Parcelamento sem valor que nao e o padrao (ex.: "12x no cartao").
        // Nao invento forma de pagamento nem juro — registro para conferir.
        $app
          .logger()
          .warn(
            'orcamento com parcelamento e sem valores — conferir a mao',
            'proposta',
            rec.id,
            'condicoes',
            cond.slice(0, 140),
          )
      }
    }

    // ---- REGRA 2: observacoes em TOPICOS, uma por linha ----
    const obs = rec.getString('observacoes') || ''
    if (obs.trim()) rec.set('observacoes', _topicos(obs))
  } catch (err) {
    $app.logger().warn('condicoes/topicos (create) falhou', 'erro', String(err))
  }
  e.next()
}, 'crm_propostas')

// A MESMA REGRA NA EDICAO: o assistente reescreve o campo inteiro ao alterar o
// orcamento, e uma observacao corrida — ou colada numa linha so — pode voltar
// por ai.
onRecordUpdateRequest((e) => {
  try {
    const rec = e.record

    const _frases = function (texto) {
      const saida = []
      let ini = 0
      for (let i = 0; i < texto.length; i++) {
        const c = texto.charAt(i)
        if (c !== '.' && c !== '!' && c !== '?') continue
        let j = i + 1
        while (j < texto.length && texto.charAt(j) === ' ') j++
        if (j >= texto.length) {
          saida.push(texto.slice(ini, i + 1))
          ini = j
          continue
        }
        const prox = texto.charAt(j)
        const maiuscula = prox === prox.toUpperCase() && prox !== prox.toLowerCase()
        if (maiuscula) {
          saida.push(texto.slice(ini, i + 1))
          ini = j
        }
      }
      const resto = texto.slice(ini).trim()
      if (resto) saida.push(resto)
      const limpa = []
      for (let k = 0; k < saida.length; k++) {
        const t = saida[k].trim()
        if (t) limpa.push(t)
      }
      return limpa
    }

    const _topicos = function (texto) {
      const comQuebra = texto.replace(/\s*•\s*/g, '\n• ')
      const paragrafos = comQuebra.split(/\n+/)
      const bons = []
      for (let i = 0; i < paragrafos.length; i++) {
        const t = paragrafos[i].trim()
        if (t) bons.push(t)
      }
      if (!bons.length) return texto
      const saida = []
      for (let i = 0; i < bons.length; i++) {
        const p = bons[i]
        const c0 = p.charAt(0)
        if (c0 === '•' || c0 === '-' || c0 === '*') {
          const corpo = p.replace(/^[•*\-]\s*/, '').trim()
          if (corpo) saida.push('• ' + corpo)
          continue
        }
        if (/^\d+[.)]/.test(p)) {
          saida.push(p)
          continue
        }
        const fr = _frases(p)
        for (let k = 0; k < fr.length; k++) {
          const f = fr[k]
          if (f.length < 4 && saida.length) {
            saida[saida.length - 1] = saida[saida.length - 1] + ' ' + f
            continue
          }
          saida.push('• ' + f)
        }
      }
      return saida.join('\n')
    }

    const _brl = function (v) {
      const n = Math.round((Number(v) || 0) * 100) / 100
      const s = n.toFixed(2)
      const partes = s.split('.')
      const inteiro = partes[0]
      const cents = partes[1]
      let saida = ''
      let cont = 0
      for (let i = inteiro.length - 1; i >= 0; i--) {
        saida = inteiro.charAt(i) + saida
        cont++
        if (cont === 3 && i > 0) {
          saida = '.' + saida
          cont = 0
        }
      }
      return 'R$ ' + saida + ',' + cents
    }

    let total = Number(rec.get('valor_total') || 0)
    if (!total) {
      try {
        const bruto = rec.getString('itens')
        if (bruto) {
          const lista = JSON.parse(bruto)
          if (lista && lista.length) {
            for (let i = 0; i < lista.length; i++) {
              const it = lista[i] || {}
              total += Number(it.quantidade || 1) * Number(it.valor_unitario || 0)
            }
            total = Math.round(total * 100) / 100
          }
        }
      } catch (_) {}
    }

    const cond = rec.getString('condicoes') || ''
    if (cond && total > 0) {
      const normal = cond
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
      const temValor = normal.indexOf('r$') >= 0 || /[0-9],[0-9]{2}/.test(normal)
      const temEntrada = normal.indexOf('entrada') >= 0 || normal.indexOf('30%') >= 0
      const temCinco = normal.indexOf('5x') >= 0 || normal.indexOf('5 parcelas') >= 0
      const ehPadrao = !temValor && temEntrada && temCinco
      if (ehPadrao) {
        const entrada = Math.round(total * 0.3 * 100) / 100
        const restante = Math.round((total - entrada) * 100) / 100
        const parcela = Math.floor((restante / 5) * 100) / 100
        const ultima = Math.round((restante - parcela * 4) * 100) / 100
        rec.set(
          'condicoes',
          'Pagamento:\n' +
            'Entrada: ' +
            _brl(entrada) +
            ' (30%) na montagem do equipamento, em boleto bancário.\n' +
            '5 parcelas de ' +
            _brl(parcela) +
            ' sem juros, em boleto bancário' +
            (ultima !== parcela ? ' (última de ' + _brl(ultima) + ').' : '.') +
            '\n' +
            'Total: ' +
            _brl(total) +
            '.',
        )
      }
    }

    const obs = rec.getString('observacoes') || ''
    if (obs.trim()) rec.set('observacoes', _topicos(obs))
  } catch (err) {
    $app.logger().warn('condicoes/topicos (update) falhou', 'erro', String(err))
  }
  e.next()
}, 'crm_propostas')
