/// <reference path="../pb_data/types.d.ts" />

// Confirma somente o estado já persistido da venda. Não chama o Bling.
routerAdd(
  'GET',
  '/backend/v1/crm/negociacoes/{id}/confirmacao',
  (e) => {
    const auth = e.auth
    if (!auth?.id) return e.unauthorizedError('Sessão necessária.')
    const id = e.request.pathValue('id')
    const [neg] = e.app.findRecordsByFilter('crm_negociacoes', 'id = {:id}', '', 1, 0, { id })
    if (!neg) return e.notFoundError('Negociação não encontrada.')
    if (auth.getString('role') !== 'admin') {
      const empresas = auth.getStringSlice('empresas')
      const permissoes = JSON.parse(auth.getString('permissions') || 'null')
      if ((empresas.length && !empresas.includes(neg.getString('empresa_id'))) ||
          (neg.getString('responsavel_id') !== auth.id && permissoes?.crm?.edit !== true)) {
        return e.forbiddenError('Sem permissão para confirmar esta venda.')
      }
    }
    // CRM inline: estadoPedidoBling
    function estadoPedidoBling(app, neg) {
      const numero = neg.getString('pedido_bling')
      const erro = neg.getString('pedido_bling_erro')
      if (numero) return { numero, erro: '', status: 'criado' }
      try {
        const envio = consultarEnvioBling(app, neg.id)
        if (envio) {
          const confirmado = envio.getString('bling_numero')
          if (confirmado) return { numero: confirmado, erro: '', status: 'criado' }
          const status = envio.getString('status')
          if (status === 'enviando' && Date.now() - Date.parse(envio.getString('criado_em')) < 120000) {
            return { numero: '', erro: '', status: 'envio' }
          }
          const indefinido = 'Confira a conta original do Bling pela referência ' + envio.getString('referencia') + ' antes de reenviar.'
          return { numero: '', erro: envio.getString('erro') || indefinido, status: status === 'erro' ? 'erro' : 'indeterminado' }
        }
      } catch (_) {}
      return { numero: '', erro, status: erro ? 'erro' : 'aguardando' }
    }

    function consultarEnvioBling(app, negociacaoId) {
      const [registro] = app.findRecordsByFilter(
        'bling_escritas', 'chave_envio_crm = {:chave}', '', 1, 0, { chave: chaveEnvioBling(negociacaoId) },
      )
      return registro || null
    }

    function chaveEnvioBling(negociacaoId) {
      return 'crm:venda:' + negociacaoId
    }
    // Fim CRM inline
    const status = neg.getString('status')
    const pedido = status === 'ganha' ? estadoPedidoBling(e.app, neg) : null
    return e.json(200, {
      id: neg.id,
      etapa_id: neg.getString('etapa_id'),
      status,
      fluxo_confirmado: !!neg.getString('fluxo_em'),
      pedido_bling: pedido?.numero || '',
      pedido_estado: pedido?.numero ? 'aberto' :
        ['erro', 'indeterminado'].includes(pedido?.status) ? 'atencao' : 'pendente',
    })
  },
  $apis.requireAuth(),
)
