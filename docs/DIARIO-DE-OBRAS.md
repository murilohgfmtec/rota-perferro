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

---

## 2026-12-19 · v0.0.641 (47d4f5b) — achados do AUDITOR BLING e do AUDITOR DADOS de 18/12 (noite)

- **O que mudou:**
  1. **`bling_gf.js` — três esperas ativas removidas (R-22).** `while (Date.now() < alvo)` em `/bling/gf/pedidos-situacao` (duas: paginação e itens) e em `/bling/gf/teste` (uma). A da paginação virou tratamento de 429 imediato; a dos itens marca `limite_bling: true` no item; a do teste saiu sem substituto (é rota de diagnóstico).
  2. **`bling_escrita.js` — `DELETE /bling/ordem-producao/{id}` agora SIMULA (R-10).** Leu a OP antes e devolve `{modo:'simulacao', nada_foi_apagado:true, numero, situacao, total}`; só apaga com `{"confirmar": true}`. Era a única rota de escrita do arquivo sem prévia.
  3. **`situacao_id` fora da criação nos três pontos que faltavam (R-09):** `/bling/pedido`, `/bling/ordem-producao` e a legada `/bling/gf/pedido`.
  4. **`bling_gf.js` — ramo 429 no contato da rota legada (R-13).** Antes, um limite do Bling caía em "contato não encontrado" e mandava cadastrar cliente que já existe. Aplicado nos dois blocos (`contato_id` e `documento`).
  5. **`bling_gf.js` — trava produto × conta na rota legada (R-07).** `produto_id` agora é conferido no Bling DA GF; se veio `produto_codigo` junto, o código tem de bater; 404 vira mensagem explicando que id de produto vale só dentro da conta.
  6. **`crm_negociacoes.js` + `src/services/crm.ts` — `empresa_id` na negociação (R-03).** O hook montava o registro sem empresa: negociação criada pelo funil nascia órfã e sumia do próprio funil. A tela passou a mandar `empresa_id`; o hook resolve na ordem corpo → empresa única do usuário → **recusa 400**.
  7. **`crm_venda_gf.js` — `qtd` na OP da venda GF (R-21).** A OP nascia com `qtd` nulo e o painel de produção mostrava 0 peças.
- **Por quê:** os sete vieram dos relatórios de 18/12 **da noite** (`auditor-bling-2026-12-18-21h.md`, `auditor-dados-2026-12-18-22h.md`). **Eu não os tinha lido:** na consolidação das 05:10 filtrei arquivos por `2026-12-19` no nome e descartei os de 18/12 como "de ontem", quando eram a rodada da noite anterior. O dono cobrou a autoria do achado do `criado` — é do AUDITOR BLING, não minha.
- **Regras tocadas:** R-03, R-07, R-09, R-10, R-13, R-21, R-22.
- **Verificado como (chamada real, token de admin):**
  - **R-10:** `DELETE /bling/ordem-producao/27392423962` sem `confirmar` → **200** `{"modo":"simulacao","nada_foi_apagado":true,"numero":1499}`. A OP 1499 continua no Bling.
  - **R-03:** `POST /crm/negociacoes` sem `empresa_id` → **400** "Escolha a empresa no seletor do topo". Com `empresa_id` → 200 e, relido por `GET`, `empresa_id = '7jpc01khta0rxxk'`. Registro de teste apagado em seguida.
  - **R-09:** `POST /bling/pedido` simulado com `situacao_id: 6` → `corpo_que_seria_enviado` **sem** a chave `situacao`.
  - **R-07:** id de produto da Perferro (`16112735813`) na rota da GF → **400** explicando que id vale só na conta que o criou. Com `produto_codigo: CP1400` e GF Matriz → 200, unidade 1403881.
  - **R-22:** a mesma chamada respondeu **429 imediato** quando o Bling limitou e entrou normalmente na tentativa seguinte — antes travava a thread.
- **Fora do escopo:** R-06 — a rota legada `/bling/gf/pedido` continua registrada (o achado pedia responder 410); **não desativei** porque ainda não medi quem a chama. Também fora: R-26 (`bling_vendedores` só com `id`), R-20 (número aleatório em `crm_agendar.js`), os 4 `pedido_bling` com id interno (R-12) e os nomes de equipamento.
- **Risco conhecido:** a trava R-07 faz **uma chamada a mais ao Bling por item** na rota legada e aumenta a chance de 429 em pedido com muitos itens. É o preço de não deixar produto de outra conta passar calado; quem puder deve usar `pedido-empresa`, que já validava.

---

## 2026-12-19 · v0.0.638 (0987d77) — correções da consolidação: venda GF, seletor de empresa, 404 e toque

- **O que mudou:**
  1. **`crm_venda_gf.js` — `criado` declarada.** A variável era usada em 5 pontos e nunca declarada (a do log de auditoria se chama `criadoAudit`). Agora `const criado = (corpo && corpo.data) || {}` fica logo depois do POST do pedido.
  2. **`EmpresaContext.tsx` — a lista de empresas recarrega a cada mudança de sessão** (`pb.authStore.onChange`), não só na montagem.
  3. **`clients.ts` — create busca a empresa no servidor quando o seletor está vazio** (`empresaAtivaId()`), como `equipments.ts` já fazia.
  4. **`NotFound.tsx` — 404 em português** ("Página não encontrada" / "Voltar ao início"), com link de 44 px no lugar dos 118x21.
  5. **`ui/input.tsx` e `ui/select.tsx` — `h-10` virou `h-11`** (40 → 44 px).
- **Por quê:** os cinco achados vieram das auditorias de 19/12 (TELAS e PROCESSOS) e foram confirmados por mim no código antes de aceitar. O primeiro é o mais grave e o mais antigo: **o pedido já era criado no Bling e a execução morria na linha seguinte**, então `pedido_bling` não era gravado, a OS não nascia e a OP de instalação não nascia.
- **Regras tocadas:** R-03, R-04, R-11, R-12, R-21, R-33, R-32 (limpeza pendente).
- **Verificado como:**
  - **Venda GF, com bancada local** (`work/audit20/harness/`, roda o arquivo do hook sem rede nem banco): com o arquivo ANTERIOR, o trace mostra `POST /pedidos/vendas` respondido e em seguida `ReferenceError: criado is not defined`, `pedido_bling` = `""`, 0 OS, 0 OP. Com o arquivo CORRIGIDO, o mesmo trace grava `pedido_bling` = `"300"`, cria a OS e cria a `OP-0001`.
  - **Seletor de empresa, na tela** (preview, Chrome, login real): antes, o `aria-label` logo após entrar era "Empresa ativa: nenhuma", com `disabled=true` e `localStorage` sem `rota.empresa_ativa`; agora é "Empresa ativa: Perferro. Toque para trocar.", habilitado, e a chave é gravada.
  - **404, na tela:** `/rota-que-nao-existe` mostra "404 · Página não encontrada · Voltar ao início", e o alvo mede 141x**44** px (era 118x21).
  - **Login, na tela:** os dois campos medem **44** px de altura (eram 40).
- **Fora do escopo:** (a) os nomes de equipamento `1036AB · Climatizador SE NOME DA MARCA` e o nome cortado do equipamento 1 continuam como estão (é dado, não código, e corrigir nome de equipamento do cliente não é decisão minha); (b) limpeza dos dois registros de teste — **não executada**, ver abaixo.
- **Risco conhecido:** a correção da venda GF só vale depois de o preview/produção receberem esta versão. No código anterior, toda venda de empresa GF com pedido aceito pelo Bling ficou **sem número gravado, sem OS e sem OP** — os registros afetados estão listados na pendência de limpeza. Não consultei o Bling para saber quantos pedidos isso gerou.
- **Complemento (v0.0.639, f33c896):** os campos de busca de `/clientes`, `/servicos`, `/catalogo` e `/estoques` fixavam `h-9` na própria tela, e o `className` da tela vence o do componente — por isso só trocar o `ui/input.tsx` não tinha efeito neles. Ajustados um por um para `h-11`. Medido na tela depois do build: `/clientes` 44 px no campo de busca; `/servicos` 44 px na busca e 44 px no seletor de status (eram 36 e 41).

### Pendência de limpeza — precisa de admin (não executada em 19/12)

Apaguei **nada**, porque a limpeza exige `role='admin'` e eu não tenho a senha do admin (medido: `perf...@gmail.com` com o valor antigo devolve 400). Os dois registros estão medidos e **sem vínculo** — nenhuma OS, relatório, equipamento, negociação, conserto, OP ou proposta aponta para eles:

| Coleção          | id                | O que é                                                                               |
| ---------------- | ----------------- | ------------------------------------------------------------------------------------- |
| `service_orders` | `etoxunawjek8b52` | OS-2026-1213 "Instalação — QA11 INSTALACAO GF MT", `open`, empresa GF MT, 0 relatório |
| `clients`        | `pzgbi0vse7tfjha` | "gabrielly teste", `notes` = "excluir após o termino", criado 18/11/2026              |

**Como fechar:** apagar os dois em Skip › Collections (ou me passar uma credencial de admin por variável de ambiente). Contagens de referência antes da limpeza: 222 clientes, 32 OS, 20 negociações, 102 equipamentos, 132 itens de catálogo, 33 de estoque, 19 relatórios, 29 propostas.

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

## 2026-12-22 · Liberação autorizada pelo dono

- **O que mudou** — dois botões de reautorização do Bling, remoção do espelho de OPs e correção das OPs da GF MT. A transferência da OS da Bonmoveis e do vínculo comercial ocorre pela migration 0137.
- **Verificação** — a bancada isolada confirmou a preservação das OPs locais e do histórico da OS e a gravação do novo vínculo. O pedido 1238 foi conferido na Perferro e o 243 aparece como Cancelado na GF.
- **Publicação** — o dono autorizou o envio ao GitHub e a publicação pelo Skip após conferir os vínculos. O pacote não inclui as mudanças de execução de OS ou baixa de estoque.
- **Reversão** — um ajuste posterior deve preservar a trilha do pedido cancelado. A remoção do espelho de OPs só pode ser revertida reativando a importação e sincronizando novamente.

## 2026-12-22 · Fechamento de vendas pelo orçamento

- O painel de produção deixa de oferecer sincronização, consulta de detalhes e aviso de última atualização do Bling.
- O orçamento atual define se a venda cria OP, OS ou ambas. O fluxo local usa a empresa da negociação e funciona mesmo quando a API do Bling estiver indisponível.
- Peças e revenda exigem saldo no estoque geral antes do fechamento. A validação confere o saldo disponível e não lança movimentação de estoque.
- Novos clientes exigem CPF ou CNPJ válido. Cadastros legados podem ser corrigidos e precisam de documento válido para concluir uma venda.
- Regras afetadas R-05, R-11, R-17 e R-21. Para conferir as regras comerciais, execute `node --test tests/crm-venda.test.mjs`.

## 2026-12-22 · Falha de carregamento do funil no Skip Cloud

- O log do Skip Cloud registrou `Invalid module` na consulta do funil. Os registros continuaram disponíveis no banco.
- Os callbacks de CRM, clientes e Bling incluem agora as funções necessárias no próprio código do hook. A fonte única fica em `scripts/crm-venda.cjs`. Após editar a fonte, execute `node scripts/embutir-hooks-crm.mjs` e versione os hooks gerados.
- Execute `node scripts/embutir-hooks-crm.mjs --check` para conferir os blocos e `node --test tests/crm-venda.test.mjs` para validar as regras do fechamento.

## OS baixadas, preparação e PDF sem conexão

- A base do teste foi o commit `6756440`, com o código offline da v0.0.659 servido em produção. O teste usou navegador móvel, técnico padrão e PocketBase descartável.
- A lista offline abre as cópias da empresa ativa que pertencem ao técnico. A preparação, o relatório e seus anexos são guardados no aparelho, junto com a pendência de envio. A ficha libera o PDF depois da finalização local e o documento indica que a sincronização está pendente.
- A sincronização confirma o relatório, os anexos e o status no servidor antes de retirar da fila a versão enviada. Relatórios que já estavam duplicados são preservados para revisão.
- O cenário em `tests/e2e/os-offline.mjs` cobre duas abas, resposta perdida na criação, rascunho com foto de versão anterior e isolamento por empresa e técnico.

## Baixa de estoque no relatório da OS

- A baixa ou devolução de peças da execução é gravada no servidor junto com o relatório. O estoque continua compartilhado entre empresas, com a movimentação limitada ao saldo do técnico atribuído e ao item do catálogo.
- A migration 0134 permite saldo zero. A migration 0138 guarda em campo interno quais quantidades foram efetivamente baixadas. A edição, o cancelamento pelo app atualizado e a exclusão explícita do relatório só devolvem quantidades com baixa registrada. Registros anteriores sem evidência de baixa exigem conferência para ajuste de saldo.
- O download guarda uma cópia do estoque do veículo para selecionar peças sem sinal. O saldo atual é conferido no envio. Se não houver quantidade suficiente, o servidor preserva o saldo, a OS e o relatório anteriores, e o aparelho mantém a pendência.
- A bancada isolada testou o técnico padrão online e offline, o bloqueio da edição direta de estoque, saldo zero, resposta perdida, duas abas e envio após reposição. Os cenários estão em `tests/e2e/os-offline.mjs` e `tests/e2e/estoque-os.mjs`. Nenhuma publicação realizada.

## Equipamentos no fechamento da venda

- O funil e o detalhe pedem confirmação para cadastrar os equipamentos vendidos e abrir sua OS de instalação. O vendedor pode recusar essa parte e concluir a venda com OP e pedido.
- Os serviços exigem a seleção de equipamentos do próprio cliente ou o cadastro de um quando o cliente ainda não tem nenhum. Em orçamento misto, também é possível usar os equipamentos vendidos para o serviço.
- A decisão usa a versão do orçamento exibida ao vendedor. A venda, os equipamentos e as ordens locais são salvos juntos. O pedido em aberto segue a conta e a unidade fiscal do Bling da empresa da negociação.
- A opção de instalação usa os modelos e termos de equipamento reconhecidos no catálogo. Produtos genéricos entram no fechamento com OP, pedido e validação do estoque geral.
- A bancada isolada de `tests/e2e/fechamento-venda.mjs` verificou os pedidos na Perferro, GF PR e GF MT com o Bling simulado. Para repetir, execute `node scripts/qa-fechamento.mjs` com `ROTA_QA_POCKETBASE_BIN` apontando para o PocketBase local e Playwright instalado. `ROTA_QA_PLAYWRIGHT` aceita o caminho do Playwright da bancada quando ele está fora das dependências do projeto. Nenhuma publicação realizada.

## Confirmação local da venda e envio ao Bling

- O funil consulta a confirmação local durante o envio único do fechamento. Assim que o servidor confirma a gravação da venda e das ordens, a tela atualiza o cartão e permite acompanhar o pedido pelo detalhe da negociação.
- A migration 0139 cria uma chave única por negociação em `bling_escritas`. O Rota reserva a tentativa antes de enviar à conta do Bling e conserva a reserva se a resposta se perder ou não confirmar o número.
- Em caso inconclusivo, confira o pedido na conta de origem pela referência interna `Venda Rota <id>`. Vincule o número existente quando for encontrado. A reserva só deve ser liberada para novo envio se houver evidência de que o Bling não criou o pedido.
- A bancada com Bling simulado verificou a atualização do funil com resposta retida, a perda de resposta após aceitação e o bloqueio de novos envios. As APIs e o pacote da prévia ainda precisam de verificação antes de qualquer publicação.
