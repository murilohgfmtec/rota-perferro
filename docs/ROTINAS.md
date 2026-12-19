# Rotinas da equipe — estado

**Atualizado:** 18/12/2026 21:40

## Automações diárias

| Bot                | Automação                                     | Cron         | Estado                     |
| ------------------ | --------------------------------------------- | ------------ | -------------------------- |
| SISTEMAS (gerente) | Consolidação · `ac84c0a2238dc018`             | `0 5 * * *`  | ✅ ativa                   |
| Tina               | Auditoria geral (diária) · `1a5463f67f9e8655` | `0 19 * * *` | ✅ ativa                   |
| AUDITOR BLING      | Auditoria Bling diária · `46261d0b53433a27`   | `0 21 * * *` | ✅ ativa — 1ª rodada 19/12 |
| AUDITOR DADOS      | Auditoria Dados (diária) · `36cc1cb743c0e124` | `0 22 * * *` | ✅ ativa — 1ª rodada 18/12 |
| ADUITOR TELAS      | Auditoria Telas diária · `074d8cc011173e3e`   | `0 0 * * *`  | ✅ ativa — 1ª rodada 19/12 |
| AUDITOR PROCESSOS  | (não criada)                                  | `0 2 * * *`  | 🔒 falta criar             |

**5 de 6 criadas.** Falta o AUDITOR PROCESSOS.

**Rotinas antigas (seg–sex):** desligadas pelo dono em 18/12, exceto a da Tina — mantida de propósito. Se a antiga dela rodar junto com a nova, o relatório avisa no cabeçalho.

## O bloqueio que exigiu criar tudo de novo (medido por BLING e DADOS, 18/12)

O agendador de cada bot só edita jobs do chat onde o job nasceu. As automações antigas nasceram no chat direto do dono com cada bot; a sessão de tarefa não as alcança:

> _"Job <id> is not accessible from this channel. Do not add a replacement: if the original is enabled, it keeps running."_

Duas coisas NÃO funcionam (testadas):

1. Editar `cron/jobs.json` por fora — o gateway mantém os jobs em memória e reescreve o arquivo.
2. Criar substituto com o original ativo — a ferramenta proíbe.

**O que funciona:** desligar a antiga no painel e criar uma **nova com nome próprio** ("... diária"), em vez de tentar substituir.

## Regra para qualquer automação nova

**Criar já com a frequência final.** Mudar depois esbarra no bloqueio de chat: a automação nasce amarrada a um chat e só ali pode ser editada.

## Usuários de teste (VALDECIR e VALDECIR ORÇAMENTOS)

Não são auditores e não têm rotina diária: cada teste cria e apaga dado real, então o valor está na qualidade, não na frequência.

| Bot                 | Papel                                                            | Conector Skip    | Plano de teste                                                                                                                                                                                                                      |
| ------------------- | ---------------------------------------------------------------- | ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| VALDECIR            | usuário de teste — fluxo geral (cliente, OS, negociação, agenda) | a confirmar      | aguardando resposta                                                                                                                                                                                                                 |
| VALDECIR ORÇAMENTOS | usuário de teste — catálogo, orçamento, desconto, condição       | ❌ **NÃO ATIVO** | 1) orçamento do jeito do dono (2 CP1400, 30% + 5x); 2) mesmo modelo na Perferro e na GF MT + produto sem `bling_produto_id` + `produto_id` de outra conta; 3) desconto e condição fora do padrão, comparando proposta × OS × pedido |

**Especificação:** `docs/TESTE-DE-USUARIO-VALDECIR.md`
**Acesso de tela:** `docs/ACESSO-DE-TESTE.md` (usuário só-leitura para os auditores logarem)

**Pendência:** ativar o conector Skip nos dois VALDECIR. Sem ele o relatório fica no chat, não em `docs/auditoria/`. O ORÇAMENTOS reportou que o Maestro pede ativação na conta "AUDITOR PROCESSOS" — conferir se os botões de conector apontam para a conta certa no painel.
