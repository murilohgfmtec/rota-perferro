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
 * (está em "Venda Realizada", por exemplo), ela NÃO é trazida de volta. Se
 * estiver em "Perdido", também não é mexida. Mesma regra de
 * `hooks/crm_fluxo.js`, que faz isso quando a tela usa a rota.
 *
 * Cria também o registro em `crm_interacoes`, como a rota faz: o histórico é o
 * que conta a história da venda depois.
 *
 * ARMADILHAS DO JSVM: lógica inline; `-id` como sort; sem laço de espera;
 * `e.next()` SEMPRE.
 */

onRecordAfterCreateSuccess((e) => {
  try {
    const prop = e.record
    const negociacaoId = prop.getString('negociacao_id')
    if (!negociacaoId) return

    let neg = null
    try {
      neg = $app.findRecordById('crm_negociacoes', negociacaoId)
    } catch (_) {
      return
    }
    if (!neg) return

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

    // Etapa de destino: a ativa que se chama "Orçamento enviado".
    let destino = null
    try {
      const achadas = $app.findRecordsByFilter('crm_etapas', 'ativo = true', 'ordem', 100, 0)
      for (let i = 0; i < achadas.length; i++) {
        const nome = achadas[i].getString('nome').toLowerCase()
        if (nome.indexOf('orçamento enviado') === 0 || nome.indexOf('orcamento enviado') === 0) {
          destino = achadas[i]
          break
        }
      }
    } catch (_) {}

    if (!destino) return
    if (ganha || perdida) return
    // Só AVANÇA: já está na etapa de destino ou passou dela? não mexe.
    if (ordemAtual <= Number(destino.get('ordem') || 0)) return

    neg.set('etapa_id', destino.id)
    neg.set('proposta_id', prop.id)
    const numero = prop.getString('numero')
    if (numero) neg.set('proposta_numero', numero)
    $app.save(neg)

    // Histórico da movimentação.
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
      if (e.auth && e.auth.id) {
        inter.set('autor_id', e.auth.id)
        const nomeAutor = e.auth.getString('name') || e.auth.email() || ''
        if (nomeAutor) inter.set('autor_nome', nomeAutor)
      }
      $app.save(inter)
    } catch (_) {}

    $app
      .logger()
      .info(
        'saneia proposta: negociacao movida para ' + destino.getString('nome'),
        'negociacao',
        neg.id,
      )
  } catch (err) {
    $app.logger().warn('saneia proposta (etapa) falhou', 'erro', String(err))
  }
  e.next()
}, 'crm_propostas')
