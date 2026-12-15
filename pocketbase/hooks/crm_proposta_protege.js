/// <reference path="../pb_data/types.d.ts" />

/**
 * O ORCAMENTO CONTINUA EDITAVEL — E O QUE NAO PODE SER PERDIDO E PROTEGIDO
 * (15/12/2026).
 *
 * PEDIDO DO DONO: "Quero também que o assistente possa alterar informações do
 * orçamento e da negociação depois da negociação mudar para orçamento enviado."
 *
 * O QUE BLOQUEAVA: o agente tinha `crm_propostas` apenas como
 * create/list/read — SEM `update`. Ele nao conseguia alterar orcamento nenhum,
 * em fase nenhuma. A migration 0106 da a ferramenta; este hook garante que a
 * edicao nao destrua o que ja existe.
 *
 * POR QUE ESTE HOOK OLHA O REGISTRO E NAO O CORPO DA REQUISICAO:
 *   A primeira versao lia `e.requestInfo().body.itens`. Medi e NAO funcionou:
 *   um `PATCH {"itens": []}` passou e ZEROU os itens do orcamento. O corpo de um
 *   campo `json` chega de um jeito que a checagem nao pegou. Ler `e.record` (o
 *   registro que vai para o banco) e a unica fonte que fala a mesma lingua nos
 *   tres casos (array, string JSON ou bytes).
 *
 * COMO FUNCIONA: em `onRecordUpdateRequest`, `e.record` ja e o registro com os
 * dados novos. Comparo com o que esta no banco AGORA (`findRecordById`) e:
 *   - `itens` vazio e antes tinha itens -> RESTAURO os antigos (orcamento sem
 *     item e documento inutil; nao existe caso em que zerar seja a intencao);
 *   - `numero` vazio -> RESTAURO o antigo (e a identidade do documento);
 *   - `negociacao_id` vazio -> RESTAURO (solto, o orcamento some do funil);
 *   - item sem `catalog_item_id` cujo modelo bate com um item antigo ->
 *     REPONHO o vinculo + fotos + ficha, que e o que o PDF usa.
 *
 * RESTAURAR em vez de recusar: o agente costuma mandar corpo incompleto sem
 * querer. Recusar travaria o vendedor; restaurar mantem o documento integro e a
 * edicao dele (preco, quantidade, observacao) continua valendo.
 *
 * ARMADILHAS DO JSVM: logica inline; sem laco de espera; `e.next()` SEMPRE.
 */

onRecordUpdateRequest((e) => {
  try {
    const novo = e.record
    if (novo && novo.id) {
      // Estado atual no banco — a referencia do que nao pode sumir.
      let antigo = null
      try {
        antigo = $app.findRecordById('crm_propostas', novo.id)
      } catch (_) {
        antigo = null
      }

      const restauros = []

      // ── 1) NUMERO ──
      if (antigo && !novo.getString('numero') && antigo.getString('numero')) {
        novo.set('numero', antigo.getString('numero'))
        restauros.push('numero')
      }

      // ── 2) NEGOCIACAO DE ORIGEM ──
      if (antigo && !novo.getString('negociacao_id') && antigo.getString('negociacao_id')) {
        novo.set('negociacao_id', antigo.getString('negociacao_id'))
        restauros.push('negociacao_id')
      }

      // ── 3) ITENS: nunca zerar, nunca perder o vinculo do catalogo ──
      let itensNovos = []
      try {
        const txt = novo.getString('itens')
        if (txt) {
          const conv = JSON.parse(txt)
          if (Array.isArray(conv)) itensNovos = conv
        }
      } catch (_) {
        itensNovos = []
      }

      let itensAntigos = []
      if (antigo) {
        try {
          const txtA = antigo.getString('itens')
          if (txtA) {
            const convA = JSON.parse(txtA)
            if (Array.isArray(convA)) itensAntigos = convA
          }
        } catch (_) {
          itensAntigos = []
        }
      }

      if ((!itensNovos || itensNovos.length === 0) && itensAntigos.length > 0) {
        // ZERARAM os itens: restauro os antigos inteiros.
        novo.set('itens', itensAntigos)
        restauros.push('itens (restaurados ' + itensAntigos.length + ')')
      } else if (itensNovos.length > 0) {
        // Reponho `catalog_item_id` onde o modelo bate com um item antigo.
        let repostos = 0
        for (let i = 0; i < itensNovos.length; i++) {
          const it = itensNovos[i] || {}
          if (it.catalog_item_id) continue
          const alvo = String(it.descricao || '')
            .trim()
            .toUpperCase()
          if (!alvo) continue
          for (let j = 0; j < itensAntigos.length; j++) {
            const ant = itensAntigos[j] || {}
            if (!ant.catalog_item_id) continue
            if (
              String(ant.descricao || '')
                .trim()
                .toUpperCase() === alvo
            ) {
              it.catalog_item_id = ant.catalog_item_id
              // O resto do dado do catalogo tambem volta, senao o PDF perde.
              if (!it.fotos || !it.fotos.length) {
                if (Array.isArray(ant.fotos) && ant.fotos.length) it.fotos = ant.fotos
              }
              if (!it.especificacoes && ant.especificacoes) it.especificacoes = ant.especificacoes
              if (!it.descricao_completa && ant.descricao_completa) {
                it.descricao_completa = ant.descricao_completa
              }
              repostos++
              break
            }
          }
        }
        if (repostos > 0) {
          novo.set('itens', itensNovos)
          restauros.push('vinculo de catalogo (' + repostos + ')')
        }
      }

      if (restauros.length) {
        $app
          .logger()
          .warn(
            'protege orcamento: campos preservados -> ' + restauros.join(', '),
            'proposta',
            novo.id,
          )
      }
    }
  } catch (err) {
    $app.logger().warn('protege orcamento falhou', 'erro', String(err))
  }
  e.next()
}, 'crm_propostas')
