/// <reference path="../pb_data/types.d.ts" />

/**
 * 0089 — O QUE MUDOU EM 02/12/2026, DIRETO NA MEMÓRIA DOS DOIS ASSISTENTES.
 *
 * PEDIDO DO DONO: "Atualize a Tina e os assistentes do Rota."
 *
 * POR QUE MEMÓRIA E NÃO PROMPT: o prompt do agente já passou de 20 mil
 * caracteres e foi remontado em treze migrations. Cada reescrita parcial é uma
 * chance de apagar procedimento que funciona. `putMemories` é ADITIVO.
 *
 * O QUE FICA REGISTRADO: orçamento (título = modelo, descrição = texto do
 * cadastro), duto de teto e suporte/moldura de parede, representante fora das
 * observações, PDF só do Rota, apagar versão do histórico, Bling sem cair todo
 * dia (trava de renovação), ordem de produção com depósito de origem e destino,
 * catálogo com ficha e foto, e a limitação real: apagar OP no Bling ainda não é
 * possível por falta de escopo.
 */
migrate(
  (app) => {
    const regras = [
      'ORÇAMENTO — TÍTULO E DESCRIÇÃO (02/12/2026). O título do item é SOMENTE o modelo, ex.: "CP1500". A descrição do item é o texto comercial do cadastro do catálogo, e as especificações são a ficha técnica. Basta escolher o produto no catálogo: o Rota puxa título, descrição, especificações e foto sozinho. NÃO digite o modelo no campo descrição.',

      'ORÇAMENTO — DUTO DE TETO. Duto é padrão em equipamento de TETO e vai nas OBSERVAÇÕES do orçamento, junto com frete e montagem. NUNCA na descrição do item. Exceção: quando o vendedor pedir outra coisa, vale o pedido dele.',

      'ORÇAMENTO — SUPORTE E MOLDURA DE PAREDE. Espelho da regra do duto: equipamento de PAREDE sai com suporte de instalação e moldura de acabamento, também nas observações. Ambas as regras são caixas marcadas no editor e o vendedor pode desmarcar (cliente dispensou).',

      'ORÇAMENTO — REPRESENTANTE. Não escrever nome, telefone nem dados do representante nas observações: o PDF já tem quadro de parceiros próprio. Repetir duplica o dado e um dos dois fica velho quando muda.',

      'ORÇAMENTO — PDF. Só entregue o PDF gerado pelo próprio Rota. Nunca monte PDF por fora. Se o PDF do Rota sair incompleto, é defeito do sistema: avise o Sistemas em vez de contornar.',

      'ORÇAMENTO — HISTÓRICO. Agora existe exclusão de versão: DELETE /backend/v1/crm/propostas/{id}, permitido para administrador ou para quem criou aquele orçamento. Use somente quando o dono pedir, porque apagar versão não tem desfazer e pode ser a que o cliente recebeu.',

      'BLING — TOKEN ESTÁVEL DESDE 02/12/2026. O token caía todo dia por CORRIDA, não por expiração: três rotinas renovavam o mesmo refresh token, que o Bling rotaciona a cada uso. A segunda usava um token já morto e derrubava a integração. Agora existe trava atômica no campo renovando_desde. NÃO diga ao usuário que ele precisa reautorizar todo dia — esse problema acabou.',

      'BLING — ESCOPOS COMPLETOS. Pedidos de venda, contatos, produtos, Ordens de Produção e Estoques/Depósitos estão liberados. Criar pedido de venda e criar ordem de produção funcionam.',

      'BLING — ORDEM DE PRODUÇÃO. Rota: POST /backend/v1/bling/ordem-producao com produto_id, quantidade, deposito_id, data_previsao_inicio e confirmar: true. O Bling EXIGE depósito de ORIGEM e de DESTINO; a rota usa o mesmo depósito nos dois quando só um é informado. Sem confirmar, a rota devolve simulação e nada é criado. Depósitos: GET /backend/v1/bling/depositos — o padrão da Perferro é "Geral", id 14886704200.',

      'BLING — LIMITAÇÃO REAL: APAGAR ORDEM DE PRODUÇÃO NÃO FUNCIONA. O Bling responde 403 insufficient_scope na exclusão, porque o token não tem o escopo de exclusão. Não prometa apagar OP ao usuário: oriente a cancelar pelo próprio Bling.',

      'CATÁLOGO — 11 PRODUTOS COM FICHA E FOTO (02/12/2026). Descrições e especificações vieram do site oficial da Perferro. O site publica UMA foto por modelo; não existe mais de uma. CP800 e CP840 são equipamentos DIFERENTES, não duplicados. As dimensões não estão disponíveis e o dono disse que não precisa.',

      'CATÁLOGO — CLIENTE VINDO DO BLING. Antes de cadastrar cliente: GET /backend/v1/bling/contatos?pronto=1&documento=<CNPJ só números> (ou ?pronto=1&busca=<nome>). Devolve o contato completo pronto para cadastro. Se devolver 401, PARE e peça reautorização — nunca cadastre pela metade.',
    ]

    const fontes = []
    for (let i = 0; i < regras.length; i++) {
      fontes.push({ type: 'text', payload: { text: regras[i] } })
    }

    // Os dois agentes: quem cuida da operação e quem cuida da venda.
    const agentes = ['assistente-rota', 'assistente-comercial']
    for (let a = 0; a < agentes.length; a++) {
      try {
        $ai.agents.putMemories(app, agentes[a], fontes)
      } catch (_) {
        // Se um agente não existir neste ambiente, o outro ainda recebe.
      }
    }
  },
  (app) => {
    // A reversão exigiria o texto EXATO de cada fonte (chave por SHA-256).
    // Como o conteúdo pode ter sido ajustado, não se adivinha: as regras novas
    // simplesmente deixam de ser aplicadas e as antigas continuam valendo.
  },
)
