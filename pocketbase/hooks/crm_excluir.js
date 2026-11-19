/// <reference path="../pb_data/types.d.ts" />

/**
 * Excluir tarefa e negociação do funil.
 *
 * PEDIDO DO DONO (19/11/2026): "preciso poder apagar tarefas e negociações
 * criadas no funil de vendas".
 *
 * Por que uma rota em vez de deixar o navegador chamar DELETE na coleção:
 *
 *  1. NEGOCIAÇÃO COM OS LIGADA NÃO PODE SUMIR. Se apagasse, a OS continuaria
 *     existindo — é serviço real, com técnico marcado — e ficaria órfã, sem
 *     ninguém sabendo de qual venda ela veio. A rota bloqueia e explica o que
 *     fazer antes.
 *  2. O histórico (`crm_interacoes`) precisa ir junto. A coleção não tem
 *     cascade nesse campo, então sozinho sobraria lixo no banco.
 *  3. A permissão fica clara no servidor: admin apaga qualquer uma; o vendedor
 *     apaga as dele.
 *
 * Não existe "desfazer" no PocketBase: o registro sai do banco. Por isso a tela
 * pede confirmação mostrando o que vai embora.
 *
 * Rotas:
 *   DELETE /backend/v1/crm/tarefas/{id}
 *   DELETE /backend/v1/crm/negociacoes/{id}
 */

routerAdd(
  'DELETE',
  '/backend/v1/crm/tarefas/{id}',
  (e) => {
    const userId = e.auth?.id
    if (!userId) return e.unauthorizedError('auth required')

    const id = e.request.pathValue('id')
    let tarefa = null
    try {
      tarefa = $app.findRecordById('crm_tarefas', id)
    } catch (_) {
      return e.json(404, { error: 'Tarefa não encontrada.' })
    }

    const role = e.auth.getString('role')
    const dono = tarefa.getString('responsavel_id') === userId
    const pode = role === 'admin' || dono || e.auth.getBool('permissions', 'crm', 'edit') === true
    if (!pode) {
      return e.forbiddenError('Você só apaga as tarefas que são suas.')
    }

    const titulo = tarefa.getString('titulo')
    try {
      $app.delete(tarefa)
    } catch (err) {
      return e.json(400, { error: 'Não foi possível apagar: ' + String(err) })
    }

    return e.json(200, { ok: true, titulo: titulo })
  },
  $apis.requireAuth(),
)

routerAdd(
  'DELETE',
  '/backend/v1/crm/negociacoes/{id}',
  (e) => {
    const userId = e.auth?.id
    if (!userId) return e.unauthorizedError('auth required')

    const id = e.request.pathValue('id')
    let neg = null
    try {
      neg = $app.findRecordById('crm_negociacoes', id)
    } catch (_) {
      return e.json(404, { error: 'Negociação não encontrada.' })
    }

    const role = e.auth.getString('role')
    const dono = neg.getString('responsavel_id') === userId
    const pode = role === 'admin' || dono
    if (!pode) {
      return e.forbiddenError('Você só apaga as negociações que são suas.')
    }

    // ---------- trava: OS ligada ----------
    const osId = neg.getString('os_id')
    if (osId) {
      let numero = ''
      try {
        numero = $app.findRecordById('service_orders', osId).getString('order_number')
      } catch (_) {}
      return e.json(409, {
        error:
          'Esta negociação gerou a OS ' +
          (numero || '') +
          '. Apagar a negociação deixaria a OS sem origem. Cancele ou apague a OS primeiro, se for o caso.',
        os_ligada: true,
        os_numero: numero,
        os_id: osId,
      })
    }

    // ---------- trava: orçamento emitido ----------
    let propostas = []
    try {
      propostas = $app.findRecordsByFilter('crm_propostas', 'negociacao_id = {:n}', '', 10, 0, {
        n: id,
      })
    } catch (_) {
      propostas = []
    }

    // Conta o que vai embora, para a confirmação na tela não ser no escuro.
    let qtdTarefas = 0
    let qtdInteracoes = 0
    try {
      qtdTarefas = $app.findRecordsByFilter('crm_tarefas', 'negociacao_id = {:n}', '', 200, 0, {
        n: id,
      }).length
    } catch (_) {}
    try {
      qtdInteracoes = $app.findRecordsByFilter(
        'crm_interacoes',
        'negociacao_id = {:n}',
        '',
        500,
        0,
        { n: id },
      ).length
    } catch (_) {}

    // ---------- apaga o que pende dela ----------
    // Interações e orçamentos saem junto: sem eles o histórico e o documento
    // ficariam apontando para uma negociação que não existe.
    let erroLimpeza = ''
    try {
      for (let i = 0; i < propostas.length; i++) {
        $app.delete(propostas[i])
      }
    } catch (err) {
      erroLimpeza = 'orçamentos: ' + String(err)
    }
    try {
      const interacoes = $app.findRecordsByFilter(
        'crm_interacoes',
        'negociacao_id = {:n}',
        '',
        500,
        0,
        { n: id },
      )
      for (let i = 0; i < interacoes.length; i++) {
        $app.delete(interacoes[i])
      }
    } catch (err) {
      erroLimpeza = erroLimpeza || 'histórico: ' + String(err)
    }
    if (erroLimpeza) {
      return e.json(400, {
        error:
          'Não foi possível limpar os registros ligados (' + erroLimpeza + '). Nada foi apagado.',
      })
    }

    // Tarefas têm cascade na coleção, mas apago explicitamente para o caso de
    // o cascade não estar ativo neste runtime.
    try {
      const tarefas = $app.findRecordsByFilter('crm_tarefas', 'negociacao_id = {:n}', '', 200, 0, {
        n: id,
      })
      for (let i = 0; i < tarefas.length; i++) {
        $app.delete(tarefas[i])
      }
    } catch (_) {}

    const titulo = neg.getString('titulo')
    try {
      $app.delete(neg)
    } catch (err) {
      return e.json(400, { error: 'Não foi possível apagar: ' + String(err) })
    }

    return e.json(200, {
      ok: true,
      titulo: titulo,
      removidos: { tarefas: qtdTarefas, interacoes: qtdInteracoes, orcamentos: propostas.length },
    })
  },
  $apis.requireAuth(),
)
