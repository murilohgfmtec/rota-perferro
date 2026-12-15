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
 *
 * VALE PARA TODOS que criam orcamento no Rota: a tela e os assistentes Tina,
 * VALDECIR, VALDECIR ORÇAMENTOS e Vendas.
 *
 * POR QUE NO SERVIDOR E NAO NO PROMPT: as ferramentas dos assistentes gravam
 * DIRETO na colecao, e cada bot novo teria de ser ensinado de novo. No hook a
 * regra vale para todos, inclusive para quem for criado depois.
 *
 * O QUE NAO FAZ: nao troca a forma de pagamento (e decisao comercial), nao
 * inventa juro, nao mexe em condicao que ja tem valor, e nao apaga texto do
 * vendedor. So acrescenta o que falta.
 *
 * ARMADILHAS DO JSVM: cada callback roda em pool proprio e NAO ve funcao
 * declarada no topo do arquivo ("Hook scoping error"). Por isso os helpers sao
 * `const` DENTRO de cada callback — repetidos de proposito.
 */

onRecordCreateRequest((e) => {
  try {
    const rec = e.record

    // ---------- helper inline: frase por frase sem quebrar decimal ----------
    // Numero com centavos ("R$ 1.200,00") nao pode virar topico solto. A
    // quebra so acontece em ponto seguido de espaco e MAIUSCULA — fim de
    // frase de verdade.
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

    // ---------- helper inline: observacoes em topicos ----------
    // Um topico por linha. Texto que JA esta em topico fica intacto.
    const _topicos = function (texto) {
      const paragrafos = texto.split(/\n+/)
      const bons = []
      for (let i = 0; i < paragrafos.length; i++) {
        const t = paragrafos[i].trim()
        if (t) bons.push(t)
      }
      let precisa = false
      for (let i = 0; i < bons.length; i++) {
        const p = bons[i]
        const c0 = p.charAt(0)
        if (c0 === '•' || c0 === '-' || c0 === '*') continue
        if (/^\d+[.)]/.test(p)) continue
        if (_frases(p).length >= 2) precisa = true
      }
      if (!precisa) return texto

      const saida = []
      for (let i = 0; i < bons.length; i++) {
        const p = bons[i]
        const c0 = p.charAt(0)
        if (c0 === '•' || c0 === '-' || c0 === '*') {
          saida.push(p)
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

    // ---------- helper inline: real brasileiro sem toLocaleString ----------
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

    // ---------- REGRA 1: condicao de pagamento COM VALORES ----------
    //
    // So completa quando a condicao cita o parcelamento padrao SEM valor. E o
    // caso do agente que escreve "30% na entrada, 5x sem juros no boleto" e o
    // cliente recebe boleto sem saber quanto e.
    const total = Number(rec.get('valor_total') || 0)
    let cond = rec.getString('condicoes') || ''
    if (cond && total > 0) {
      const normal = cond
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
      const temValor = normal.indexOf('r$') >= 0 || /[0-9],[0-9]{2}/.test(normal)
      const ehPadrao =
        !temValor &&
        (normal.indexOf('entrada') >= 0 || normal.indexOf('30%') >= 0) &&
        (normal.indexOf('5x') >= 0 || normal.indexOf('5 parcelas') >= 0)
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

    // ---------- REGRA 2: observacoes em TOPICOS ----------
    const obs = rec.getString('observacoes') || ''
    if (obs.trim()) {
      rec.set('observacoes', _topicos(obs))
    }
  } catch (err) {
    $app.logger().warn('condicoes/topicos (create) falhou', 'erro', String(err))
  }
  e.next()
}, 'crm_propostas')

// A MESMA REGRA NA EDICAO: o assistente reescreve o campo inteiro ao alterar o
// orcamento, e uma observacao corrida pode voltar por ai.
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
      const paragrafos = texto.split(/\n+/)
      const bons = []
      for (let i = 0; i < paragrafos.length; i++) {
        const t = paragrafos[i].trim()
        if (t) bons.push(t)
      }
      let precisa = false
      for (let i = 0; i < bons.length; i++) {
        const p = bons[i]
        const c0 = p.charAt(0)
        if (c0 === '•' || c0 === '-' || c0 === '*') continue
        if (/^\d+[.)]/.test(p)) continue
        if (_frases(p).length >= 2) precisa = true
      }
      if (!precisa) return texto

      const saida = []
      for (let i = 0; i < bons.length; i++) {
        const p = bons[i]
        const c0 = p.charAt(0)
        if (c0 === '•' || c0 === '-' || c0 === '*') {
          saida.push(p)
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

    const total = Number(rec.get('valor_total') || 0)
    const cond = rec.getString('condicoes') || ''
    if (cond && total > 0) {
      const normal = cond
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
      const temValor = normal.indexOf('r$') >= 0 || /[0-9],[0-9]{2}/.test(normal)
      const ehPadrao =
        !temValor &&
        (normal.indexOf('entrada') >= 0 || normal.indexOf('30%') >= 0) &&
        (normal.indexOf('5x') >= 0 || normal.indexOf('5 parcelas') >= 0)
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
    if (obs.trim()) {
      rec.set('observacoes', _topicos(obs))
    }
  } catch (err) {
    $app.logger().warn('condicoes/topicos (update) falhou', 'erro', String(err))
  }
  e.next()
}, 'crm_propostas')
