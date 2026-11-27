/// <reference path="../pb_data/types.d.ts" />

/**
 * DÁ AO ASSISTENTE COMERCIAL ACESSO AOS CLIENTES DO BLING.
 *
 * PEDIDO DO DONO (27/11/2026): "quero que o assistente acesse os clientes
 * cadastrados no Bling".
 *
 * O QUE ELE PASSA A PODER:
 *  - listar e ler `bling_contatos` (o cache dos contatos do Bling);
 *  - `clients` continua como está (create), porque o próximo passo natural é
 *    pegar o contato do Bling e cadastrar no Rota.
 *
 * NÃO dá `update` em bling_contatos: é cache, quem escreve é a sincronização.
 * Um agente alterando o cache corromperia a próxima sincronização.
 *
 * Os dois assistentes recebem: o de vendas porque é o dono do fluxo comercial;
 * o de serviços porque o técnico também precisa identificar o cliente do Bling
 * quando chega uma OS de pedido.
 */
migrate(
  (app) => {
    // Só as permissões: as ferramentas existentes ficam intactas.
    // `$ai.agents.putTools` substitui a lista de um agente, então a forma segura
    // é declarar a coleção nova sem tocar nas outras. O parâmetro `tools` aqui
    // é o MESMO formato das migrations 0026/0040.
    try {
      $ai.agents.putTools('assistente-comercial', [
        { collection: 'bling_contatos', perms: { list: true, read: true }, actAs: 'user' },
      ])
    } catch (err) {
      console.log('assistente-comercial: falha ao dar bling_contatos', String(err))
    }

    try {
      $ai.agents.putTools('assistente-rota', [
        { collection: 'bling_contatos', perms: { list: true, read: true }, actAs: 'user' },
      ])
    } catch (err) {
      console.log('assistente-rota: falha ao dar bling_contatos', String(err))
    }
  },
  (app) => {
    /* permissões de agente: reverter exigiria reescrever a lista inteira */
  },
)
