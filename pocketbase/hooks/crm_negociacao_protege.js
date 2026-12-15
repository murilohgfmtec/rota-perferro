/// <reference path="../pb_data/types.d.ts" />

/**
 * NEGOCIACAO EDITAVEL DEPOIS DE "ORÇAMENTO ENVIADO" — SEM PERDER O ESSENCIAL
 * (15/12/2026).
 *
 * PEDIDO DO DONO: "Quero também que o assistente possa alterar informações do
 * orçamento e da negociação depois da negociação mudar para orçamento enviado."
 *
 * O agente JA tem `update` em `crm_negociacoes`. O que faltava era ele SABER
 * que pode — e o que nao pode apagar no caminho.
 *
 * O RISCO: escrita parcial. Uma ferramenta de colecao manda so os campos que
 * quer mudar, e um corpo mal montado pode zerar titulo ou cliente — e a
 * negociacao vira um cartao sem nome no funil.
 *
 * REGRA DESTE HOOK: `titulo` e `client_id` nao podem ser apagados numa edicao.
 * Todo o resto (valor, descricao, contato, previsao, revendedor, tipo_servico,
 * responsavel) e livre — e justamente o que o dono quer poder ajustar.
 *
 * ARMADILHAS DO JSVM: logica inline; sem laco de espera; `e.next()` SEMPRE.
 */

onRecordUpdateRequest((e) => {
  try {
    let body = {}
    try {
      body = e.requestInfo().body || {}
    } catch (_) {
      body = {}
    }

    const exigencias = [
      { campo: 'titulo', rotulo: 'o título da negociação' },
      { campo: 'client_id', rotulo: 'o cliente da negociação' },
    ]

    for (let i = 0; i < exigencias.length; i++) {
      const ex = exigencias[i]
      if (!Object.prototype.hasOwnProperty.call(body, ex.campo)) continue

      const valor = body[ex.campo]
      let vazio = false
      if (valor === null || valor === undefined || valor === '') vazio = true
      if (typeof valor === 'string' && valor.trim() === '') vazio = true

      if (vazio) {
        return e.json(400, {
          error:
            'Não posso apagar ' +
            ex.rotulo +
            ' de uma negociação que já existe. Mande o valor novo; se a negociação ' +
            'não deve mais existir, avise o dono — exclusão só o administrador faz.',
          campo: ex.campo,
        })
      }
    }
  } catch (err) {
    $app.logger().warn('protege negociacao falhou', 'erro', String(err))
  }
  e.next()
}, 'crm_negociacoes')
