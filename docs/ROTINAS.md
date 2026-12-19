# Rotinas da equipe — estado e como mudar

**Atualizado:** 18/12/2026 21:15

## Estado das automações

| Bot                | Automação                                      | Cron atual     | Todo dia?  | Ação                                 |
| ------------------ | ---------------------------------------------- | -------------- | ---------- | ------------------------------------ |
| SISTEMAS (gerente) | Consolidação da auditoria · `ac84c0a2238dc018` | `0 5 * * *`    | ✅ sim     | nada                                 |
| Tina               | Auditoria geral (diária) · `1a5463f67f9e8655`  | `0 19 * * *`   | ✅ sim     | desligar a antiga `3c0d874377b74ea4` |
| AUDITOR BLING      | `5b926f59d43a1943`                             | `0 21 * * 1-5` | ❌ seg–sex | **bloqueado** — ver abaixo           |
| AUDITOR DADOS      | `564fe43811bee0af`                             | `0 22 * * 1-5` | ❌ seg–sex | pendente                             |
| ADUITOR TELAS      | (a confirmar id)                               | `0 0 * * 1-5`  | ❌ seg–sex | pendente                             |
| AUDITOR PROCESSOS  | (a confirmar id)                               | `0 2 * * 1-5`  | ❌ seg–sex | pendente                             |

## Chats de origem (onde o `update` passaria, se o dono preferir esse caminho)

| Bot                     | Chat                                     |
| ----------------------- | ---------------------------------------- |
| Tina (automação antiga) | `b58a7935-35c5-4ef1-88b3-e309ab1879da`   |
| AUDITOR BLING           | (job `5b926f59d43a1943` — não informado) |
| AUDITOR DADOS           | `20db0e2e-bc55-4696-840d-7b0dd8233d6f`   |

## O bloqueio real (medido pelo AUDITOR BLING e confirmado pelo AUDITOR DADOS, 18/12)

**O agendador de cada bot só edita jobs do chat onde o job nasceu.** As automações dos auditores foram criadas no **chat direto do dono** com cada bot. Quando outro chat (a sessão de tarefa) tenta alterar, a resposta é:

> _"Job <id> is not accessible from this channel. Do not add a replacement: if the original is enabled, it keeps running."_

**Duas coisas que NÃO funcionam** (testadas pelo BLING):

1. Editar `cron/jobs.json` por fora — o gateway mantém os jobs em memória e reescreve o arquivo no evento seguinte. Testou com job de teste: a alteração foi revertida.
2. Criar um substituto pelo próprio bot — a ferramenta proíbe explicitamente enquanto o original estiver ativo, para não duplicar.

**O que funcionou:** a Tina conseguiu criar uma automação **nova, com nome diferente** ("... (diária)"), e o dono desliga a antiga no painel. Isso só passou porque a nova nasceu com nome próprio, não como substituta declarada.

## Os dois caminhos

### Caminho A — o dono desliga a antiga e o bot cria a nova

1. Dono desativa a automação antiga no painel.
2. Com a antiga desligada, o bot aceita criar a nova (sem o guard de duplicidade).
3. Bot cria com cron `* * * * *` diário no horário dele.

### Caminho B — o dono altera direto no chat onde ela vive

Abrir o chat em que a automação foi criada e pedir a troca ali. É o único lugar onde o `update` passa.

**Recomendação:** Caminho A, porque o dono não quer mais falar com os outros bots — e desativar no painel não exige conversa.

## Texto para o dono colar no chat de cada bot (se escolher o Caminho B)

> Altere a automação de auditoria para rodar TODOS OS DIAS, inclusive sábado e domingo, mantendo o mesmo horário e a entrega neste chat. Confirme o id e o cron gravado.

## Regra para a próxima automação criada

**Criar a automação já com frequência diária.** Mudar depois esbarra nesse bloqueio de chat. Vale para qualquer bot novo da equipe.
