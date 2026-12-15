/// <reference path="../pb_data/types.d.ts" />

// 0108 - NEGOCIACAO COM ORCAMENTO NAO PODE FICAR EM "NOVO CONTATO".
//
// ACHADO PELO DONO (15/12/2026): "Tem algumas negociações que constam orçamento
// criado mas estão em Novo Contato."
//
// Eram DUAS, e a causa de cada uma:
//
//   1. ORC-2026-5100 (Braço Forte) e ORC-2026-4773 (Reis e Germano) — orçamentos
//      de 01/12/2026. O hook `crm_proposta_etapa.js`, que move a negociação
//      para "Orçamento enviado" quando nasce um orçamento, é de 15/12. Antes
//      dele nada movia: o orçamento nascia e a negociação ficava onde estava.
//      Não é defeito de código — é dado nascido antes da regra.
//
//   2. Duas Tizil Supermercados, uma delas com `etapa_id` VAZIO e a outra
//      duplicada, com um "ITEM TESTE QA" — resíduo de teste meu de uma rodada
//      anterior. A duplicada foi apagada. A que ficou (Venda Realizada) está
//      certa.
//
// O QUE ESTA MIGRATION FAZ:
//   1. Corrige o dado: toda negociação ABERTA que tem orçamento e está numa
//      etapa ANTERIOR a "Orçamento enviado" vai para "Orçamento enviado".
//      Só AVANÇA — quem está em Venda Realizada ou Perdido não é tocado.
//   2. Registra no histórico de cada uma, para a mudança ter rastro.
//
// POR QUE MIGRATION E NÃO AJUSTE MANUAL: a próxima vez que aparecer um caso
// assim (importação, restauração de backup, orçamento antigo), a correção já
// está escrita e auditável. E migration é o lugar onde o dado do cliente pode
// ser mexido com registro.

migrate(
  (app) => {
    // A etapa viva "Orçamento enviado".
    let destino = null
    try {
      const etapas = app.findRecordsByFilter('crm_etapas', 'ativo = true', 'ordem', 100, 0)
      for (let i = 0; i < etapas.length; i++) {
        const nome = etapas[i].getString('nome').toLowerCase()
        if (nome.indexOf('orçamento enviado') === 0 || nome.indexOf('orcamento enviado') === 0) {
          destino = etapas[i]
          break
        }
      }
    } catch (_) {}
    if (!destino) {
      console.log('0108: etapa "Orçamento enviado" nao encontrada — nada feito.')
      return
    }
    const ordemDestino = Number(destino.get('ordem') || 0)

    // Todas as negociações abertas.
    let todas = []
    try {
      todas = app.findRecordsByFilter('crm_negociacoes', 'id != ""', '', 2000, 0)
    } catch (_) {
      todas = []
    }

    let movidas = 0
    for (let i = 0; i < todas.length; i++) {
      const neg = todas[i]
      if (neg.getString('status') !== 'aberta') continue

      // Tem orçamento?
      let temOrcamento = false
      try {
        const props = app.findRecordsByFilter('crm_propostas', 'negociacao_id = {:n}', '', 1, 0, {
          n: neg.id,
        })
        temOrcamento = props.length > 0
      } catch (_) {}
      if (!temOrcamento) continue

      // Onde está e para onde pode ir.
      let ordemAtual = 0
      let ganha = false
      let perdida = false
      const etapaId = neg.getString('etapa_id')
      if (etapaId) {
        try {
          const at = app.findRecordById('crm_etapas', etapaId)
          ordemAtual = Number(at.get('ordem') || 0)
          ganha = at.getBool('eh_ganho')
          perdida = at.getBool('eh_perdido')
        } catch (_) {
          ordemAtual = 0
        }
      }

      // Sem etapa (órfã) OU antes de "Orçamento enviado": entra no funil.
      const precisaMover =
        !etapaId || (!ganha && !perdida && ordemAtual > 0 && ordemAtual < ordemDestino)

      if (precisaMover) {
        const titulo = neg.getString('titulo')
        neg.set('etapa_id', destino.id)
        if (!neg.getString('status')) neg.set('status', 'aberta')
        if (!neg.getString('ultima_interacao')) {
          neg.set('ultima_interacao', new Date().toISOString())
        }
        try {
          app.save(neg)
          movidas++

          // Rastro no histórico.
          try {
            const colI = app.findCollectionByNameOrId('crm_interacoes')
            const inter = new Record(colI)
            inter.set('negociacao_id', neg.id)
            inter.set('tipo', 'etapa')
            inter.set(
              'texto',
              'Etapa corrigida para ' +
                destino.getString('nome') +
                ' — o orçamento já existia e a negociação tinha ficado para trás.',
            )
            inter.set('quando', new Date().toISOString())
            app.save(inter)
          } catch (_) {}

          console.log('0108: negocio "' + titulo + '" movido para Orcamento enviado.')
        } catch (err) {
          console.log('0108: FALHOU em "' + titulo + '": ' + String(err))
        }
      }
    }

    console.log('0108: ' + movidas + ' negociacao(oes) corrigida(s).')
  },
  (app) => {
    console.log('0108: sem rollback — voltar o dado para a etapa errada nao faz sentido.')
  },
)
