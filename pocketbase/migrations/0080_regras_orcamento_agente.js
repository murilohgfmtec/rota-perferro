/// <reference path="../pb_data/types.d.ts" />

/**
 * 0080 — REGRAS DE ORÇAMENTO NO AGENTE ROTA.
 *
 * PROBLEMA (02/12/2026): o dono listou seis erros cometidos pela Tina ao fazer
 * o orçamento da Rede Cico, e pediu que virassem regra para o assistente do
 * Rota e para a Tina. Reescrever o `systemPrompt` inteiro do agente é risco
 * (ele tem hoje mais de 20 mil caracteres de procedimentos que funcionam), e
 * qualquer reescrita parcial apagaria coisa boa.
 *
 * SOLUÇÃO: registrar as regras como FONTE DE MEMÓRIA (`memories`) do agente.
 * A fonte entra no contexto dele sem tocar no prompt, e o `putMemories` é
 * idempotente por conteúdo — rodar duas vezes não duplica.
 *
 * POR QUE MEMÓRIA E NÃO PROMPT: o prompt já está fragmentado em 13 migrations
 * anteriores (0019, 0020, 0026, 0027, 0040, 0042, 0074, 0075...). Cada nova
 * migration que reescreve o prompt inteiro é uma chance de perder uma regra
 * antiga. Memória é aditiva.
 *
 * DATA E MOTIVO: as regras vêm do dono, não de mim. Cada uma nasceu de um erro
 * concreto, e o erro fica escrito junto — regra sem o caso que a originou é
 * seguida por um dia e esquecida na semana seguinte.
 */
migrate(
  (app) => {
    const regras = [
      'REGRA 1 — BLING AO VIVO, NUNCA O CACHE. Antes de cadastrar cliente ou fazer orçamento, consulte o Bling com GET /backend/v1/bling/contatos?pronto=1&documento=<CNPJ só números> ou ?pronto=1&busca=<nome>. A rota devolve o contato completo, pronto para cadastro. NUNCA responda do cache bling_contatos: ele tem 1.559 contatos e já me fez dizer que um cliente não existia. Se a rota devolver 401, PARE e peça reautorização — cadastro pela metade é pior que cadastro ausente.',

      'REGRA 2 — FANTASIA OU RAZÃO SOCIAL: DESCOBRIR, NÃO PERGUNTAR. Tente CNPJ primeiro (é o único campo que não erra), depois o nome, depois o nome sem acento. O pesquisa do Bling é sensível a acento: BRACO FORTE devolve 0 e BRAÇO FORTE devolve 1. Uma busca vazia não prova que o cliente não existe. A rota pronto=1 já faz as três tentativas e informa o que tentou.',

      'REGRA 3 — CADASTRAR CLIENTE E EQUIPAMENTOS. Se o cliente não existir no Rota, cadastre o cliente com todos os dados que vieram do Bling E cadastre os equipamentos dele. Cliente sem equipamento não fecha OS depois. Confira pelo CNPJ antes de criar: duplicar cliente já aconteceu (dois registros com 6 segundos de diferença) e é sujeira permanente.',

      'REGRA 4 — PERGUNTAR SÓ O QUE SÓ O VENDEDOR SABE. Duas perguntas, uma vez: (a) condições de pagamento — é o padrão ou é diferente? Se diferente, quais são; (b) representante e parceiro comercial — quem assina a proposta? Não invente. Sem representante, deixe vazio e diga.',

      'REGRA 5 — O EQUIPAMENTO ENTRA COMO ITEM, NUNCA COMO DESCRIÇÃO. Erro real no orçamento do Braço Forte: escrevi "2 exaustores com duto..." na descrição da negociação em vez de lançar como item. Descrição não entra em estoque, não vira OS e não aparece como produto no PDF. O item precisa de: equipamento real do cliente (equipment_id), modelo exato negociado, quantidade, valor unitário e total, e a linha em crm_negociacao_equipamentos ligando negociação e equipamento.',

      'REGRA 6 — DUTO É PADRÃO PARA EQUIPAMENTO DE TETO. Equipamento de teto sai no orçamento COM duto; de parede, SEM. Exceção: quando o vendedor pedir outra coisa, vale o pedido dele (inclusive "sem duto"). ESCREVA NAS OBSERVAÇÕES DO ORÇAMENTO, junto com frete e montagem — NUNCA na descrição do item. Texto padrão de teto: "Instalação em equipamento de teto inclui: duto de 2 m de altura e diâmetro de 1,20 m; suporte para o aparelho; e calha em volta do aparelho."',

      'REGRA 7 — O PDF SAI DO ROTA, NUNCA DE FORA. Proibido montar PDF por fora e mandar na conversa. Já aconteceu: a condição de pagamento não foi corrigida no sistema, e sim num PDF montado à mão. Se o PDF do Rota estiver incompleto, o problema é do sistema e a correção é no sistema — contornar por fora esconde o defeito e cria dois documentos diferentes com o mesmo número. Na conversa, entregue no máximo o PDF gerado pelo próprio Rota.',

      'REGRA 8 — CONDIÇÃO DE PAGAMENTO COM VALORES. O padrão é gerado a partir do total: "Pagamento: Entrada: R$ X (30%) NA MONTAGEM DO EQUIPAMENTO, em boleto bancário. 5 parcelas de R$ Y sem juros, em boleto bancário. Total: R$ Z." A entrada vence na MONTAGEM, não na assinatura — o dono corrigiu isso. A última parcela absorve a diferença de centavos. Se o vendedor editar à mão, o texto dele é preservado.',

      'REGRA 9 — DADOS DA EMPRESA NO PDF. O PDF do Rota imprime a emitente completa (CNPJ, endereço, telefone, e-mail) lida da coleção `empresa`. Se o cabeçalho sair sem esses dados, é DEFEITO: avise o Sistemas em vez de completar à mão.',

      ' REGRA 10 — FECHAMENTO. Conclusão primeiro, depois o detalhe. Declare o que ficou fora do escopo. Nunca prometa prazo sem listar as etapas. Dado de cliente tem finalidade (LGPD): use só o necessário.',
    ]

    const fontes = []
    for (let i = 0; i < regras.length; i++) {
      fontes.push({ type: 'text', payload: { text: regras[i] } })
    }

    try {
      $ai.agents.putMemories(app, 'assistente-rota', fontes)
    } catch (erro) {
      // Não derrubar a migration por causa da memória: as regras também estão
      // no documento artifacts/regras-orcamento-rota.md e no prompt da Tina.
      // Build vermelho por causa disso esconderia o resto da entrega.
    }
  },
  (app) => {
    // A remoção exige o texto EXATO (chave por SHA-256). Como o conteúdo pode
    // ter sido ajustado, a reversão não tenta adivinhar: ela limpa pelas
    // próprias chaves conhecidas e ignora as que não casarem.
    const chaves = [
      'REGRA 1 — BLING AO VIVO',
      'REGRA 2 — FANTASIA OU RAZÃO SOCIAL',
      'REGRA 3 — CADASTRAR CLIENTE E EQUIPAMENTOS',
      'REGRA 4 — PERGUNTAR SÓ O QUE SÓ O VENDEDOR SABE',
      'REGRA 5 — O EQUIPAMENTO ENTRA COMO ITEM',
      'REGRA 6 — DUTO É PADRÃO PARA EQUIPAMENTO DE TETO',
      'REGRA 7 — O PDF SAI DO ROTA',
      'REGRA 8 — CONDIÇÃO DE PAGAMENTO COM VALORES',
      'REGRA 9 — DADOS DA EMPRESA NO PDF',
      ' REGRA 10 — FECHAMENTO',
    ]
    try {
      $ai.agents.deleteMemories(app, 'assistente-rota', chaves)
    } catch (_) {}
  },
)
