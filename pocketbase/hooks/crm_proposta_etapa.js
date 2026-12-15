/// <reference path="../pb_data/types.d.ts" />

/**
 * ORCAMENTO CRIADO -> NEGOCIACAO VAI PARA "ORÇAMENTO ENVIADO" (15/12/2026).
 *
 * PEDIDO DO DONO: "certifique-se que ele vai colocar em orçamento enviado
 * quando criado o orçamento, mas deixar em novo contato quando é só para abrir
 * uma negociação".
 *
 * Regra, agora no banco:
 *   - negociação criada SEM orçamento  -> fica em "Novo contato"
 *     (quem faz isso é o `crm_negociacao_saneia.js`, que só age na criação)
 *   - orçamento criado                 -> a negociação vai para "Orçamento enviado"
 *
 * POR QUE AQUI E NÃO NO PROMPT: este é o mesmo defeito que já apareceu duas
 * vezes — o agente grava na COLEÇÃO e a lógica mora na ROTA. Instrução de
 * prompt ele esquece em conversa longa; o banco não esquece.
 *
 * SO AVANÇA, NUNCA RETROCEDE: se a negociação já passou de "Orçamento enviado"
 * (está em "Venda Realizada", por exemplo), não é trazida de volta. Se estiver
 * em "Perdido", também não é mexida. Mesma regra de `hooks/crm_fluxo.js`.
 *
 * DOIS DEFEITOS MEUS QUE CUSTARAM VERSÃO SEM EFEITO (0.0.489 e 0.0.490):
 *
 *   1. `return` dentro do `try` nos caminhos de saída, com o `e.next()` só na
 *      última linha. O log acusou: "hook handler can finish without calling
 *      e.next(): crm_proposta_etapa (line 35, 41, 43, 71, 72, 74)". O hook
 *      rodava, não movia e não reclamava. Agora TODO caminho de saída passa por
 *      `finally { e.next() }`.
 *
 *   2. A COMPARAÇÃO INVERTIDA: eu escrevi `ordemAtual > destino.ordem`. Com
 *      "Novo contato" (ordem 1) e destino "Orçamento enviado" (ordem 4),
 *      `1 > 4` é falso e o hook NUNCA movia — sem log, sem erro, sem sintoma.
 *      O `crm_fluxo.js` original usa `<` e está certo. Agora usa `<`.
 */

onRecordAfterCreateSuccess((e) => {
  try {
    const prop = e.record
    const negociacaoId = prop.getString('negociacao_id')
    if (negociacaoId) {
      let neg = null
      try {
        neg = $app.findRecordById('crm_negociacoes', negociacaoId)
      } catch (_) {
        neg = null
      }

      if (neg) {
        // Onde a negociação está agora.
        let ordemAtual = 999
        let ganha = false
        let perdida = false
        if (neg.getString('etapa_id')) {
          try {
            const at = $app.findRecordById('crm_etapas', neg.getString('etapa_id'))
            ordemAtual = Number(at.get('ordem') || 999)
            ganha = at.getBool('eh_ganho')
            perdida = at.getBool('eh_perdido')
          } catch (_) {}
        }

        // Destino: a etapa ATIVA chamada "Orçamento enviado".
        let destino = null
        try {
          const achadas = $app.findRecordsByFilter('crm_etapas', 'ativo = true', 'ordem', 100, 0)
          for (let i = 0; i < achadas.length; i++) {
            const nome = achadas[i].getString('nome').toLowerCase()
            if (
              nome.indexOf('orçamento enviado') === 0 ||
              nome.indexOf('orcamento enviado') === 0
            ) {
              destino = achadas[i]
              break
            }
          }
        } catch (_) {}

        /**
         * `ordemAtual < ordem do destino` = está ANTES, então pode avançar.
         * (era `>` — o hook nunca movia, em silêncio.)
         */
        const podeMover =
          !!destino && !ganha && !perdida && ordemAtual < Number(destino.get('ordem') || 0)

        if (podeMover) {
          neg.set('etapa_id', destino.id)
          neg.set('proposta_id', prop.id)
          const numero = prop.getString('numero')
          if (numero) neg.set('proposta_numero', numero)
          $app.save(neg)

          // Histórico da movimentação — é o que conta a história da venda.
          try {
            const colI = $app.findCollectionByNameOrId('crm_interacoes')
            const inter = new Record(colI)
            inter.set('negociacao_id', neg.id)
            inter.set('tipo', 'etapa')
            inter.set(
              'texto',
              'Orçamento ' +
                (numero || '') +
                ' criado — etapa movida automaticamente para ' +
                destino.getString('nome') +
                '.',
            )
            inter.set('quando', new Date().toISOString())
            $app.save(inter)
          } catch (_) {}

          $app
            .logger()
            .info(
              'proposta criada: negociacao movida para ' + destino.getString('nome'),
              'negociacao',
              neg.id,
            )
        }
      }
    }
  } catch (err) {
    $app.logger().warn('hook crm_proposta_etapa falhou', 'erro', String(err))
  } finally {
    // TODO caminho de saída passa por aqui. Sem isso o hook volta em silêncio.
    e.next()
  }
}, 'crm_propostas')
