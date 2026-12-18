# Diário de Obras — Rota Perferro

**O que é.** Registro append-only de toda mudança no projeto. Existe para o agente auditor ter o que auditar: sem saber o que mudou, ele não consegue provar que uma regra foi cumprida.

**Como entrar.** Uma entrada por mudança publicada ou por decisão técnica relevante. Nunca editar entrada antiga — se corrigiu, entra uma nova referenciando a anterior.

**Formato.**

```
## AAAA-MM-DD · vX.Y.ZZZ (ref) — título curto
- O que mudou:
- Por quê:
- Regras tocadas: R-XX, R-YY
- Verificado como: (rota, tela, query — o teste real)
- Fora do escopo:
- Risco conhecido:
```

---

## AUTORIZAÇÃO DE PUBLICAÇÃO — 2026-12-18 20:48 (dono)

**Autorização registrada nesta entrada, para atender à R-31.**

- **Pedido do dono, textual:** "1. Pode publicar a versão sem defeitos"
- **Versão publicada:** 0.0.626 · ref `02dda61` · `publishedAt 2026-12-18T23:49:01.230Z` (20:49 BRT)
- **Produção após a publicação:** HTTP 200 em 0,09 s · `/api/health` 200 · bundle `index-DhGBGUu3.js` (1.091.289 bytes) servindo
- **Conferido no bundle público:** senha do admin **0 ocorrências**; e-mail do admin **0 ocorrências**
- **O que entrou:** os 8 defeitos da rodada de auditoria (3 esperas ativas, trava de CNPJ no gatilho, `situacao_id`, `pedido_bling` com número, 429 no contato, `qtd`/`aberta` na OP, `client_id` na OP da GF, `unidadeNome`)
- **Política confirmada pelo dono:** ele **mantém a autorização de publicação**. Publicar sempre depende da palavra dele, aqui ou direto no Skip. Eu **não** publico por conta própria, nem quando o QA passa.

---

## 2026-12-18 · v0.0.625 (4cabd1d) — correções da rodada de auditoria (Tina + AUDITOR BLING)

- **O que mudou:**
  1. `bling_escrita.js` — **três esperas ativas** (`while (Date.now()-inicio < 700/1200/700)`) no ramo 429 removidas e trocadas por resposta 429 imediata (R-22).
  2. `crm_fluxo_gatilho.js` — **trava de CNPJ** no topo: venda da GF (0001-19 / 0002-08) não roda mais o fluxo da Perferro (R-11).
  3. `bling_escrita.js` — `situacao_id` deixou de ir no corpo da criação (R-09).
  4. `crm_venda_gf.js` e `crm_venda_pedido_bling.js` — `pedido_bling` grava o **número**, sem fallback para id interno (R-12).
  5. `crm_venda_pedido_bling.js` — ramo **429** no contato, que antes dizia "cliente não encontrado" (R-13).
- **Por quê:** os cinco achados vieram dos auditores e foram confirmados por mim no código. O mais grave: as esperas ativas são a causa do servidor travar em DELETE/PATCH — foi o que sofri na limpeza da 0.0.623.
- **Regras tocadas:** R-09, R-11, R-12, R-13, R-22.
- **Verificado como:**
  - venda GF Matriz (instalação) → **nenhuma** OP/OS criada e `fluxo_em` vazio = trava funcionando.
  - venda Perferro (instalação) → OP `OP-2026-327927` (`aberta`, `qtd=1`) + OS `OS-2026-1214` (instalação, 22/01/2027, técnico Adriano) = fluxo íntegro.
  - base devolvida ao estado original: 2 OP, 32 OS, 20 negociações, 222 clientes, 102 equipamentos; zero resíduo `QA`.
- **Fora do escopo (ainda aberto):** R-06/R-07 da rota legada `POST /bling/gf/pedido`; R-26 `bling_vendedores` só com campo `id`; R-20 número aleatório em `crm_agendar.js`; R-12 no log `bling_escritas` (12 registros com id e sem número); os 4 `pedido_bling` já gravados com id interno.
- **Risco conhecido:** `DELETE` de OS ainda estoura o gateway (504) e conclui depois — o hook de venda faz chamada externa durante o delete. A OS some, mas quem chamou recebe erro. Precisa de guarda própria.

## 2026-12-18 · v0.0.623 (df01d51) — achados do AUDITOR BLING corrigidos

- **O que mudou:** `crm_fluxo_gatilho.js` — a OP de instalação usava `set('quantidade')` (campo inexistente) e `set('status','fila')` (valor inválido); agora `qtd` e `aberta`. `crm_venda_gf.js` — OP da GF usava `cliente_id` (campo é `client_id`). `bling_escrita.js` — retorno confirmado do pedido GF usava `unidadeNome` (variável é `nomeUnidade`).
- **Por quê:** a OP de instalação **nunca nascia** — o `select` recusava `fila` e o campo `quantidade` não existe, então `$app.save` lançava dentro do try do gatilho, que engolia o erro. Resultado medido: zero OP com número `OP-2026-*` e 4 vendas de instalação sem OP.
- **Regras tocadas:** R-19, R-17, R-07.
- **Verificado como:** venda de teste na Perferro (cliente sem documento, para o hook de pedido não criar nada no Bling) → OP `OP-2026-562185` com `status=aberta`/`qtd=1`, OS `OS-2026-1214` de instalação em 2027-01-22, `fluxo_em` gravado. Registros de teste apagados: base voltou a 2 OP, 32 OS, 20 negociações, 222 clientes.
- **Fora do escopo:** a rota antiga `POST /bling/pedido` continua sem a validação `produto_id`×conta (achado R-07 do auditor, não corrigido).
- **Risco conhecido:** apagar OS com hooks pendentes **estoura o timeout do servidor** — durante a limpeza, `DELETE` de uma OS de teste travou por mais de 60 s sem responder. R-22 na prática: hook que faz chamada externa segura a única thread.

## 2026-12-18 · v0.0.621 (f64b3d0) — senha do admin removida do código

- **O que mudou:** senha em texto puro removida das migrations `0013` e `0014`; script de QA passou a usar `ADMIN_PASSWORD` do ambiente; histórico local sanitizado. Regras R-39 e R-40 criadas.
- **Por quê:** a senha estava em DOIS arquivos (a `0014` reescrevia a da `0013`). Medido antes: a senha do código já **não autenticava** (login 400), então o risco ativo era nulo e restava a limpeza.
- **Regras tocadas:** R-36, R-39, R-40.
- **Verificado como:** login com a senha antiga → 400; varredura do projeto e do workspace → zero ocorrências; migrations relidas do servidor.
- **Fora do escopo:** o histórico de versões do git do Skip não é reescrito — a senha velha continua lá, sem valor de acesso.
- **Risco conhecido:** ambiente criado do zero herdará senha-placeholder e exigirá reset pelo superusuário.

## 2026-12-18 · v0.0.618 (3e6aef5) — Manual de OS/negociações/pedidos no projeto

- **O que mudou:** `docs/MANUAL-OS-NEGOCIACOES-PEDIDOS-BLING.md` gravado dentro do projeto.
- **Por quê:** o manual só existia no workspace do SISTEMAS e a Tina não conseguia ler. Material para outro agente tem de morar no projeto.
- **Regras tocadas:** R-35.
- **Verificado como:** `skip_file_read` do arquivo, íntegro após o build.
- **Fora do escopo:** não alterou código de tela nem rota.
- **Risco conhecido:** nenhum.

## 2026-12-18 · v0.0.617 (be1cf13) — `/bling/pedidos?conta=gf` recusa em vez de devolver cache da Perferro

- **O que mudou:** a listagem sem cache da GF passou a responder 400 com orientação.
- **Por quê:** devolvia pedidos da Perferro como se fossem da GF. Achado do VALDECIR.
- **Regras tocadas:** R-06.
- **Verificado como:** chamada real com `?conta=gf` → 400.
- **Fora do escopo:** não criou cache da GF (a leitura da GF é ao vivo).
- **Risco conhecido:** o assistente precisa saber que a listagem da GF é por período.

## 2026-12-18 · v0.0.616 (1a60e8f) — rota única `pedido-empresa` e validação de `produto_id` entre contas

- **O que mudou:** a empresa da escrita passou a ser resolvida pela fala do usuário; produto de uma conta deixou de passar calado na outra.
- **Por quê:** pedido saía na conta errada quando o seletor divergia da fala; produto com id da outra conta gerava pedido com item errado.
- **Regras tocadas:** R-01, R-02, R-07.
- **Verificado como:** fala "gf mato grosso" → unidade 1403903; `produto_id` cruzado → 400.
- **Fora do escopo:** captura de vendedor por conta (segue pendente).
- **Risco conhecido:** `bling_vendedor_id` do usuário aponta para ID da Perferro.

## 2026-12-18 · v0.0.612 (73afaff) — ligação do Bling GF com a venda

- **O que mudou:** venda de empresa GF abre pedido com loja+unidade, cria OS e, se instalação, OP. Trava por CNPJ no hook da Perferro. Rota `/bling/cancelar-pedido`.
- **Por quê:** o hook antigo criava na conta da Perferro e o da GF desistia.
- **Regras tocadas:** R-06, R-08, R-11, R-17, R-21.
- **Verificado como:** venda de teste GF MT → pedido com loja 204479969/unidade 1403903, OS-2026-1213, OP-0003; pedidos de teste cancelados e conferência de situação 12.
- **Fora do escopo:** regra completa de agenda (feriado, fila de OP) para OS gerada pela GF.
- **Risco conhecido:** data da OS gerada é hoje+20 (instalação) / hoje+2 (serviço), sem feriado nem agenda do técnico.

---

## Pendências abertas (o auditor deve cobrar)

| Item                                                        | Regra | Estado                                |
| ----------------------------------------------------------- | ----- | ------------------------------------- |
| Senha do admin em texto puro nas migrations `0013` e `0014` | R-36  | **RESOLVIDO** em 18/12/2026 (0.0.621) |
| 3 pedidos de teste no Bling Perferro para cancelar          | R-32  | ABERTO                                |
| Regra de agenda completa para OS gerada pela GF             | —     | ABERTO                                |
| `bling_vendedor_id` aponta para ID da Perferro              | R-07  | ABERTO                                |
| 44 itens do catálogo sem `bling_produto_id`                 | —     | ABERTO                                |
