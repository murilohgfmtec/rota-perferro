# Auditoria BLING — 2026-12-18

**Auditor:** AUDITOR BLING · **Projeto:** Rota Perferro (Skip 74563) · **Janela:** R-06 a R-15 (+ R-19/R-21 no que toca OP)
**Regras auditadas:** 10 (+2) · **Conformes: 4** · **Violadas: 6**

**Conta/empresa testada:** Perferro (CNPJ 22.159.872/0001-30), GF Matriz PR (48.059.076/0001-19), GF MT (48.059.076/0002-08).
**Como provei:** todas as chamadas de escrita foram `confirmar:false` (simulação). Nenhum pedido foi criado, cancelado ou alterado. Sessão de leitura: usuário admin do próprio sistema. Simulações registradas em `bling_escritas` com `status: "simulado"` — nenhuma com `confirmado_pelo_usuario: true`.

---

## Achados

R-15 | conforme | `POST /backend/v1/bling/ordem-producao` vs `/ordens-producao` | singular responde 200 em simulação (`nada_foi_criado:true`, corpo com `itens`); plural responde **404** | — | nenhuma

R-14 | conforme | fluxo de pedido das três rotas | não existe `POST /contatos` no caminho do pedido. O único `POST /contatos` está em rota separada e só-admin (`bling_escrita.js:1669`, `POST /bling/contato`), com trava de duplicidade por documento que devolve 409 | — | nenhuma

R-02 | conforme | `POST /bling/pedido-empresa` com `empresa:"gf"` | responde **400** e devolve as duas opções (matriz 08grye8guls62sa / MT si1dityvn35fz2i). Sem `empresa` também recusa com 400 e lista as três | — | nenhuma

R-08 | conforme (na rota) | `POST /bling/pedido-empresa` → GF | simulação GF MT devolveu `loja {id:204479969}` + `unidade_negocio {id:1403903}` e o corpo levou `loja:{id:204479969,unidadeNegocio:{id:1403903}}`; GF Matriz devolveu `1403881`. Nenhuma simulação saiu sem loja | — | nenhuma

R-10 | **VIOLADA** | `bling_escrita.js:1104` (`pedido-empresa`, resposta pós-criação) | a variável **`unidadeNome` nunca é declarada** neste arquivo (existe só `nomeUnidade`, linha 703). Prova mecânica: `node` reproduzindo a expressão → `ReferenceError: unidadeNome is not defined`. O pedido **já foi criado no Bling** (o `POST` acontece antes), e só então a resposta estoura: quem chamou recebe erro de um pedido que existe → risco real de **pedido duplicado** na repetição | quebra venda | trocar `unidadeNome` por `nomeUnidade` e envolver o retorno em try/catch

R-11 | **VIOLADA** | `crm_fluxo_gatilho.js` (hook de venda) x `crm_venda_gf.js` | o gatilho `crm_fluxo_gatilho` **não tem trava por CNPJ/empresa** (nenhum `cnpj` no arquivo; só `crm_venda_pedido_bling.js:2b` tem). Ele roda também na venda da GF, no mesmo `onRecordAfterUpdateSuccess` que `crm_venda_gf` | quebra venda | aplicar a mesma trava de CNPJ (0001-19/0002-08) no topo do gatilho

R-19 | **VIOLADA** | `crm_fluxo_gatilho.js:383` | grava `status:'fila'`, que **não existe** na lista da coleção (`aberta,em_producao,finalizada,cancelada` — schema confirmado em `schema.json` e na migration 0096). Prova: `POST /api/collections/producao_ordens/records` com `status:"fila"` → **HTTP 400**. A gravação falha em silêncio (o catch é genérico) | quebra venda | trocar por `'aberta'`

R-19 | **VIOLADA** | `crm_fluxo_gatilho.js:382` | grava `quantidade`, campo que **não existe** em `producao_ordens` (o campo é `qtd`, migration 0096). `set()` em campo fora do schema é ignorado em silêncio (R-26) | incomoda | trocar por `'qtd'`

R-21 | **VIOLADA** | “pedido criado e OP não nasceu” — `crm_negociacoes` ganhas de instalação | duas vendas GF de **instalação** têm pedido no Bling e **nenhuma OS, nenhuma OP, `fluxo_em` vazio**: `rn081xuo1wzelrb` (GF MT, pedido `279`) e `vkzyz1cfphxvkpn` (GF Matriz, pedido `243`). Como o gatilho grava `status:'fila'` e o save lança, o `catch` externo aborta o fluxo **antes** do bloco da OS | quebra venda | corrigir R-19 acima e mover cada `$app.save` para try/catch próprio

R-13 | **VIOLADA** | `bling_gf.js` (bloco de contato, ~1110-1145) e `crm_venda_pedido_bling.js` (bloco de contato, ~330-355) | **nenhum dos dois trata 429 no contato** (o 429 só existe na busca de produto). Prova real: chamadas à rota GF durante rate-limit devolveram 3x seguidas _“Contato nao encontrado no Bling da GF pelo documento informado. Cadastre o cliente la”_ — mensagem que manda mexer num cadastro que existe | quebra venda | replicar o ramo 429 de `bling_escrita.js:820` nos dois hooks

R-07 | **VIOLADA** | `bling_gf.js:1158` (rota legada `POST /bling/gf/pedido`) | aceita `produto_id` **sem conferir a conta**. Prova: `produto_id:16093447812` (id da conta **Perferro**, catálogo `bling_produtos`) entrou na simulação da **GF MT** como `itens:[{"produto":{"id":16093447812}}]`, sem erro. A rota nova (`pedido-empresa`) recusa o mesmo id com 400 — a legada não | quebra venda | apagar/desativar a rota `bling/gf/pedido` ou portar a validação de `pedido-empresa`

R-06 | **VIOLADA** | `bling_gf.js:1010` `POST /backend/v1/bling/gf/pedido` | a rota por conta continua **registrada e funcional** (simulação respondeu `modo:"simulacao"` com loja/unidade corretas). R-06 manda existir “só a rota legada **sem uso**”; ela é uma segunda porta de escrita na conta GF, escolhida por `unidade` em vez da fala do usuário | incomoda | marcar a rota como descontinuada (410) e manter só `pedido-empresa`

R-09 | **VIOLADA** | `bling_escrita.js:996` (`pedido-empresa`) e `bling_gf.js:1232` | `situacao_id` é aceito e vai no corpo da criação. Prova: simulação GF MT com `situacao_id:6` devolveu `corpo_que_seria_enviado.situacao = {"id":6}`. O próprio `crm_venda_pedido_bling.js` documenta que mandar `{id:6}` faz o Bling recusar com `VALIDATION_ERROR` código 50 | quebra venda | remover as duas linhas e ignorar `situacao_id` na criação

R-12 | **VIOLADA** | `crm_negociacoes.pedido_bling` (dado) + `crm_venda_gf.js:377` e `crm_venda_pedido_bling.js:452` | o campo guarda **id interno**, não o número. Prova cruzada com o cache `bling_pedidos`: `27729666977` → número **1225**; `27740058149` → **1231**; `27740038835` → **1230**; `27750043762` → **1233**. Ninguém acha o pedido pelo que está gravado. Além disso `unidadeNome` (R-10) impede a rota nova de devolver `guardar_em_pedido_bling` justamente na conta GF | quebra venda | `neg.set('pedido_bling', String(criado.numero))` — sem o fallback para `id`

---

## O que NÃO consegui provar (declarado, não estimado)

- **R-11 no efeito final**: não gravei venda de teste (proibido), então a ordem exata em que os dois hooks rodam não foi medida em log — os logs de hook do backend voltaram **0 itens**. A violação está provada por **ausência de trava no código** + **estado do dado** (duas vendas GF de instalação sem OP/OS).
- **R-05/R-03** estão fora do meu território (AUDITOR DADOS).

## Correções em ordem de prejuízo

1. `bling_escrita.js:1104` — `unidadeNome` → `nomeUnidade` (pedido duplicado).
2. `crm_fluxo_gatilho.js:383` — `'fila'` → `'aberta'`; `:382` — `quantidade` → `qtd`; cada save em try/catch próprio.
3. Trava de CNPJ no `crm_fluxo_gatilho.js` (R-11).
4. Ramo 429 no contato de `bling_gf.js` e `crm_venda_pedido_bling.js` (R-13).
5. `pedido_bling` = número, nunca id (R-12).
6. Tirar `situacao_id` da criação (R-09) e desativar `bling/gf/pedido` (R-06/R-07).

_Nenhuma alteração foi feita no projeto: só leitura, simulação e este relatório._
