# Rotinas da equipe — estado e como mudar

**Atualizado:** 18/12/2026 21:25

## Estado das automações

| Bot                | Automação nova                                | Cron         | Todo dia? | Estado                         |
| ------------------ | --------------------------------------------- | ------------ | --------- | ------------------------------ |
| SISTEMAS (gerente) | Consolidação · `ac84c0a2238dc018`             | `0 5 * * *`  | ✅        | ativa                          |
| Tina               | Auditoria geral (diária) · `1a5463f67f9e8655` | `0 19 * * *` | ✅        | ativa                          |
| AUDITOR BLING      | (criando)                                     | `0 21 * * *` | ✅        | ⏳ pedido enviado              |
| AUDITOR DADOS      | Auditoria Dados (diária) · `36cc1cb743c0e124` | `0 22 * * *` | ✅        | **ativa** — 1ª rodada hoje 22h |
| ADUITOR TELAS      | (criando)                                     | `0 0 * * *`  | ✅        | ⏳ pedido enviado              |
| AUDITOR PROCESSOS  | (na fila)                                     | `0 2 * * *`  | ✅        | 🔒 limite de tarefas abertas   |

**Rotinas antigas (seg–sex):** desligadas pelo dono em 18/12, exceto a da Tina — que ele manteve de propósito. Se a antiga da Tina rodar junto com a nova, o relatório avisa no cabeçalho.

## O bloqueio que exigiu criar tudo de novo (medido por BLING e DADOS, 18/12)

O agendador de cada bot só edita jobs do chat onde o job nasceu. As automações antigas nasceram no chat direto do dono com cada bot; a sessão de tarefa não as alcança:

> _"Job <id> is not accessible from this channel. Do not add a replacement: if the original is enabled, it keeps running."_

Duas coisas NÃO funcionam (testadas):

1. Editar `cron/jobs.json` por fora — o gateway mantém os jobs em memória e reescreve o arquivo.
2. Criar substituto com o original ativo — a ferramenta proíbe.

**O que funciona:** desligar a antiga no painel e criar uma **nova com nome próprio** ("... diária"), em vez de tentar substituir.

## Chats de origem (registro histórico)

| Bot           | Chat                                   | Job antigo         |
| ------------- | -------------------------------------- | ------------------ |
| Tina          | `b58a7935-35c5-4ef1-88b3-e309ab1879da` | `3c0d874377b74ea4` |
| AUDITOR DADOS | `20db0e2e-bc55-4696-840d-7b0dd8233d6f` | `564fe43811bee0af` |
| AUDITOR BLING | não informado                          | `5b926f59d43a1943` |

## Regra para qualquer automação nova

**Criar já com a frequência final.** Mudar depois esbarra no bloqueio de chat: a automação nasce amarrada a um chat e só ali pode ser editada.
