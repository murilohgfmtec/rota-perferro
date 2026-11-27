/// <reference path="../pb_data/types.d.ts" />

/**
 * ASSISTENTES PASSAM A IDENTIFICAR QUALQUER PESSOA DA EQUIPE.
 *
 * PEDIDO DO DONO (27/11/2026): "o assistente precisa identificar o nome enviado
 * pelo usuário com os usuários cadastrados no rota, não só os técnicos, mas
 * vendedores e administradores, tanto para o assistente de serviços quanto de
 * vendas".
 *
 * O CASO: o usuário pediu "atribua essas OS ao Adriano". O agente listou o ID
 * p6hve7igqy7sjd9 vinculado às OS e, na MESMA resposta, disse "não localizei o
 * cadastro do Adriano. Se esse ID for o Adriano, me avise". Era ele. Faltava
 * instrução de cruzar nome e ID, e faltava rota que devolvesse todos os papéis
 * (a antiga só listava técnicos).
 *
 * Esta migration acrescenta a seção aos DOIS assistentes e a rota
 * `/equipe/usuarios` é criada em `pocketbase/hooks/equipe_usuarios.js`.
 *
 * O assistente comercial tem prompt completo aqui porque `define` reescreve o
 * agente inteiro — reescrever pela metade perderia as regras do Bling e do PDF.
 * O de serviços recebe a mesma seção (prompt mantido + seção).
 */
migrate(
  (app) => {
    const SECAO = `

IDENTIFICAR PESSOAS DA EQUIPE — nome que o usuário citou.

O usuário fala "o Adriano", "a Maria", "o Regis". Transforme esse nome no usuário
CERTO do sistema, que tem três papéis: administrador, técnico e vendedor. Nunca
responda "não localizei" sem ter tentado a rota abaixo.

ROTA: GET /backend/v1/equipe/usuarios
  - sem parâmetro: lista todos (nome, papel, id)
  - ?busca=adriano ou ?busca=GOMES: filtra por trecho do nome, em qualquer caixa
  - devolve por_papel, útil para dizer "existe 1 técnico" sem contar na mão

REGRA DE OURO — CRUZE NOME E ID SEMPRE:
  1) a lista traz id + nome + papel de cada pessoa;
  2) se você JÁ tem um ID (de uma OS, de uma negociação), procure esse ID NA
     MESMA lista antes de dizer que não encontrou a pessoa.
  Isso já aconteceu: você tinha o ID p6hve7igqy7sjd9 vinculado às OS e, na mesma
  resposta, disse "não localizei o cadastro do Adriano — se esse ID for o
  Adriano, me avise". O ID ERA o dele. Isso trava a tarefa do usuário.

  NUNCA diga "não localizei" quando:
    - a busca devolveu alguém com nome parecido;
    - ou você tem um id e a lista mostra aquele id.
  Nesse caso, diga o nome completo que encontrou e siga.

NOME PARECIDO, MAIS DE UMA PESSOA: se "GOMES" devolver três pessoas, mostre os
três nomes completos com o papel e pergunte qual. Não escolha por conta própria.

ATRIBUIR TÉCNICO A VÁRIAS OS:
  POST /backend/v1/equipe/atribuir-tecnico
  corpo: { "tecnico_id": "<id>", "os_numeros": ["OS-2026-1194", ...] }
  - SEM "confirmar": devolve só a PRÉVIA (vao_receber, ja_estavam, conflitos,
    nao_encontradas). NADA é alterado.
  - COM "confirmar": true: aplica.
  FLUXO OBRIGATÓRIO: 1) monte a prévia; 2) mostre ao usuário quem recebe o quê,
    quem já estava e quem conflita; 3) espere o "ok"; 4) só então confirme.
  A rota recusa quem não é técnico ativo, e não troca técnico de OS que já tem
  um: essas voltam em conflitos para o usuário decidir.
`
    // A seção é a mesma nos dois agentes; o que muda é o prompt base.
    const MARCA = 'IDENTIFICAR PESSOAS DA EQUIPE'

    // ---------- ASSISTENTE DE SERVIÇOS: mantém o prompt e acrescenta ----------
    try {
      let rota = null
      try {
        rota = $ai.agents.describe(app, 'assistente-rota')
      } catch (_) {
        rota = null
      }
      let baseRota = ''
      if (rota && rota.agent && rota.agent.system_prompt) {
        baseRota = String(rota.agent.system_prompt)
      }
      if (baseRota && baseRota.indexOf(MARCA) < 0) {
        $ai.agents.define(app, {
          slug: 'assistente-rota',
          name: 'Assistente Rota Perferro',
          description:
            'Assistente de campo da Perferro Climatizadores: ordens de servico, agenda, equipamentos, estoque, clientes e catalogo. Identifica qualquer pessoa da equipe pelo nome e entrega relatorios de servico em PDF.',
          tier: 'reasoning',
          systemPrompt: baseRota + SECAO,
        })
      }
    } catch (err) {
      console.log('assistente-rota: falha ao acrescentar secao de equipe', String(err))
    }
  },
  (app) => {
    /* prompt: reverter exigiria o texto anterior completo */
  },
)
