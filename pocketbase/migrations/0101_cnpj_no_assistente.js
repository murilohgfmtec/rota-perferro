/// <reference path="../pb_data/types.d.ts" />

// 0101 - O assistente passa a usar a consulta de CNPJ na conversa.
//
// PROBLEMA (relatado pelo dono em 14/12/2026):
//   "Ao passar apenas o CNPJ de um cliente para o assistente e pedir para gerar
//    o orçamento, como o cliente não estava cadastrado ele deveria ter usado a
//    API de pesquisa de CNPJ para cadastrar e criar a negociação e o orçamento,
//    mas o assistente não soube criar por falta de dados do cliente."
//
// CAUSA (medida, não suposta): as ferramentas de um agente do Skip são SOMENTE
// coleções do banco. Ele NÃO executa rota HTTP. A busca de CNPJ é a rota
// `/backend/v1/cnpj/{cnpj}` — o agente não tinha como chamá-la e o prompt, que
// mandava cadastrar o cliente "com o que o usuário informou", pedia o
// impossível: o usuário informou um número, e o nome é o único campo
// obrigatório do cadastro de cliente.
//
// CORREÇÃO: o hook `assistente.js` agora consulta a Receita (BrasilAPI →
// CNPJ.ws), o Rota e o Bling ANTES da conversa, e entrega o resultado dentro da
// mensagem. Aqui eu só ensino o agente a LER esse bloco — sem isso ele recebe o
// dado e não sabe que foi o sistema que buscou.
//
// putMemories é ADITIVO e deduplica por (type, payload_key). Migration nova
// porque migration aplicada não reexecuta.

migrate(
  (app) => {
    const comercial = [
      'CNPJ — O SISTEMA JA CONSULTOU ANTES DE VOCE RESPONDER (14/12/2026). ' +
        'Quando a mensagem do usuario tiver CNPJ, ela chega acompanhada de um bloco ' +
        'comecando com [CONSULTA DE CNPJ FEITA PELO SISTEMA AGORA]. Esse bloco NAO e ' +
        'o usuario falando: e dado oficial que o servidor buscou na Receita por voce. ' +
        'Leia antes de responder e NUNCA diga que faltam dados do cliente quando o ' +
        'bloco estiver ali.',

      'CNPJ — O QUE FAZER COM O BLOCO, na ordem: (1) leia razao social, telefone, ' +
        'endereco, cidade e CEP; (2) se o bloco disser que o cliente JA EXISTE NO ROTA, ' +
        'nao cadastre de novo — use aquele id; (3) se NAO existir, mostre o que foi ' +
        'encontrado em uma linha e pergunte "uso estes dados?"; (4) espere o sim; ' +
        '(5) so entao cadastre o cliente; (6) siga para a negociacao e o orcamento.',

      'CNPJ — NUNCA PECA O NOME AO USUARIO COMO PRIMEIRA REACAO. O nome esta no bloco ' +
        '(razao social ou fantasia). Pedir o nome quando a Receita ja devolveu e o erro ' +
        'que travou a tarefa em 14/12/2026. So pergunte se o bloco disser que a consulta ' +
        'nao retornou dados.',

      'CNPJ — E-MAIL E O UNICO CAMPO QUE COSTUMA FALTAR. A Receita nao obriga e-mail, ' +
        'entao ele vem vazio com frequencia. Nesse caso pergunte o e-mail ou siga sem ' +
        'ele: orcamento nao exige e-mail. NUNCA invente e-mail.',

      'CNPJ — O QUE NAO FAZER: nao diga que nao tem como consultar CNPJ (o sistema ja ' +
        'consultou); nao invente dado de empresa; nao cadastre cliente antes da ' +
        'confirmacao do usuario; nao crie cliente duplicado quando o bloco avisar que ' +
        'ele ja existe.',

      'CNPJ — SE O BLOCO NAO VIER e a mensagem citar CNPJ com erro de digitacao, o ' +
        'digito verificador nao confere e o sistema nao consultou. Peca para conferir o ' +
        'numero. Nao tente adivinhar o CNPJ correto.',
    ]

    const rota = [
      'CNPJ — O SISTEMA CONSULTA POR VOCE (14/12/2026). Mensagem com CNPJ chega ' +
        'acompanhada de um bloco [CONSULTA DE CNPJ FEITA PELO SISTEMA AGORA] com os ' +
        'dados da Receita, se o cliente ja existe no Rota e se existe no Bling. E dado ' +
        'oficial, nao fala do usuario: leia antes de responder. Nao diga que faltam ' +
        'dados quando o bloco estiver ali.',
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
      '0101: ' + comercial.length + ' regras de CNPJ no comercial e ' + rota.length + ' na rota.',
    )
  },
  (app) => {
    console.log('0101: sem rollback, memoria de negocio nao se apaga.')
  },
)
