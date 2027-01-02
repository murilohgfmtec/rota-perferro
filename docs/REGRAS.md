# Livro de Regras — Rota Perferro

**O que é este arquivo.** Cada regra aqui nasceu de um erro real, com data e prejuízo. Regra sem incidente é opinião; regra com incidente é lei.

**Quem usa.**

- **SISTEMAS (gerente)** — implementa e responde por todas.
- **Agentes auditores** — cobram estas regras e relatam violações.
- **Ninguém** altera este arquivo sem que SISTEMAS registre no `DIARIO-DE-OBRAS.md`.

**Como ler cada regra.** `Regra` → `Por que existe` (o que quebrou) → `Como verificar` (como o auditor prova que está cumprida).

---

## A. Empresa e escrita (multiempresa)

### R-01 · A empresa da ESCRITA vem da fala do usuário, não do seletor da tela

**Por que existe:** o seletor de empresa filtra LEITURA. Usuário na Perferro pediu "abrir pedido na GF" e o registro iria para a empresa errada se o seletor mandasse.
**Ordem:** (1) o que o usuário falou → (2) `empresa_id` do registro de origem → (3) pergunte. Nunca chute.
**Como verificar:** toda rota de escrita que recebe empresa tem de aceitar `empresa` por texto e recusar quando ambíguo.

### R-02 · Falou só "GF" → pergunte matriz ou MT

**Por que existe:** existem duas GF. Pedido na empresa errada tem de ser cancelado e refeito.
**Como verificar:** `POST /bling/pedido-empresa` com `empresa: "gf"` responde 400 e devolve as duas.

### R-03 · Registro criado sem `empresa_id` some das listas filtradas

**Por que existe:** 14/12/2026 — cadastro novo da GF MT nasceu órfão e não aparecia. A causa era o `beforeSend` do SDK retornando no formato antigo.
**Como verificar:** criar um registro de cada tipo e reler do servidor conferindo `empresa_id`.

### R-04 · Empresa na criação: explícita, nunca inferida pelo clima da tela

**Por que existe:** consequência de R-01 e R-03. O serviço de criação deve mandar `empresa_id` no corpo.
**Como verificar:** ler o serviço e procurar `empresa_id:` no create.

### R-05 · Cliente, equipamento, catálogo e estoque são COMPARTILHADOS; só OS e negociação filtram por empresa

**Por que existe:** decisão do dono em 18/12/2026. Filtrar cadastro por empresa fazia o mesmo cliente existir três vezes.
**Como verificar:** a lista de clientes com GF MT ativa tem de mostrar a base inteira (222), não zero.

---

## B. Bling — duas contas

### R-06 · Rota única `POST /bling/pedido-empresa`; não existe rota por conta

**Por que existe:** escolher a conta antes de saber a empresa foi a origem do pedido criado na conta errada.
**Como verificar:** grep por `bling/gf/pedido` no código; deve haver só a rota legada sem uso.

### R-07 · Sempre `produto_codigo`, nunca `produto_id`

**Por que existe:** os IDs de produto diferem entre a conta Perferro e a GF. Mandar id da outra conta passava calado e gerava pedido com produto errado.
**Como verificar:** a rota confere o id/código no Bling da conta escolhida e responde 400 se não bater.

### R-08 · Loja e unidade de negócio só na GF

| Empresa        | Loja        | Unidade |
| -------------- | ----------- | ------- |
| Perferro       | — (não usa) | —       |
| GF Matriz (PR) | 204479969   | 1403881 |
| GF MT          | 204479969   | 1403903 |

**Por que existe:** a API v3 não expõe `/lojas` nem `/unidades-negocio` (404). Os IDs vieram de varrer os 61 pedidos de 2026.
**Como verificar:** simular pedido e conferir `loja` e `unidade_negocio` no retorno.

### R-09 · `situacao_id` não é enviado na criação — nasce "Em aberto"

**Como verificar:** ler o corpo montado pela rota.

### R-10 · Toda escrita passa por simulação antes (`confirmar: false`)

**Por que existe:** pedido no Bling não se apaga, se cancela. Simular custa uma chamada, errar custa um pedido.
**Como verificar:** a rota devolve `empresa`, `conta_bling`, `loja`, `unidade_negocio`, `total` antes de criar.

### R-11 · Os dois hooks de venda não podem rodar juntos

**Por que existe:** o hook da Perferro criava na conta errada e marcava `pedido_bling`, e o da GF desistia. Há trava por CNPJ.
**Como verificar:** venda de empresa GF gera pedido só na conta `gf`.

### R-12 · `pedido_bling` guarda o NÚMERO, não o id interno

**Por que existe:** ninguém acha pedido por id interno. A rota devolve `guardar_em_pedido_bling`.
**Como verificar:** o campo tem de casar com o número visível no Bling.

### R-13 · 429 do Bling não é "cliente não existe"

**Por que existe:** mandava cadastrar cliente que já existia. Limite é 3 req/s.
**Como verificar:** resposta 429 tem mensagem própria de limite.

### R-14 · Nunca criar contato no Bling sozinho

**Como verificar:** a rota procura por documento e para; não há `POST /contatos` no fluxo de pedido.

### R-15 · `ordem-producao` é SINGULAR

**Por que existe:** o plural dá 404 e alguém já concluiu "não existe rota de criar OP".
**Como verificar:** `POST /backend/v1/bling/ordem-producao`.

---

## C. Negociação, venda e OS

### R-16 · Negociação NUNCA se apaga

**Por que existe:** decisão do dono. O histórico de por que a venda caiu é o que se consulta depois.
**Fluxo:** pergunta o motivo → `status="perdida"` + motivo + etapa "Perdido" → cancela o pedido no Bling.

### R-17 · OS herda `empresa_id` da negociação

**Por que existe:** OS criada pelo gatilho nascia sem empresa e sumia das listas filtradas.
**Como verificar:** criar venda e conferir `empresa_id` da OS criada.

### R-18 · Apagar OS é permitido, com três travas

Mostrar o que será apagado e pedir confirmação · não apagar OS com relatório preenchido · não apagar OS fora de `open` (oferecer `canceled`) · limpar `os_id`/`os_instalacao_id` na negociação.

### R-19 · OP só aceita `aberta`, `em_producao`, `finalizada`, `cancelada`

**Por que existe:** `pendente` não existe e a gravação falha EM SILÊNCIO — o pedido sai certo e a OP não nasce.
**Como verificar:** toda OP criada por código tem `status: 'aberta'`.

### R-20 · Número da OS é o sequencial depois do ÚLTIMO hífen

**Por que existe:** pegar todos os dígitos de "OS-2026-1210" dá 20261210 e produziu "OS-2026-20261212".
**Como verificar:** criar OS numa base com OS existentes e conferir o número.

### R-21 · O orçamento define as ordens da venda

Toda venda realizada segue o fluxo de pedido em aberto no Bling da empresa da negociação. Itens físicos geram uma OP no Rota. Para equipamentos, o vendedor decide se cadastra no cliente uma unidade por equipamento vendido e abre uma OS de instalação vinculada a essas unidades.

Se o orçamento incluir serviço, o vendedor seleciona um ou mais equipamentos do cliente. Se o cliente ainda não tiver equipamento, o vendedor informa os dados de um novo. Em vendas mistas, o vendedor também pode indicar os equipamentos que serão cadastrados pela própria venda. A OS já nasce com os equipamentos vinculados. Um orçamento somente de serviço não gera OP.

Antes do fechamento, o cliente precisa de CPF ou CNPJ válido. Para peças e revenda, some as quantidades repetidas por item de catálogo e confira o estoque geral compartilhado. Estoque de técnico não entra nessa conta. Quantidade insuficiente mantém a negociação na etapa anterior.

**Como verificar:** conclua vendas de peças, revenda, equipamentos, serviço e orçamento misto. Confira os vínculos e repita a operação para verificar que não há ordens duplicadas. Teste também documento ausente e saldo insuficiente.

---

## D. Técnica — hook e PocketBase

### R-22 · Hook NUNCA espera

**Por que existe:** o JSVM roda numa thread só. Um laço de espera travou o sistema inteiro para o usuário ("o sistema parou de funcionar").
**Como verificar:** nenhum `while (Date.now() < ...)`; o intervalo é do cliente.

### R-23 · Arquivo de hook grande não se reescreve inteiro

**Por que existe:** `skip_file_write` trunca em ~20 KB — `bling_escrita.js` (82 KB) foi truncado e apagou 9 rotas.
**Como verificar:** depois de editar, conferir `len` e a contagem de `routerAdd(`.

### R-24 · `skip_file_patch` com `search == replace` não muda nada

**Por que existe:** devolve `blocksApplied: 1` e não altera. Repetido muitas vezes.
**Como verificar:** ler `fileNowReads` a cada patch.

### R-25 · Migration já aplicada não reexecuta

**Por que existe:** editar `0040`/`0019` não muda nada em produção. Toda correção de prompt, regra ou dado exige migration NOVA.
**Como verificar:** `skip_cloud_list_migrations` — a nova precisa aparecer aplicada.

### R-26 · Campo novo só por migration, e provado com gravação real

**Por que existe:** coluna criada só por ALTER é ignorada em silêncio por `reg.set()` — sync `ok: true` e campo NULL.
**Como verificar:** gravar e reler o campo.

### R-27 · `routerAdd` precisa do 3º parâmetro `$apis.requireAuth()`

**Por que existe:** sem ele a rota responde 404, não erro de build — e 404 parece "não existe".

### R-28 · Rota nova em arquivo novo não entra em produção

**Por que existe:** `producao_cron.js` e outros deram 404 mesmo com build verde. Rotas novas vão no FIM de um arquivo já publicado.

### R-29 · Arquivo grande de tela não se reescreve de cabeça

**Por que existe:** reescrever `Layout.tsx` derrubou o botão "Instalar aplicativo". Reescrever só com o conteúdo lido em mãos.

### R-30 · `listRule` vazio ou `@request.auth.id != ''` abre para QUALQUER logado

**Por que existe:** `equipments` ficou público com 79 registros; `users.updateRule` deixou qualquer logado virar admin.
**Como verificar:** testar o alcance com um usuário de papel baixo, não com admin.

---

## E. Processo e entrega

### R-31 · Não publicar sem a palavra do dono

Publicar afeta o código da tela de todo mundo. O banco é único: escrita em dado vale na hora mesmo sem publicar.

### R-32 · Base de teste limpa ao fim de cada rodada

**Por que existe:** o dono cobra. Zero `qa.*`, zero OS de teste, zero cliente órfão.

### R-33 · Afirmar que uma tela funciona exige ter olhado a tela

**Por que existe:** 18/12/2026 — afirmei que o filtro por empresa funcionava medindo API e bundle; o dono corrigiu com três prints. O filtro existia, mas trocar de empresa não recarregava.
**Como verificar:** trocar o seletor no Chrome e ver a lista mudar.

### R-34 · Medir, não estimar

Todo número entregue ao dono foi lido de uma fonte (banco, rota, tela). Sem "cerca de".

### R-35 · Material para outro agente vai para o PROJETO, não só para artifacts

**Por que existe:** a Tina não conseguia ler o manual que só existia no workspace do SISTEMAS.

### R-36 · Segredo não entra em código, chat ou memória

Senha, token e chave vivem em variável de ambiente ou no painel de Segredos.

### R-37 · Escopo declara o que fica FORA e o risco conhecido

Entrega sem essa seção está incompleta.

### R-38 · Corrigir a premissa na primeira frase quando a tarefa chega com conclusão errada

**Por que existe:** VALDECIR concluiu "a integração só tem leitura" testando a rota no plural.

---

## F. Pendências de segurança conhecidas

| Item                                                        | Estado                                                                                                                                                                                                                                                |
| ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Senha do admin em texto puro nas migrations `0013` e `0014` | **RESOLVIDO em 18/12/2026 (0.0.621)** — a senha do código não autenticava mais (medido: login 400). Removida de `0013`, `0014`, do script de QA e do histórico local. Continua no histórico de versões do git do Skip, sem valor de acesso. Ver R-39. |
| 3 pedidos de teste antigos no Bling Perferro                | ABERTO — cancelar                                                                                                                                                                                                                                     |

### R-39 · Antes de declarar um segredo eliminado, varrer o projeto inteiro pelo VALOR

**Por que existe:** 18/12/2026 — a senha do admin estava na migration `0013` **e** na `0014`, que reescrevia a mesma senha. Procurar por arquivo suspeito não acharia a segunda; só varrer pelo valor achou.
**Como verificar:** buscar a string literal em todo o projeto, não só nos arquivos que parecem óbvios.

### R-40 · Medir se o segredo ainda vale antes de tratá-lo como risco alto

**Por que existe:** a senha do `0013` já tinha sido trocada pelo dono e **não autenticava** — o risco era de imagem, não de acesso. Testar o login primeiro mudou a prioridade da correção.
**Como verificar:** tentar a autenticação com a credencial exposta; se falhar, o risco ativo é nulo e resta a limpeza.

---

_Toda regra nova entra com número, data e o incidente que a originou. Regra que deixar de fazer sentido sai com justificativa no diário — não é apagada em silêncio._
