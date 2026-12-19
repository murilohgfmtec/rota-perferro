# Auditoria BLING — 2026-12-18 (rodada 21h)

**Auditor:** AUDITOR BLING · **Projeto:** Rota Perferro (Skip 74563) · **Versão na rodada:** 0.0.629 (`5f1dc6b`), produção em `02dda61`
**Janela:** R-06 a R-15 (+ R-19/R-21 no que toca OP) · **Regras verificadas: 12** · **Conformes: 5** (R-02, R-08, R-14, R-15, R-19) · **Violadas: 7** (R-06, R-07, R-09, R-10, R-13, R-21, R-22)

**Como provei.** Leitura dos hooks e do schema real das coleções (`producao_ordens`, `crm_negociacoes`) + **análise estática com ESLint `no-undef`** sobre os 5 hooks do território. **Não consegui chamar as rotas com `confirmar:false` nesta rodada:** não há credencial válida no meu ambiente — `POST /api/collections/users/auth-with-password` devolve **400** (`Failed to authenticate.`) e o token de `auth-refresh` que encontrei está expirado (**401**). Isso é o esperado depois da R-36/R-40: a senha do admin saiu do código e foi rotacionada. **Nada foi criado, cancelado ou alterado no Bling.** Onde a prova é estática, digo "código" e não "rota".

**Contas:** Perferro (22.159.872/0001-30) · GF Matriz PR (48.059.076/0001-19) · GF MT (48.059.076/0002-08).

---

## Achados

R-21 | **VIOLADA** | `crm_venda_gf.js:379` (`pedido_bling`, pós-criação do pedido) | **REGRESSÃO NOVA, e é a mais grave da rodada.** `criado` **nunca é declarada** neste arquivo: a variável existente é `criadoAudit` (linha 346). Prova: `eslint no-undef` → `379:38 'criado' is not defined` (mais 459, 516, 538); `node` reproduzindo as linhas reais → `ReferenceError: criado is not defined`. O `POST /pedidos/vendas` **acontece antes** (linha 331), então **o pedido é criado no Bling da GF e a execução morre ali**: `pedido_bling` não é gravado, a OS não nasce, a OP não nasce e o histórico não registra. Como o guard da linha 54 (`if (neg.getString('pedido_bling')) return`) depende justamente do campo que não foi gravado, **o próximo save da negociação cria um SEGUNDO pedido no Bling** — e pedido no Bling não se apaga, se cancela | **quebra venda** | declarar `const criado = corpo.data || {}` antes da linha 379 (ou usar `criadoAudit`)

**Ressalva de versão (importa para a urgência).** Li os hooks da **versão 0.0.629** (`5f1dc6b`), que é o HEAD e o que o preview constrói. A **produção serve `02dda61` (0.0.626)** — não consigo ler arquivo por ref, então **não provei se o defeito já está em produção**. O que sei: a entrada da 0.0.625 no diário diz que mexeu em `pedido_bling` de `crm_venda_gf.js` (R-12), então é provável que o defeito tenha nascido nessa escrita — mas isso é inferência, não medição. Quem for corrigir deve olhar os dois refs antes de publicar.

R-10 | **VIOLADA** | `bling_escrita.js:3155` `DELETE /backend/v1/bling/ordem-producao/{id}` | é a **única rota de escrita do arquivo sem simulação**: o handler lê o id, pega o token e chama `DELETE https://api.bling.com.br/Api/v3/ordens-producao/{id}` direto — não existe `confirmar` nem retorno de prévia. Prova: varredura das 20 `routerAdd` do arquivo; as 9 demais escritas têm ramo `confirmar`. Correção de 0.0.625 cobriu as esperas ativas desta rota, mas não a falta de simulação | quebra venda | exigir `confirmar:true` e devolver antes o que seria apagado

R-19 | conforme | `crm_fluxo_gatilho.js:399-400` e `crm_venda_gf.js:511` | os dois gravam `status:'aberta'` — o `'fila'` do relatório anterior sumiu dos dois. Schema real de `producao_ordens` conferido: select aceita só `aberta/em_producao/finalizada/cancelada`, e o campo de quantidade é `qtd` (não existe `quantidade`). O gatilho da Perferro grava `qtd`; a OP da venda GF não (ver a linha R-21 de risco abaixo) | — | nenhuma

R-21 | **VIOLADA (risco)** | `crm_venda_gf.js:486-518` (bloco da OP da GF) | a OP da venda GF **não grava `qtd`** — diferente do gatilho da Perferro, que grava. O campo não é obrigatório, então a OP nasce com `qtd` nulo: o painel de produção (`producao.js`, `qtd_itens: r.get('qtd')`) mostra 0 peças numa OP de instalação real | incomoda | `ordem.set('qtd', 1)` (ou a soma dos itens), como faz o gatilho

R-07 | **VIOLADA** | `bling_gf.js:1158` (rota legada `POST /bling/gf/pedido`) | aceita `produto_id` **sem conferir a conta**: `let idProduto = Number(it.produto_id || 0)` e, quando vem id, não há consulta ao Bling para validar. A rota nova `pedido-empresa` valida (`bling_escrita.js:875-918`, consulta `/produtos/{id}` e compara o código) — a legada não. Id de produto da Perferro na conta GF passa calado e gera pedido com item errado | quebra venda | portar a validação de `pedido-empresa` ou desativar a rota

R-06 | **VIOLADA** | `bling_gf.js:1008` `POST /backend/v1/bling/gf/pedido` | a rota por conta continua registrada e funcional, e escolhe a conta **por `unidade`** (`matriz`/`filial`) ou `empresa_id`, em vez da fala do usuário como manda R-01/R-06. O prompt vigente do assistente (migration `0133`) já manda usar só `pedido-empresa`, mas nada impede a chamada | incomoda | responder 410 e manter só `pedido-empresa`

R-09 | **VIOLADA** | `bling_escrita.js:434-436`, `bling_escrita.js:3396-3397`, `bling_gf.js:1232` | `situacao_id` continua indo no corpo em **três** pontos. Só a criação de `pedido-empresa` foi corrigida (linha 999, com `if (false && ...)`). A rota legada `/bling/pedido` (434), o `POST /bling/ordem-producao` (3396) e a rota legada da GF (1232) ainda mandam `situacao`. O próprio `crm_venda_pedido_bling.js` documenta que `{id:6}` faz o Bling recusar com `VALIDATION_ERROR` 50 | quebra venda | remover as três linhas e ignorar o campo na criação

R-13 | **VIOLADA** | `bling_gf.js:1108-1145` (bloco de contato da rota legada) | o bloco de contato da rota legada da GF trata `401` e `2xx`, mas **não trata 429**: um 429 cai no `if (!contato)` e o usuário lê _"Contato nao encontrado no Bling da GF… Cadastre o cliente la"_, mandando mexer num cadastro que existe. `crm_venda_gf.js` e `crm_venda_pedido_bling.js` **foram corrigidos** (têm o ramo 429); `bling_escrita.js` (`pedido-empresa`, linha 823) também. Sobrou a legada | quebra venda | replicar o ramo 429 de `bling_escrita.js:823`

R-22 | **VIOLADA (fora do meu território, registrado)** | `bling_gf.js:784`, `813`, `1468` | três esperas ativas `while (Date.now() < alvo)` sobreviveram à correção de 0.0.625, que limpou só `bling_escrita.js`. O JSVM roda em thread única: é a causa do "sistema travou" já registrada no diário. Não é regra da minha janela (é D), mas o defeito é do mesmo tipo e está no meu caminho de prova | quebra venda | trocar por resposta 429 imediata, como em `bling_escrita.js`

R-08 | conforme | `bling_escrita.js:731, 994` e `crm_venda_gf.js:79, 276` | loja `204479969` sempre presente na GF; `unidadeNegocio` escolhida por CNPJ (1403881 matriz / 1403903 MT); a Perferro não recebe `loja` (`if (ehGF)`) | — | nenhuma

R-02 | conforme | `bling_escrita.js:629-660` | falar só "gf" devolve 400 com as duas opções (matriz / MT); sem empresa devolve 400 com as três. O que o usuário fala vence o seletor de tela (R-01) | — | nenhuma

R-15 | conforme | `POST /backend/v1/bling/ordem-producao` (`bling_escrita.js:3287`) | a criação é singular; o plural `/bling/ordens-producao` existe **só como GET** de listagem (linha 3106), que é o uso legítimo | — | nenhuma

R-14 | conforme | fluxo de pedido das três rotas | o único `POST /contatos` está em rota separada e só-admin (`bling_escrita.js:1675`, `POST /bling/contato`), com trava de duplicidade por documento. Nenhum hook de venda cria contato | — | nenhuma

---

## O que NÃO consegui provar nesta rodada (declarado, não estimado)

- **Simulação por rota (`confirmar:false`)**: sem credencial válida. `auth-with-password` → 400; `auth-refresh` com o token que restou → 401. Não usei a senha antiga da migration de propósito (R-36/R-39/R-40: ela não autentica mais e não deve ser reusada). **Toda a prova desta rodada é de código + schema + ESLint**, não de chamada HTTP.
- **Logs de hook**: `source=hooks` voltou **0 itens** no preview e **0** em produção, então não medi o `logger().warn('venda GF -> pedido falhou')` que o R-21 acima produziria. A prova do R-21 é o `ReferenceError` reproduzido, não um log.
- **Estado do dado** (quantas negociações GF estão com pedido e sem OS/OP hoje): não consegui ler `crm_negociacoes` — a coleção exige token e o meu está inválido; sem token, o PocketBase devolve `totalItems: 0` mesmo com registros. Um auditor com sessão deve refazer essa contagem.
- **R-05/R-03** seguem fora do meu território (AUDITOR DADOS).

## Correções em ordem de prejuízo

1. **`crm_venda_gf.js:379` — `criado` não declarada.** Pedido criado no Bling + OS/OP não nascem + risco de **pedido duplicado** no próximo save. É a correção mais urgente da rodada.
2. **`bling_gf.js:1108-1145`** — ramo 429 no contato da rota legada (mensagem errada manda mexer em cadastro que existe).
3. **`bling_escrita.js:3155`** — `DELETE /bling/ordem-producao/{id}` sem simulação.
4. **`crm_venda_gf.js:495`** — `ordem.set('qtd', …)` na OP da venda GF.
5. **`bling_escrita.js:434`, `:3396`, `bling_gf.js:1232`** — tirar `situacao_id` da criação nos três pontos que faltaram.
6. **`bling_gf.js:1158`** — validar `produto_id`×conta (ou desativar `bling/gf/pedido` de vez, o que resolve R-06 e R-07 juntos).
7. **`bling_gf.js:784, 813, 1468`** — remover as três esperas ativas (R-22).

## Nota de processo

O `DIARIO-DE-OBRAS.md` pára na **0.0.626**. O projeto está na **0.0.629** (`5f1dc6b`) e a produção em `02dda61` (= 0.0.626). **Três versões sem entrada no diário** — e é justamente dentro dessa janela que nasceu a regressão do item 1. Sem o diário, o auditor não tem como saber o que mudou nem o que foi verificado (é a razão de o diário existir).

_Nenhuma alteração foi feita no projeto: só leitura, análise estática e este relatório._
