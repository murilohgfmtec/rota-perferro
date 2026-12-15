/// <reference path="../pb_data/types.d.ts" />

// 0112 - O VENDEDOR ENXERGA O NOME DO TÉCNICO DA OS.
//
// RELATO DO DONO (15/12/2026), com print: "Para o perfil de vendedor, as OS
// aparecem sem o técnico que foi atribuído".
//
// CAUSA MEDIDA (não deduzida): o campo `technician_id` da OS TEM o id certo —
// conferi pela API com a sessão do vendedor. O que falta é o NOME.
//
// A tela não guarda o nome do técnico: ela pede ao PocketBase para EXPANDIR a
// relação (`expand=technician_id`), e o PocketBase só expande se quem pede
// puder LER o registro relacionado. A regra de `users` é:
//
//   listRule: @request.auth.role = 'admin' || id = @request.auth.id
//
// O vendedor só lê o PRÓPRIO registro. Resultado: o expand volta `null` e a
// tela mostra "Não atribuído" — mesmo com a OS atribuída. Não é defeito de
// tela, é a regra de acesso fazendo o trabalho dela.
//
// POR QUE NÃO ABRIR `users` PARA TODO MUNDO: `users` guarda hash de senha,
// permissões e situação de acesso. Abrir a coleção daria a qualquer logado o
// mapa de permissões dos colegas — e permissão exposta é caminho para escalar
// privilégio.
//
// A SOLUÇÃO É ESTREITA: um hook que devolve, para quem tem permissão de ver OS,
// APENAS id e nome dos usuários que podem receber OS. Nada de e-mail,
// permissões, telefone ou token. É o mesmo padrão de `equipe/tecnicos`.
//
// A TELA passa a usar esse mapa em vez de depender do expand — e resolve
// também o Painel e a Agenda, que sofrem do mesmo problema.

migrate(
  (app) => {
    const regras = [
      'TÉCNICO NA OS — NOME PARA O VENDEDOR (15/12/2026). A lista de técnicos ' +
        'vem de GET /backend/v1/equipe/tecnicos, que devolve id e nome de quem ' +
        'pode receber OS. Para o nome do técnico de uma OS já criada, use ' +
        'GET /backend/v1/equipe/nomes — a coleção `users` do PocketBase NÃO ' +
        'pode ser expandida pelo vendedor (ele só lê o próprio registro), e é ' +
        'por isso que o nome aparecia vazio.',

      'CRIAR OS COMO VENDEDOR — ESCOLHA O TÉCNICO. O vendedor pode escolher ' +
        'qualquer técnico da lista /equipe/tecnicos. NÃO atribua a OS a ele ' +
        'mesmo: vendedor não executa serviço. Se ele não disser quem vai, ' +
        'pergunte — não deixe a OS com o vendedor como responsável.',
    ]

    $ai.agents.putMemories(
      app,
      'assistente-comercial',
      regras.map(function (t) {
        return { type: 'text', payload: { text: t } }
      }),
    )
    $ai.agents.putMemories(
      app,
      'assistente-rota',
      regras.map(function (t) {
        return { type: 'text', payload: { text: t } }
      }),
    )
    console.log('0112: ' + regras.length + ' regras em cada assistente.')
  },
  (app) => {
    console.log('0112: sem rollback, so regras de negocio.')
  },
)
