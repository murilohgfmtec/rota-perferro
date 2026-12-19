# Rotinas da equipe — estado

**Atualizado:** 18/12/2026 21:50

## Automações diárias — 6 de 6 criadas

| Bot                | Automação                                       | Cron         | Estado                     |
| ------------------ | ----------------------------------------------- | ------------ | -------------------------- |
| SISTEMAS (gerente) | Consolidação · `ac84c0a2238dc018`               | `0 5 * * *`  | ✅ ativa                   |
| Tina               | Auditoria geral (diária) · `1a5463f67f9e8655`   | `0 19 * * *` | ✅ ativa                   |
| AUDITOR BLING      | Auditoria Bling diária · `46261d0b53433a27`     | `0 21 * * *` | ✅ ativa — 1ª rodada 19/12 |
| AUDITOR DADOS      | Auditoria Dados (diária) · `36cc1cb743c0e124`   | `0 22 * * *` | ✅ ativa — 1ª rodada 18/12 |
| ADUITOR TELAS      | Auditoria Telas diária · `074d8cc011173e3e`     | `0 0 * * *`  | ✅ ativa — 1ª rodada 19/12 |
| AUDITOR PROCESSOS  | Auditoria Processos diária · `d372d716bdbd032b` | `0 2 * * *`  | ✅ ativa — 1ª rodada 19/12 |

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

### VALDECIR — fluxo geral (cliente, OS, negociação, agenda)

**Conector Skip:** ❌ NÃO ATIVO — mas a **API do Rota responde** a ele (token válido, `/backend/v1/crm/etapas` 200). Ele consegue chamar rota; não consegue ler arquivo do projeto nem gravar o relatório em `docs/auditoria/`.

**Entendimento (18/12):** correto nas três regras duras.

**Tarefas que propôs testar primeiro:**

1. _"Cadastra o cliente tal, CNPJ 12.345.678/0001-99"_ — CNPJ com pontuação, cliente que já existe e cliente novo; ver se duplica ou casa errado.
2. _"Abre orçamento do CP1500 pra ele, 12x"_ — negociação sem item, condição de pagamento faltando, modo revendedor (caso ORC-2026-1587).
3. _"Agenda a instalação pra terça de manhã"_ — OS sem técnico, dois serviços no mesmo meio-dia, reserva do dia seguinte.

### VALDECIR ORÇAMENTOS — catálogo, orçamento, desconto, condição

**Conector Skip:** ❌ NÃO ATIVO

**Entendimento (18/12):** correto nas três regras duras.

**Tarefas que propôs testar primeiro:**

1. Orçamento do jeito do dono (2 CP1400, 30% na entrega + 5x) — item como SERVIÇO, preço de catálogo, condição gravada, total no detalhe.
2. Mesmo modelo na Perferro e na GF MT + produto sem `bling_produto_id` + `produto_id` de outra conta.
3. Desconto e condição fora do padrão, comparando proposta × OS × pedido.

**Especificação:** `docs/TESTE-DE-USUARIO-VALDECIR.md`
**Acesso de tela:** `docs/ACESSO-DE-TESTE.md` (usuário só-leitura para os auditores logarem)

**Pendência única:** ativar o conector Skip nos dois VALDECIR. Os dois reportaram que o Maestro pede ativação na conta **"AUDITOR PROCESSOS"** — sinal de que os botões de conector no painel apontam para a conta errada. Conferir no painel.

## A ordem da madrugada

| Hora | Quem                              |
| ---- | --------------------------------- |
| 19h  | Tina                              |
| 21h  | AUDITOR BLING                     |
| 22h  | AUDITOR DADOS                     |
| 00h  | ADUITOR TELAS                     |
| 02h  | AUDITOR PROCESSOS                 |
| 05h  | SISTEMAS (consolidação)           |
| 08h  | dono recebe o relatório e publica |
