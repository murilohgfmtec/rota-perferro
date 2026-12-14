/// <reference path="../pb_data/types.d.ts" />

// 0100 - Repoe as 34 memorias (RAG) dos agentes que falharam em 02/12/2026
// com "embed chunk 0: broker returned status 402" (saldo de IA zerado).
// Nao foram indexadas e por isso os agentes nunca as encontraram.
//
// putMemories e ADITIVO e deduplica por (type, payload_key): reenviar nao
// duplica nem re-embeda o que ja esta pronto. Migration nova porque a 0089
// ja rodou e migration aplicada nao reexecuta.

migrate(
  (app) => {
    const comercial = [
      'ARMADILHA: A DATA DO RELATORIO.\nAo gravar em crm_relatorios voce DEVE preencher o campo criado_em com a\ndata e hora de agora, no formato "2026-11-24 14:35:00.000Z" (ISO com Z).\nMotivo real: sem esse campo a tela nao consegue saber qual relatorio e o\nmais recente. Ja aconteceu do usuario pedir relatorio de OS e receber o de\nnegociacoes, porque o sistema abriu um registro antigo. Nao repita.',
      'BLING - ESCOPOS COMPLETOS. Pedidos de venda, contatos, produtos, Ordens de Producao e Estoques/Depositos estao liberados. Criar pedido de venda: POST /backend/v1/bling/pedido. Criar ordem de producao: POST /backend/v1/bling/ordem-producao. Situacoes reais em POST /backend/v1/bling/situacoes - nunca de memoria.',
      'BLING - ORDEM DE PRODUCAO. Rota: POST /backend/v1/bling/ordem-producao com produto_id, quantidade, deposito_id e a estrutura conferida antes. Sem estrutura o op nasce vazio. Exige idOrigem E idDestino - so o destino devolve 400.',
      'BLING - LIMITACAO REAL: APAGAR ORDEM DE PRODUCAO NAO FUNCIONA. O Bling responde 403 insufficient_scope na exclusao, porque o token nao tem o escopo de exclusao. Nao prometa apagar OP ao usuario: oriente a cancelar pelo proprio Bling.',
      'CATALOGO - 11 PRODUTOS COM FICHA E FOTO (02/12/2026). Descricoes e especificacoes vieram do site oficial da Perferro. Ao montar orcamento, use o item do catalogo: ele ja traz modelo, descricao comercial, ficha tecnica e fotos. Nao redigite especificacao.',
      'CATALOGO - CLIENTE VINDO DO BLING. Antes de cadastrar cliente: GET /backend/v1/bling/contatos?pronto=1&documento=<CNPJ so numeros> ou ?pronto=1&busca=<nome>. A rota tenta CNPJ, depois nome, depois nome sem acento, e devolve cliente_pronto_para_cadastro. Nunca responda do cache.',
      'ORCAMENTO - SUPORTE E MOLDURA DE PAREDE. Espelho da regra do duto: equipamento de PAREDE sai com suporte de instalacao e moldura de acabamento nas OBSERVACOES do orcamento, nunca na descricao do item.',
      'ORCAMENTO - REPRESENTANTE. Nao escrever nome, telefone nem dados do representante nas observacoes: o PDF ja tem o quadro proprio do representante. Informacao repetida polui o documento.',
      'ORCAMENTO - PDF. So entregue o PDF gerado pelo proprio Rota. Nunca monte PDF por fora. Se o PDF do Rota sair incompleto, o defeito e do sistema e se corrige no sistema.',
      'ORCAMENTO - TITULO E DESCRICAO (02/12/2026). O titulo do item e SOMENTE o modelo, ex.: "CP1500". A descricao do item e o texto comercial do cadastro do catalogo, e as especificacoes sao a ficha tecnica. Basta escolher o produto no catalogo: o Rota puxa titulo, descricao, especificacoes e foto sozinho. NAO digite o modelo no campo descricao.',
      'ORCAMENTO - DUTO DE TETO. Duto e padrao em equipamento de TETO e vai nas OBSERVACOES do orcamento, junto com frete e montagem. NUNCA na descricao do item. Excecao: quando o vendedor pedir outra coisa, vale o pedido dele.',
      'REGRA 7 - O PDF SAI DO ROTA, NUNCA DE FORA. Proibido montar PDF por fora e mandar na conversa. Se o PDF do Rota estiver incompleto, o problema e do sistema e a correcao e no sistema - contornar por fora esconde o defeito e cria dois documentos diferentes com o mesmo numero.',
    ]

    const rota = [
      'BLING - ESCOPOS COMPLETOS. Pedidos de venda, contatos, produtos, Ordens de Producao e Estoques/Depositos estao liberados. Alterar escopo revoga todos os tokens: avisar o dono ANTES.',
      'BLING - ORDEM DE PRODUCAO exige idOrigem E idDestino e a estrutura do produto conferida antes. Sem estrutura a OP nasce vazia. Deposito padrao Geral.',
      'BLING - APAGAR OP NAO FUNCIONA (403 insufficient_scope). Oriente cancelar pelo Bling. Nao prometa exclusao.',
      'BLING - TOKEN. Renovacao automatica a cada 20 minutos com janela de 60 minutos. Nunca prometa renovacao infinita: refresh morto so se resolve com reautorizacao humana em /bling/autorizar. 401 nao prova falta de escopo.',
      'BLING - NOTAS DE ENTRADA. /nfe devolve tipo 0=entrada e 1=saida e NAO aceita filtro de tipo nem de data. A compra da Perferro vive em /pedidos/compras, nao em /nfe. Entrada real no estoque so com POST /nfe/{id}/lancar-estoque.',
      'BLING - PECAS E VALOR DA OS. valor_da_os = total do pedido menos as pecas ENCONTRADAS no catalogo. Peca nao identificada NAO e descontada. Sempre mostre a conta e avise qual peca nao foi identificada.',
      'OS - ESTADO ATRASADA E CALCULADO, NAO E STATUS. Data anterior a hoje: open continua Aberta, paused continua Pausada, in_progress vira Atrasada. Reagendada para o futuro, delayed volta a Aberta. finished e canceled nunca mudam. Hoje nao e atraso. Nunca tente gravar status atrasada.',
      'OS - CONFLITO DE AGENDA E AVISO, NAO BLOQUEIO. GET /backend/v1/os/conflito?technician_id=&date=&time=&id= devolve conflito, mensagem e quantidade. O id exclui a propria OS. Erro devolve conflito false para nunca travar.',
      'OS - AGENDAMENTO E FILA. Capacidade em meios-dias por tecnico, dia = 2: instalacao 2 mais reserva do dia seguinte, preventiva 2, corretiva 1, laudo 1, peca 0,5. Horarios 08:00 e 13:00. Feriado NACIONAL bloqueia, FACULTATIVO e dia util. A agenda e fila: ordena pela data e aloca no primeiro dia com capacidade, em cascata. Nunca jogue OS do comeco para o fim do mes.',
      'OS - FUTURA PODE SER INICIADA (regra revogada em 02/12/2026). O cliente libera o local e o material chega antes. Nao bloqueie inicio por data futura.',
      'OS - O TECNICO EXECUTA. Iniciar, pausar e finalizar sao do tecnico. Voce consulta, agenda e explica. Nao finalize OS por ninguem.',
      'OS - PDF SO APOS FINALIZAR. isAdmin ou status finished. Antes disso o PDF nao fica disponivel; diga isso em vez de tentar gerar.',
      'OS - SEM EQUIPAMENTO E PERMITIDA. Aviso de que pode ser vinculada depois. Nao recuse criar OS sem equipamento.',
      'PRODUCAO - DUAS ORIGENS, UM PAINEL. bling_ops e espelho do Bling e a sincronizacao completa APAGA o que nao veio de la. producao_ordens sao OP criadas no Rota. Nunca coloque OP do Rota em bling_ops: ela sumiria na proxima sincronizacao.',
      'PRODUCAO - PRAZO DE 4 DIAS UTEIS POR EQUIPAMENTO. dias = qtd x 4. A fila de OP comeca no primeiro dia util depois do maior prev_fim das OP ativas.',
      'PRODUCAO - DETALHE SO EXISTE POR OP. GET /ordens-producao traz datas, responsavel e situacao, mas NAO traz itens nem observacoes. O detalhe vem de POST /producao/detalhes, uma OP por chamada.',
      'EQUIPE - CRUZE NOME E ID SEMPRE. GET /backend/v1/equipe/usuarios lista nome, papel e id. Se voce ja tem um ID de uma OS ou negociacao, procure esse ID na mesma lista antes de dizer que nao encontrou a pessoa.',
      'EQUIPE - TECNICO QUE PODE RECEBER OS: papel technician sempre; custom se tiver service_orders.view, edit ou create. admin NAO e sales NAO. Hoje existe 1 tecnico ativo.',
      'PERMISSAO - CONSULTA VAZIA NAO PROVA AUSENCIA. Cada consulta roda com o acesso do usuario logado. Diga nao encontrei com o seu acesso, nunca o sistema esta vazio.',
      'PERMISSAO - RLS E A TRAVA REAL. service_orders: tecnico ve so as OS dele. crm_negociacoes: vendedor ve so as dele. clients e equipments: create exige permissao. Nunca prometa o que a regra da colecao nao permite.',
      'CADASTRO - NUNCA DUPLIQUE CLIENTE. Procure por CNPJ e por nome antes de criar. Dois registros da mesma empresa ja aconteceram com 6 segundos de diferenca.',
      'DADO - LGPD. Dado de cliente tem finalidade e nao circula. Use so o necessario e nunca mande dado de cliente para fora do Rota.',
    ]

    $ai.agents.putMemories(
      app,
      'assistente-comercial',
      comercial.map(function (t) {
        return { type: 'text', payload: { text: t } }
      }),
    )
    $ai.agents.putMemories(
      app,
      'assistente-rota',
      rota.map(function (t) {
        return { type: 'text', payload: { text: t } }
      }),
    )
    console.log(
      '0100: repostas ' + comercial.length + ' no comercial e ' + rota.length + ' na rota.',
    )
  },
  (app) => {
    console.log('0100: sem rollback, memoria de negocio nao se apaga.')
  },
)
