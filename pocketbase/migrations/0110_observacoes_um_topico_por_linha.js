/// <reference path="../pb_data/types.d.ts" />

// 0110 - OBSERVACOES DOS ORCAMENTOS: UM TOPICO POR LINHA.
//
// PEDIDO DO DONO (15/12/2026): "As observações em tópicos precisam estar uma
// abaixo da outra."
//
// O QUE ESTAVA ERRADO: o campo `observacoes` e TEXTO, e a quebra de linha tem
// de estar DENTRO dele. Orcamento com "• Frete CIF. • Embarque em 40 dias." na
// mesma linha sai como um paragrafo so na tela, no PDF e no que o cliente le.
// O hook `crm_proposta_condicoes.js` passou a normalizar na gravacao, mas o que
// ja esta gravado nao muda sozinho — daqui a correcao do passado.
//
// REGRA APLICADA A TODO ORCAMENTO:
//   1. Cada "•" no meio da linha abre um topico novo.
//   2. Cada paragrafo separado por linha em branco vira um topico.
//   3. Texto corrido, que nao tem topico nenhum, e quebrado em frases e cada
//      frase vira um topico — respeitando ponto decimal (R$ 1.200,00).
//
// O QUE NAO E TOCADO: observacao que ja esta um topico por linha. Nao ha
// reescrita de conteudo — so de posicao de quebra.

migrate(
  (app) => {
    let props = []
    try {
      props = app.findRecordsByFilter('crm_propostas', 'id != ""', '', 2000, 0)
    } catch (_) {
      props = []
    }

    let corrigidas = 0
    for (let i = 0; i < props.length; i++) {
      const prop = props[i]
      const obs = prop.getString('observacoes')
      if (!obs || !obs.trim()) continue

      // ---- 1) bullets no meio da linha viram quebra ----
      const comQuebra = obs.replace(/\s*•\s*/g, '\n• ')
      const paragrafos = comQuebra.split(/\n+/)
      const bons = []
      for (let j = 0; j < paragrafos.length; j++) {
        const t = paragrafos[j].trim()
        if (t) bons.push(t)
      }
      if (!bons.length) continue

      const saida = []
      for (let j = 0; j < bons.length; j++) {
        const p = bons[j]
        const c0 = p.charAt(0)
        // Ja e topico: limpa marcador duplicado e reescreve com um so.
        if (c0 === '•' || c0 === '-' || c0 === '*') {
          const corpo = p.replace(/^[•*\-]\s*/, '').trim()
          if (corpo) saida.push('• ' + corpo)
          continue
        }
        if (/^[0-9]+[.)]/.test(p)) {
          saida.push(p)
          continue
        }
        // Texto corrido: quebra em frases, sem estilhar numero decimal.
        const frases = []
        let ini = 0
        for (let k = 0; k < p.length; k++) {
          const c = p.charAt(k)
          if (c !== '.' && c !== '!' && c !== '?') continue
          let m = k + 1
          while (m < p.length && p.charAt(m) === ' ') m++
          if (m >= p.length) {
            frases.push(p.slice(ini, k + 1))
            ini = m
            continue
          }
          const prox = p.charAt(m)
          const maiuscula = prox === prox.toUpperCase() && prox !== prox.toLowerCase()
          if (maiuscula) {
            frases.push(p.slice(ini, k + 1))
            ini = m
          }
        }
        const resto = p.slice(ini).trim()
        if (resto) frases.push(resto)
        for (let k = 0; k < frases.length; k++) {
          const f = String(frases[k]).trim()
          if (!f) continue
          if (f.length < 4 && saida.length) {
            saida[saida.length - 1] = saida[saida.length - 1] + ' ' + f
            continue
          }
          saida.push('• ' + f)
        }
      }

      const nova = saida.join('\n')
      if (nova && nova !== obs) {
        prop.set('observacoes', nova)
        try {
          app.save(prop)
          corrigidas++
        } catch (err) {
          console.log('0110: FALHOU em ' + prop.getString('numero') + ': ' + String(err))
        }
      }
    }

    console.log('0110: ' + corrigidas + ' orcamento(s) com observacoes normalizadas.')
  },
  (app) => {
    console.log('0110: sem rollback — voltar o texto para a mesma linha nao faz sentido.')
  },
)
