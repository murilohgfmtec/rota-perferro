# Relatório Interno de Testes — Rota Perferro

> **REGRA PERMANENTE DO PROJETO:** antes de QUALQUER alteração futura, este relatório deve ser lido como contexto (última base de regressão conhecida). Após cada alteração, os testes devem ser REEXECUTADOS (run_qa: lint + typecheck + build) e este arquivo atualizado com o resultado.
>
> Última execução: 2026-11-17 (rodada 12 — resumo financeiro do relatório e seleção múltipla de equipamentos na nova OS), versão 0.0.70.

---

## Como interpretar

- **Status:** ✅ OK · ⚠️ risco/dívida (funciona, mas frágil) · 🐞 bug · 💡 usabilidade
- **Severidade:** ALTA (quebra fluxo ou dados) / MÉDIA / BAIXA
- Evidência = arquivo/linha lidos na revisão estática desta rodada, ou comando executado.

---

## 1. Autenticação e controle de acesso

| Funcionalidade                           | Status | Evidência                                             | Severidade | Observação                                                                                                                          |
| ---------------------------------------- | ------ | ----------------------------------------------------- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Login (e-mail/senha) via PocketBase      | ✅ OK  | `src/pages/Login.tsx`, `src/contexts/AuthContext.tsx` | —          | Erros traduzidos por `getErrorMessage` (`src/lib/pocketbase/errors.ts`), importado por Login e UserManagementSection — não remover. |
| Perfis: admin / técnico / personalizados | ✅ OK  | `AuthContext.tsx` (role + `permissions`)              | —          | Matriz de permissões em `UserManagementSection.tsx` (`defaultPermissionsForProfile`).                                               |
| Técnico bloqueado de cadastros           | ✅ OK  | Menus/rotas filtrados por permissões de área          | —          | ⚠️ Validação é client-side; ver risco na nota abaixo.                                                                               |
| Técnico isolado às próprias OS           | ✅ OK  | Listagens filtram por `technician_id` para não-admin  | —          | —                                                                                                                                   |
| Técnico não altera responsável           | ✅ OK  | Só admin edita `technician_id`                        | —          | —                                                                                                                                   |
| Cancelar OS: só admin                    | ✅ OK  | Ação de cancelar condicionada a admin                 | —          | —                                                                                                                                   |
| OS Finalizada bloqueada para técnico     | ✅ OK  | Edição desabilitada quando `status === 'completed'`   | —          | —                                                                                                                                   |

**Risco:** ⚠️ MÉDIA — permissões validadas apenas no cliente (UI); reforço deve vir das API rules das collections no PocketBase. A revisar em rodada futura.

---

## 2. Painel / Calendário

| Funcionalidade                        | Status | Evidência                                                                  |
| ------------------------------------- | ------ | -------------------------------------------------------------------------- |
| Visões Dia / Semana / Mês             | ✅ OK  | `Dashboard.tsx`, `DayHourGrid.tsx`, `MonthGrid.tsx`, `src/lib/schedule.ts` |
| Arrastar OS para reagendar (só admin) | ✅ OK  | Drop habilitado apenas para admin                                          |
| Mini-calendário                       | ✅ OK  | `MiniMonthCalendar.tsx` (`toIsoDate`)                                      |
| Atividades pendentes                  | ✅ OK  | `PendingActivities.tsx`                                                    |
| Filtros (técnico/status)              | ✅ OK  | Seletores no Dashboard                                                     |

---

## 3. Ordens de Serviço (CRUD admin)

| Funcionalidade                                | Status | Evidência                                                                                                         |
| --------------------------------------------- | ------ | ----------------------------------------------------------------------------------------------------------------- |
| Criar/Editar/Excluir OS                       | ✅ OK  | `NewServiceOrder.tsx`, `ServiceDetail.tsx`, `serviceOrdersService`                                                |
| Código digitável com validação de duplicidade | ✅ OK  | Validação antes de salvar em `NewServiceOrder` · 💡 Melhoria futura: validação também no backend (unique + hook). |
| Múltiplos equipamentos                        | ✅ OK  | `button[role=checkbox]` por linha, 268x44 px no celular; 2 grava 2 e 3 grava 3 (rodada 9)                         |
| Valor da OS (`total_value`)                   | ✅ OK  | `parseCurrencyInput` (`labels.ts`)                                                                                |

---

## 4. Estados da OS

| Funcionalidade                                      | Status | Evidência                                                                                            |
| --------------------------------------------------- | ------ | ---------------------------------------------------------------------------------------------------- |
| Iniciar (gate da Preparação + foto ANTES do estado) | ✅ OK  | `ExecuteService.tsx`: modal abre antes de mudar status; `validatePreparation` exige respostas + foto |
| Pausar / Retomar                                    | ✅ OK  | Controles no cabeçalho da execução                                                                   |
| Finalizar direto (sem re-pedir preparação)          | ✅ OK  | Finalizar não abre/valida o questionário (decisão de 2026-11-10)                                     |
| Cancelar (só admin) + devolução de estoque          | ✅ OK  | `ServiceDetail`: cancelamento devolve estoque em todos os caminhos                                   |
| Status "atrasado"                                   | ✅ OK  | Badge derivado de data passada + status pendente                                                     |

⚠️ **BAIXA** — `handleCancelOrder` (`ServiceDetail.tsx:346`) aparenta ser código morto (sem referência no JSX). Confirmar e remover em rodada de limpeza (não alterado nesta rodada).

---

## 5. Execução do relatório (por equipamento)

| Funcionalidade                                    | Status | Evidência                                                                                                                                  |
| ------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Seções POR EQUIPAMENTO (sem blocos gerais soltos) | ✅ OK  | `EquipmentExecutionCard.tsx`                                                                                                               |
| Questionário por tipo de serviço e de equipamento | ✅ OK  | `questionnaireService` (target_type/service_type)                                                                                          |
| Parecer por equipamento                           | ✅ OK  | `technical_summary` por seção                                                                                                              |
| Peças com valores ajustáveis                      | ✅ OK  | `items_used` (price/quantity editáveis)                                                                                                    |
| Fotos por equipamento sem se apagarem mutuamente  | ✅ OK  | Append via `photos+` / `preparation_photos+` (PocketBase substitui listas por chave simples — nunca trocar FormData por JSON com arquivos) |
| Títulos por tipo (Exaustor ≠ Climatizador)        | ✅ OK  | `equipmentKindNoun` (`labels.ts`); "Execução por Climatizador" só se TODOS forem climatizadores                                            |
| Compressão de imagens e formatos                  | ✅ OK  | `imageCompressor.ts` (`validateImageFile`/`compressImage`)                                                                                 |

---

## 6. Salvamento do relatório

| Funcionalidade                                    | Status   | Evidência                                                                                                                                      |
| ------------------------------------------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Rascunho e finalizar                              | ✅ OK    | `serviceReportsService`                                                                                                                        |
| Campo real `checklist_preparation`                | ✅ OK    | Salvar via `PREPARATION_CHECKLIST_FIELD` e ler via `readPreparationChecklist` (aceita alias legado) — `src/lib/preparation.ts`                 |
| `preparation_photos` via FormData (`hasAnyFiles`) | ✅ OK    | `serviceReports.ts`: create/update mandam FormData sempre que houver qualquer arquivo (inclui `newPreparationPhotos`)                          |
| Concorrência de salvamento                        | ⚠️ MÉDIA | Salvamentos quase simultâneos podem sobrescrever `equipment_sections` inteiros (last-write-wins). Recomendação: lock/debounce por equipamento. |

---

## 7. Estoque

> 🔧 **CORRIGIDO em 2026-11-13 (rodada 4).** Esta seção dizia "OK" mas os achados abaixo eram 🐞. Ver "Correção dos bugs 3 e 4" ao final da seção.

| Funcionalidade nova / corrigida                          | Status | Evidência                                                                                                                                                                                       |
| -------------------------------------------------------- | ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Entrada de estoque SOMA o saldo em vez de duplicar linha | ✅ OK  | `Stock.tsx` `handleCreateStock` busca por `stockService.findEntry(catalog_item_id, stock_type, technician_id)` e faz `update(quantity: atual + entrada)`; aviso com o saldo resultante no modal |
| Índice único por destino                                 | ✅ OK  | migration `0018`: `idx_stock_unique_team (catalog_item_id) WHERE stock_type="team"` e `idx_stock_unique_tech (catalog_item_id, technician_id) WHERE stock_type="technician"`                    |
| Duplicados antigos consolidados                          | ✅ OK  | migration `0018` soma as linhas repetidas (mantém a mais antiga, soma `quantity`, maior `min_quantity`) antes de criar os índices                                                               |
| Editar saldo (quantidade, mínimo, local)                 | ✅ OK  | botão "Editar" no card → `stockService.update`; validado no preview (10 → 12, mín. 3 → 4)                                                                                                       |
| Excluir linha de estoque com confirmação                 | ✅ OK  | botão "Excluir" → modal de confirmação → `stockService.delete`; validado no preview                                                                                                             |
| Teste 8 un + 2 un no estoque geral                       | ✅ OK  | preview: saldo 8 → entrada de 2 → **10 un em uma única linha**                                                                                                                                  |

=======

| Funcionalidade                                     | Status | Evidência                                                                                        |
| -------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------ |
| Baixa ao salvar peças/produtos (delta idempotente) | ✅ OK  | `stockMovements.ts`: `applyStockDeltas` compara estado SALVO anterior vs novo — nunca por clique |
| Devolução ao remover/reduzir                       | ✅ OK  | Delta negativo devolve ao salvar (remoção é local)                                               |
| Devolução total ao cancelar/excluir OS             | ✅ OK  | `returnStockForReport` antes de apagar relatório/OS                                              |
| Serviços nunca dão baixa                           | ✅ OK  | Só `type: "product"` e `"part"` movimentam estoque                                               |
| Lista de estoque do técnico                        | ✅ OK  | `TechStockList`                                                                                  |

⚠️ **Risco MÉDIA** — delta calculado no cliente; salvamentos concorrentes podem aplicar deltas sobre valores desatualizados. Recomendação futura: mover delta para pb_hook transacional.

---

## 8. PDF do relatório

> 🔧 **CORRIGIDO em 2026-11-16 (rodada 7), versão 0.0.56.** O botão "Imprimir / Gerar PDF" abria `window.open('', '_blank')` + `document.write`: no computador abria uma aba, mas no celular a janela nascia com URL vazia (sem histórico) e sem botão de fechar; com o app instalado (PWA standalone) não havia nem barra do navegador — o técnico ficava preso e precisava fechar e reabrir o app. **Agora o relatório é uma rota autenticada do app**, sem `window.open` em lugar nenhum.

| Funcionalidade                    | Status       | Evidência e observação                                                                                                                                                                                                                |
| --------------------------------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Relatório como rota do app        | ✅ CORRIGIDO | `src/pages/ServiceReportPrint.tsx` em `/servicos/:id/relatorio`, registrada em `src/App.tsx` **fora** do `<Layout>` (sem menu lateral para sujar a impressão) e dentro do `ProtectedRoute` com área `service_orders`.                 |
| Botão da OS                       | ✅ CORRIGIDO | `ServiceDetail.tsx` / `handlePrintPdf()` passou a fazer `navigate('/servicos/:id/relatorio')`. Nenhuma chamada a `window.open` restou no código.                                                                                      |
| Voltar sem fechar o app           | ✅ CORRIGIDO | Voltar usa `navigate(-1)` e, quando não há histórico (link direto/recarregado), cai em `/servicos/:id`. Também há barra inferior fixa no celular.                                                                                     |
| Imprimir / Salvar PDF             | ✅ OK        | `window.print()` na própria página. `@media print` esconde a barra (`rpt-no-print`) e remove fundo escuro/sombra/largura da casca (`.rpt-page`, `.rpt-shell`, `.rpt-card`).                                                           |
| Aparência idêntica à de antes     | ✅ OK        | O miolo continua vindo de `src/lib/pdfReport.ts` (mesmo template, agora extraído por `buildReportBodyHtml`); o CSS é o mesmo, escopado em `.rpt-scope` em `src/lib/reportStyles.ts`. QR SVG, fotos, assinaturas e totais preservados. |
| Abrir o relatório não altera a OS | ✅ OK        | A rota só lê (`serviceOrdersService.getById`, `serviceReportsService.getByServiceOrder`, `equipmentsService.getById`); nenhuma escrita.                                                                                               |

⚠️ **BAIXA — limitação do iOS, não do sistema:** no iPhone com o app instalado (standalone), o iOS pode não abrir a janela de impressão via `window.print()` (regressão relatada no iOS 27; no Safari funciona). A tela detecta esse caso (`display-mode: standalone` + user agent iOS) e mostra uma dica com a saída (Compartilhar → Imprimir ou abrir no Safari). Não afeta o Android nem o navegador.

**Teste no preview (0.0.56):** login admin → `/servicos` → OS-2026-3432 → "Imprimir / Gerar PDF" → navegou para `/servicos/4uaggsb3w27gejk/relatorio`, relatório renderizado (7 imagens: logo, QR por equipamento, fotos), título da aba "Relatório OS-2026-3432", barra de ações presente; "Voltar" retornou para `/servicos/4uaggsb3w27gejk` (a OS) sem sair do app. **Não publicado** — aguarda aprovação do Murilo.

| Funcionalidade                                           | Status | Evidência                                                                                                                                     |
| -------------------------------------------------------- | ------ | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Logo completa sobre fundo claro                          | ✅ OK  | `.logo-box` branco no header azul; asset local em `src/assets/`                                                                               |
| Preparação com respostas ANTES dos blocos de equipamento | ✅ OK  | Ordem: `preparationHtml` → `equipmentsBlocksHtml` → legado → resumo → assinaturas                                                             |
| Blocos por equipamento com QRCode                        | ✅ OK  | `equipment-section-box` + `generateQRCodeSvg` (página pública)                                                                                |
| Valores / subtotais / total                              | ✅ OK  | Total único = `total_value` + peças (`VALOR TOTAL DO SERVIÇO`); confirmado R$ 2.320,00 para OS 320 + peças 2.000                              |
| Fotos com tag                                            | ✅ OK  | Preparação e por equipamento, com legenda/index · 💡 contador "Fotos Anexadas" usa só o campo `photos` — pode divergir do total real (BAIXA). |
| Assinatura (cliente + técnico)                           | ✅ OK  | `customer_signature` (data URL) + nome/doc                                                                                                    |
| Tudo em português                                        | ✅ OK  | Nenhum texto em inglês no template                                                                                                            |

---

## 9. Página pública do QRCode

| Funcionalidade                   | Status | Evidência                                                                                                            |
| -------------------------------- | ------ | -------------------------------------------------------------------------------------------------------------------- |
| Histórico por equipamento        | ✅ OK  | `PublicEquipmentHistory.tsx`                                                                                         |
| Questionário daquele equipamento | ✅ OK  | Filtra `equipment_sections` por `equipment_id`                                                                       |
| Peças trocadas + parecer técnico | ✅ OK  | `items_used` por equipamento + `technical_summary` · 💡 recomendação: estado vazio amigável quando não há histórico. |

---

## 10. Clientes e equipamentos

| Funcionalidade                                   | Status | Evidência                                                     |
| ------------------------------------------------ | ------ | ------------------------------------------------------------- |
| CRUD clientes                                    | ✅ OK  | `ClientsList`/`ClientDetail`, `clientsService`                |
| CRUD equipamentos                                | ✅ OK  | `ClientDetail`, `equipmentsService`                           |
| Tipos restritos (Portátil/Parede/Teto, Exaustor) | ✅ OK  | `ALLOWED_EQUIPMENT_TYPES` (`types/database.ts`)               |
| QRCode PNG (só admin)                            | ✅ OK  | `downloadQRCodePng` (`qrcode.ts`), botão condicionado a admin |

---

## 11. Catálogo

> 🔧 **CORRIGIDO em 2026-11-13 (rodada 4).** Esta seção dizia "OK", mas editar e excluir não existiam na UI (bug 1 e 2).

| Funcionalidade                                                  | Status | Evidência                                                                                                                                                                          |
| --------------------------------------------------------------- | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Criar item                                                      | ✅ OK  | `Catalog.tsx` modal de criação                                                                                                                                                     |
| EDITAR item (nome, tipo, SKU, unidade, preço, custo, descrição) | ✅ OK  | botão "Editar" → mesmo modal pré-preenchido → `catalogService.update`; validado no preview (preço 150 → 160)                                                                       |
| EXCLUIR com confirmação e checagem de vínculos                  | ✅ OK  | `catalogService.getUsage` consulta `stock_items` e `service_reports` (items_used/equipment_sections) antes; com vínculo a exclusão é BLOQUEADA e a UI oferece "Desativar item"     |
| DESATIVAR / reativar (`active`)                                 | ✅ OK  | campo `active` criado na migration `0018`; filtro Ativos/Inativos/Todos na lista; `catalogService.getParts/getActive` filtram `active = true` nos seletores de estoque e orçamento |
| Permissões                                                      | ✅ OK  | `canEdit`/`canDelete('catalog')` do `AuthContext` condicionam os botões; API rules já cobriam                                                                                      |

=======

| Funcionalidade                         | Status | Evidência                       |
| -------------------------------------- | ------ | ------------------------------- |
| CRUD produtos/peças/serviços com preço | ✅ OK  | `Catalog.tsx`, `catalogService` |

---

## 12. Configurações

| Funcionalidade                                                    | Status | Evidência                                  |
| ----------------------------------------------------------------- | ------ | ------------------------------------------ |
| Usuários com matriz de permissões                                 | ✅ OK  | `UserManagementSection.tsx` (AREAS_CONFIG) |
| Questionários personalizados (preparação / serviço / equipamento) | ✅ OK  | `Settings.tsx` + `questionnaireService`    |

---

## 13. Usabilidade e clareza 💡

Nenhum texto em inglês encontrado nas telas ou no PDF. Achados registrados para próximas rodadas (**não alterados nesta rodada**, por restrição da tarefa):

1. 💡 BAIXA — `ServiceDetail.tsx:346` `handleCancelOrder` aparenta não ser chamado: confirmar e remover em limpeza futura (código morto confunde manutenção).
2. 💡 BAIXA — PDF/Resumo: contador "Fotos Anexadas" conta só `report.photos`, divergindo do total (preparação + equipamentos). Recomendação: somar todas as fontes ou rotular "Fotos gerais".
3. 💡 BAIXA — Página pública do QRCode: sem histórico, a tela pode parecer vazia/quebrada. Recomendação: estado vazio com mensagem clara.
4. 💡 BAIXA — `NewServiceOrder`: duplicidade de código validada só no cliente; dois admins podem salvar o mesmo código. Recomendação: índice único + hook no backend.
5. 💡 BAIXA — Modais de Preparação/execução têm textos explicativos longos; encurtar em rodada de UX. Rótulos entre telas estão consistentes (Climatizador/Equipamento já unificados por `equipmentKindNoun`).

---

## 14. Base de regressão (o que passou — manter intacto)

- Login + tradução de erros (`src/lib/pocketbase/errors.ts` — `Login` e `UserManagementSection` importam-no; removê-lo quebra o build).
- Gate da Preparação ao **Iniciar** (respostas + foto obrigatórias); Finalizar NÃO re-pede preparação.
- Campo real `checklist_preparation` (nunca o alias `preparation_checklist`); leitura tolerante ao alias legado.
- Arquivos SEMPRE via FormData com `hasAnyFiles` (create/update); append de fotos via `photos+` / `preparation_photos+` (chave simples SUBSTITUI a lista no PocketBase).
- Baixa de estoque por DELTA (estado salvo vs novo); devolução total em cancelamento/exclusão (`returnStockForReport`); serviços nunca movimentam estoque.
- Seções de execução por equipamento; `equipmentKindNoun` para títulos (Exaustor ≠ Climatizador).
- PDF: logo em caixa branca; Preparação antes dos blocos de equipamento; QRCode por equipamento; subtotais por equipamento.
- `ALLOWED_EQUIPMENT_TYPES` restrito; QRCode PNG só admin.
- Técnico: isolado às próprias OS, sem cadastros, sem alterar responsável, bloqueado em OS finalizada.

---

## 15. Aplicativo instalável no celular (PWA)

> 🔧 **IMPLEMENTADO em 2026-11-16 (rodada 5), versão 0.0.51.** Nada de regra de negócio foi alterado.

| Funcionalidade              | Status | Evidência                                                                                                                                                                    |
| --------------------------- | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Manifest do aplicativo      | ✅ OK  | `public/manifest.json` — name, short_name, start_url `/`, scope `/`, display `standalone`, `theme_color #121926`, `background_color #0d131f`, atalhos para `/servicos` e `/` |
| Instalação no Android       | ✅ OK  | ícones `192x192` e `512x512` PNG + `512x512` maskable; Chrome exige 192 e 512 para instalar                                                                                  |
| Instalação no iPhone        | ✅ OK  | `<link rel="apple-touch-icon" sizes="180x180">` + `apple-mobile-web-app-capable`; iOS 16.4–18 exige `display: standalone` (presente)                                         |
| Ícone vetorial              | ✅ OK  | `public/icons/app-icon.svg` (texto puro), declarado como `any` e `maskable`                                                                                                  |
| Ícones PNG                  | ✅ OK  | servidos por `public/sw.js` a partir de base64 (ver nota abaixo) — `GET /icons/icon-192.png` devolve 200 `image/png` 1423 bytes                                              |
| Service worker              | ✅ OK  | `public/sw.js`, registrado em `src/lib/pwa.ts` via `src/main.tsx`; verificado no Chrome: `scope=/`, `controller` ativo                                                       |
| Cache offline               | ✅ OK  | navegação em rede-primeiro com queda para o shell; estáticos em cache-primeiro                                                                                               |
| Dados nunca em cache        | ✅ OK  | `/api` e `/backend` e requisições de outro domínio saem do worker; nenhum dado de cliente fica no cache                                                                      |
| Botão "Instalar aplicativo" | ✅ OK  | `src/components/InstallAppButton.tsx` no menu lateral (desktop) e no menu do celular; abre o convite nativo ou mostra o passo a passo no iPhone                              |
| Dispensa do convite         | ✅ OK  | "Não mostrar novamente" grava `rota.pwa.install-dismissed` no `localStorage`                                                                                                 |
| Sessão e telas com dados    | ✅ OK  | login, painel e `/estoques` conferidos no preview com o worker ativo                                                                                                         |

**Nota técnica (limite da ferramenta):** o editor deste projeto grava apenas arquivo de texto e **remove qualquer conteúdo com prefixo `data:`** (testado: o valor chegou vazio no arquivo servido). Por isso os PNG do aplicativo não podem ser arquivos soltos nem data URL no manifest: ficam em base64 dentro de `public/sw.js` e são entregues como `image/png`. Ao trocar o ícone no futuro, troque o SVG `public/icons/app-icon.svg` (é o principal) e, se quiser trocar o PNG do Android, atualize os blocos `PNG_ICONS` do `sw.js` e suba a versão do `CACHE`.

⚠️ **BAIXA** — o convite nativo de instalação (`beforeinstallprompt`) depende do navegador e de heurística de uso (tempo na página e uma interação); não é possível disparar por teste automatizado. O caminho por menu do navegador continua funcionando em qualquer caso.

---

## 15.1 Filtro por tipo de equipamento (rodada 11 — 2026-11-17)

**Pedido:** em Clientes & Equipamentos, filtrar por tipo (parede, teto, portátil, exaustor). Versão **0.0.74**.

| Item                  | Detalhe                                                                                                                                                                                                           |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Arquivo               | `src/pages/ClientsList.tsx`                                                                                                                                                                                       |
| Opções                | Montadas a partir dos dados reais (`equipments.type`), cada uma com a contagem. Ordem fixa: **Parede, Teto, Portátil, Exaustor**; tipo fora dessa lista aparece depois, para nenhum equipamento ficar sem filtro. |
| Tipo extra encontrado | Existe **1 "Climatizador Evaporativo"** no banco, que não estava no pedido. Entrou como quinta opção — sem ele, esse equipamento ficaria sem como ser filtrado.                                                   |
| Comportamento         | "Todos" mostra todos os clientes. Com um tipo escolhido, aparecem só os clientes que têm equipamento daquele tipo, e o cartão lista apenas esses equipamentos, com o selo "N de TOTAL".                           |
| Com a busca           | Filtro de tipo e busca por nome/CNPJ/cidade se somam (E lógico).                                                                                                                                                  |
| Celular               | Botões com quebra de linha e área de toque de 44px. A primeira versão usava fileira rolável, mas "Portátil" ficava cortado no fim da tela — trocado para quebra.                                                  |
| Modelo de dado        | `equipments.type` é **texto livre**, não select: os valores vêm como "Climatizador de Parede". O rótulo exibido é encurtado por `typeLabel()`.                                                                    |

### Verificação executada (0.0.74)

Cliquei em cada opção no preview a 390x844 e comparei com consulta direta ao banco:

| Tipo        | Clientes na tela | Clientes no banco | Equipamentos |
| ----------- | ---------------- | ----------------- | ------------ |
| Parede      | 21               | 21 ✅             | 49           |
| Teto        | 7                | 7 ✅              | 15           |
| Portátil    | 2                | 2 ✅              | 8            |
| Exaustor    | 4                | 4 ✅              | 6            |
| Evaporativo | 1                | 1 ✅              | 1            |

Botões: 6 opções, 3 linhas, 44px de altura cada, nenhuma cortada, sem rolagem horizontal.

### Suíte automatizada nesta versão

**45/45 na API** e **12/12 na interface** (57/57, nenhum pulado). Ajustes feitos na suíte para ela medir o app, e não o ambiente:

- Preview passou a vir **sem nenhuma OS** após os builds → o teste agora **pula** (SKIP) em vez de falhar quando falta dado, e nesta execução criei uma OS temporária (`QA-TESTE-0001`) para exercitar cabeçalho e relatório, **apagada no fim** (204).
- "Salvar usuário" passou a escolher um usuário **com e-mail**: o preview tem 3 sem e-mail e o campo é obrigatório, então o navegador bloqueava o envio (comportamento correto do app).
- Cabeçalho da OS passou a procurar o número **lido do banco**, não o padrão `OS-AAAA-`.

**Fora do escopo:** não alterei o cadastro de equipamento (o tipo continua texto livre) nem a ficha do cliente.

---

## 15.2 Questionário do equipamento sumindo do PDF (rodada 13 — 2026-11-18)

**Sintoma relatado:** o PDF do relatório não mostrava o questionário respondido de cada equipamento. Versão **0.0.76**.

### Causa raiz (confirmada com dados reais)

Não era o PDF — o dado estava sendo **apagado do banco** no salvamento.

Em `src/pages/ExecuteService.tsx`, depois de salvar o relatório, existe uma **segunda gravação** cujo único objetivo é vincular os nomes de arquivo das fotos recém-enviadas às seções de equipamento. Essa segunda gravação **reconstruía a seção inteira** com apenas `equipment_id`, `equipment_code`, `equipment_name`, `technical_summary`, `items_used` e `photos` — sem `checklist_data`, sem `questionnaire_name` e sem `equipment_type`.

Como o PocketBase grava o campo `equipment_sections` inteiro, o resultado era: **toda OS que levava ao menos uma foto perdia o questionário respondido** de todos os equipamentos. O PDF estava correto: recebia a seção já sem o checklist. OS sem foto mantinham o questionário — por isso o defeito parecia intermitente.

### Correção

A segunda gravação agora repete `checklist_data` (`equipmentChecklists[eq.id]`), `questionnaire_name` (`equipmentTplNames[eq.id]`) e `equipment_type` (`eq.type`), junto com as fotos.

### Verificação executada (0.0.76)

| Passo                                                                  | Resultado                                                                                   |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Relatório montado pela API com questionário de 3 itens por equipamento | PDF gerado continha os 3 itens nos 3 equipamentos ✅                                        |
| OS com um único `equipment_id` (formato antigo)                        | PDF também mostrava o questionário ✅                                                       |
| Respostas dadas pela tela, salvas como rascunho                        | Banco gravou 4/4 itens respondidos por equipamento ✅                                       |
| **OS com foto + questionário respondido** (o cenário do bug)           | Antes: seção perdia o checklist. Depois: **4 itens respondidos + 1 foto na mesma seção** ✅ |
| PDF dessa OS com foto                                                  | "QUESTIONÁRIO DE AVALIAÇÃO TÉCNICA" + "FOTOS DO CLIMATIZADOR (1)" na mesma seção ✅         |

**Limpeza:** as 4 OS de teste criadas (`QA-*`) e seus relatórios foram **apagados** ao fim. Coleções `service_orders` e `service_reports` voltaram a 0 registros.

**Fora do escopo:** relatórios já salvos antes da correção continuam sem o questionário no banco — a correção impede a perda a partir de agora, mas não ressuscita dado que já foi apagado. Se houver OS antigas nessa situação, o questionário precisa ser respondido de novo na execução.

---

## 15.3 Auditoria de segurança e correções (rodada 14 — 2026-11-18)

Versões **0.0.81 / 0.0.82** (preview). Aprovado pelo Murilo antes de aplicar.

| #   | Falha                                                                                                                                      | Correção                                                                                         | Teste                                                                                                                                                  |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | `Technicians.tsx` criava técnico com senha fixa `Skip@Pass`, escrita no bundle; `AuthContext` tinha `switchAccountQuick` com a mesma senha | Senha vazia, obrigatória, mín. 8 caracteres; `switchAccountQuick` removido                       | 0 ocorrências de `Skip@Pass` e `switchAccountQuick` no bundle novo                                                                                     |
| 2   | `users.updateRule = @request.auth.id != ''` — qualquer logado editava qualquer usuário e o próprio `role`                                  | admin tudo; cada um edita só a si, com `role`/`permissions`/`active` em `:changed = false`       | Técnico tentando virar admin, editar outro usuário ou se dar permissão: **404 nos três**. Editar o próprio nome/telefone: 200. Admin editar outro: 200 |
| 3   | `equipments` pública — 79 equipamentos sem login                                                                                           | Coleção exige login; QR usa `GET /backend/v1/publico/equipamento/{codigo}` com campos escolhidos | Sem login: 79 → **0**. Página do QR abre e mostra o aparelho                                                                                           |
| 4   | `permissions.service_orders.view` fora da regra de OS                                                                                      | Incluído em list/view; `service_reports` segue o acesso da OS                                    | Tela de OS do perfil custom agora casa com o banco                                                                                                     |
| 5   | `active` não bloqueava login                                                                                                               | `onRecordAuthWithPasswordRequest` em `acesso_publico.js`, declarando a coleção `'users'`         | Desativado: 400 "Conta desativada". Reativado: entra. Admin: entra                                                                                     |
| 6   | Senha do admin em texto puro na migration `0013`                                                                                           | **Não corrigido** — depende de trocar a senha do admin (decisão do dono)                         | —                                                                                                                                                      |

**Também nesta rodada:** `PublicEquipmentHistory.tsx` foi reescrita para consumir o hook público. A versão pública deixou de exibir nome do cliente, peças trocadas com quantidade, questionário com observações e assinatura — informação que qualquer pessoa com o QR lia.

**Ainda aberto:** trocar a senha do admin `perferromanutencao@gmail.com`.

---

## 15.4 Troca de senha e edição de usuário (rodada 15 — 2026-11-18)

**Sintoma relatado:** ao tentar trocar a senha pela tela, o erro `oldPassword: não pode ficar em branco`. Versões **0.0.85 / 0.0.86 / 0.0.87**.

### Duas causas, não uma

**(a) Todos os e-mails vinham ocultos.** O PocketBase esconde `email` das respostas quando `emailVisibility = false` — exceto para o próprio usuário e para o superusuário. A tela carregava a lista de usuários com `email` vazio, abria o formulário sem e-mail e o salvamento era recusado por campo obrigatório. **O erro aparecia como problema de senha, mas travava qualquer edição de qualquer usuário.** Corrigido na migração `0022_email_visivel_admin.js` (SQL em massa, sem disparar hooks um a um).

**(b) O PocketBase exige `oldPassword` em QUALQUER troca de senha** — inclusive quando o admin redefine a senha de outra pessoa. Por isso não havia como resetar senha esquecida. Corrigido com duas rotas em `pocketbase/hooks/usuarios_senha.js`:

- `POST /backend/v1/usuarios/senha` — admin redefine a senha de **outro** (usa `setPassword` no servidor);
- `POST /backend/v1/usuarios/minha-senha` — o próprio usuário troca a sua, **exigindo a senha atual**.

A tela passou a chamar essas rotas em vez de mandar `password` no update do registro (era isso que derrubava o salvamento inteiro).

### Testes executados

| Caso                                                | Resultado                                                                  |
| --------------------------------------------------- | -------------------------------------------------------------------------- |
| Admin redefine a senha de outro, sem saber a atual  | 200, e o usuário logou com a nova ✅                                       |
| Técnico tentando redefinir a senha de outro         | **403, bloqueado** ✅                                                      |
| Própria senha com a senha atual errada              | **400, bloqueado** ✅                                                      |
| Própria senha com a senha atual correta             | 200, login funciona ✅                                                     |
| Salvar sem preencher a senha atual na própria conta | mensagem clara: "Informe a senha atual para trocar a sua própria senha" ✅ |
| **Redefinir senha de outro usuário pela TELA**      | toast "senha redefinida", senha nova funciona, antiga recusada ✅          |
| Técnico logado listando usuários                    | vê **apenas a si mesmo** (1 item), sem e-mail de terceiros ✅              |
| Usuários sem login                                  | 0 registros ✅                                                             |

**Efeito colateral positivo:** a edição de qualquer usuário voltou a funcionar — nome, telefone, veículo, perfil e status. O problema nunca foi só a senha.

---

## 15.5 Sessão velha mostrava o sistema VAZIO (rodada 16 — 2026-11-18)

**Sintoma relatado:** depois de trocar a própria senha, o sistema apareceu sem clientes, equipamentos, histórico, catálogo e estoque — parecia que tudo tinha sido apagado. Ao sair e entrar com a senha nova, os dados voltaram. Versões **0.0.89 / 0.0.90**.

### Não houve perda de dado

Confirmado: as coleções continuavam íntegras. O equipamento `1` continuava com o local "Academia Strong Lion", o `1036AB` com "MERCADO REAL", o `1002AC` com "CORT LASER INDUSTRIA". Nada foi apagado — nem por mim, nem pelo sistema.

### A causa (reproduzida em laboratório)

O PocketBase responde **200 com lista vazia** — e NÃO 401 — quando recebe um token inválido numa coleção cujas regras permitem leitura pública/por sessão. Reproduzido com token falso: `clients`, `equipments`, `catalog_items` e `stock_items` retornaram `200` com `totalItems: 0`.

Ao trocar a senha, o token da sessão aberta deixa de valer. Como `authStore.isValid` só compara a data de expiração no relógio local, o app **continuava se achando logado** e todas as telas carregavam vazias. Sair e entrar de novo renovava o token e tudo voltava.

**Agravante que era meu:** até a 0.0.88 o app nunca conferia a sessão no servidor. A troca de senha (que eu entreguei na 0.0.88) tornou esse caminho fácil de atingir pela primeira vez.

### Correção

1. `src/contexts/AuthContext.tsx` — na abertura, chama `authRefresh()` para validar o token **no servidor**. Se falhar, limpa a sessão e vai para `/login?sessao=expirada`. Não depende mais do relógio local.
2. `src/lib/pocketbase/client.ts` — `afterSend` derruba a sessão em qualquer 401, para o caso de o token vencer no meio do uso.
3. `src/pages/Login.tsx` — mostra o aviso "Sua sessão expirou. Nenhum dado foi perdido — entre novamente com a senha nova."

### Teste

Token inválido injetado no `localStorage` + abrir `/clientes`:

| Antes                                                   | Depois                                                 |
| ------------------------------------------------------- | ------------------------------------------------------ |
| Ficava em `/clientes`, menu completo, **zero clientes** | Vai para `/login?sessao=expirada`, com o aviso visível |

---

## 15.6 Comportamento SEM INTERNET (rodada 17 — 2026-11-18)

Testado desligando a rede no navegador contra a produção. Versão **0.0.92**.

### O que já funcionava

- **O app abre offline.** O service worker (`public/sw.js`) guarda o HTML, o JS, o CSS e o manifest, e serve a navegação a partir do cache quando a rede falha. Confirmado: com `navigator.onLine === false`, a tela de login abriu normalmente.
- **A sessão não cai por falta de rede** (depois da correção abaixo).

### O que NÃO funciona offline — e é o ponto principal

**Nada que dependa do banco funciona offline.** O service worker tem uma regra explícita de segurança: **nunca cacheia `/api` nem `/backend`**. O comentário no arquivo explica o motivo: dado de cliente e login sempre vão à rede. A consequência prática para o técnico é:

| Ação                         | Offline                                                                        |
| ---------------------------- | ------------------------------------------------------------------------------ |
| Abrir o app instalado        | ✅ funciona (vem do cache)                                                     |
| **Fazer login**              | ❌ falha — o login é uma chamada ao servidor ("Não foi possível entrar")       |
| Ver a lista de OS            | ❌ lista vazia ("Nenhuma ordem de serviço encontrada")                         |
| Abrir uma OS                 | ❌ não carrega                                                                 |
| **Iniciar uma OS**           | ❌ não salva                                                                   |
| Preencher o relatório        | ❌ o formulário abre, mas salvar/finalizar não vai ao servidor                 |
| **Gerar o PDF do relatório** | ❌ o relatório depende de dados do servidor; a rota abre mas fica sem conteúdo |

### Regressão encontrada e corrigida nesta rodada

A conferência de sessão que entrou na **0.0.90** chamava `authRefresh()`, que exige rede. Sem internet, a chamada falhava e o app derrubava a sessão e mandava o técnico para o login — **onde ele também não conseguiria entrar**. Ou seja: o app expulsava o usuário justamente na situação em que ele mais precisa dele.

Corrigido em `src/contexts/AuthContext.tsx`: a função `ehFalhaDeRede()` separa "o servidor recusou o token" (401/403 → derruba a sessão) de "não deu para falar com o servidor" (sem rede, `TypeError`, 5xx → **mantém a sessão**).

**Teste:** token válido injetado + rede desligada + abrir `/servicos` → permaneceu em `/servicos`, com o menu e o nome do usuário, **sem** ser redirecionado para o login.

### Conclusão honesta

Hoje o app é **online-first**: abre offline, mas não opera offline. Para o técnico em campo sem sinal — que é o cenário realista — isso significa que ele **precisa de internet para trabalhar**. Fazer o app funcionar de verdade offline exigiria uma fila local (IndexedDB) com sincronização: as OS do dia baixadas ao abrir, as respostas salvas no aparelho e enviadas quando a rede voltar, e o PDF gerado a partir do dado local.

---

## 15.7 Trabalho offline — primeira etapa (rodada 18 — 2026-11-18)

Versões **0.0.94 / 0.0.95**. Aprovado pelo Murilo com a premissa de que **um único técnico é responsável por cada OS** (não há edição simultânea da mesma ordem por duas pessoas).

### Premissa registrada

O sistema já garante isso por desenho: `service_orders.technician_id` define um responsável, e a regra de leitura é `admin || technician_id = @request.auth.id`. Consequência: não existe merge de campos nem disputa de "quem vence" na mesma OS.

Riscos que **permanecem** e que o código trata:

1. **Mesmo técnico em dois aparelhos** (celular + tablet): cada OS guardada carrega `baseUpdated`, o `updated` do servidor no download. No envio, se o servidor estiver com outro `updated`, a gravação é **recusada** e vira conflito para decisão humana — nunca sobrescreve escondido.
2. **Admin editando no painel** enquanto o técnico está offline: mesmo mecanismo do item 1.
3. **Armazenamento do navegador apagado** (limpeza de dados, troca de aparelho): perda local real. Mitigação é enviar assim que houver rede.

### O que foi construído

| Arquivo                           | O que faz                                                                                                                    |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `src/lib/offline.ts`              | IndexedDB: guarda a cópia da OS + relatório, e a fila de envio (uma entrada por OS)                                          |
| `src/lib/offlineSync.ts`          | Baixa as OS do técnico e envia a fila, conferindo `baseUpdated` antes de gravar                                              |
| `src/components/OfflinePanel.tsx` | Aviso na lista de OS: quantas guardadas, quantas pendentes, se está sem internet; botões "Baixar minhas OS" e "Enviar agora" |

Comportamentos:

- ao voltar a rede (`evento online`), a fila é enviada sozinha, em silêncio;
- o download é **manual** de propósito: consome dados do celular do técnico e ele escolhe a hora;
- OS finalizada ou cancelada não é baixada (já foi enviada).

### Verificado

- `lint` + `typecheck` + `build` limpos nas duas versões.
- IndexedDB disponível no navegador de teste: gravação e leitura de OS + fila conferidas.
- Painel presente no bundle publicado do preview (`Baixar minhas OS`, `OS guardada`, `Sem internet`, `rota-perferro-offline`).

### O que AINDA NÃO funciona offline (próxima etapa)

1. **Login sem internet** — continua exigindo rede. Sem sessão válida o técnico não entra. Resolver isso exige guardar o token por mais tempo e aceitar entrar offline com a sessão anterior.
2. **Abrir a OS pela cópia local** — a tela de execução ainda lê do servidor. Falta um caminho: "sem rede, abrir a cópia baixada".
3. **Salvar o relatório offline** — a fila já existe, mas a tela de execução ainda não enfileira.
4. **PDF offline** — o PDF usa QR de `api.qrserver.com` (serviço externo) e fotos por URL do servidor. Sem rede, sai sem QR e sem fotos.

**Nada disso está publicado** — a etapa atual vive no preview.

---

## 15.8 ITEM 1 do offline — TESTADO E APROVADO (2026-11-18)

Versão **0.0.99** no preview. Este item passou no teste real, com a rede desligada no navegador.

### O que o item 1 entrega

O técnico abre a OS **sem internet**, a partir da cópia guardada no aparelho.

### Defeito encontrado no primeiro teste (e corrigido)

O primeiro download gravava a OS **sem nenhuma seção de equipamento e sem questionário** — o `equipment_sections` vinha vazio, porque o questionário não existe no registro do relatório até o técnico salvar; ele é resolvido a partir dos templates. Resultado: a OS abria offline, mas sem nada para responder — o técnico não conseguiria trabalhar.

Corrigido em `offlineSync.baixarOrdem`: o download agora resolve o questionário de cada equipamento (e o de preparação), guardando-o **já respondível** na cópia local.

### Teste executado (rede desligada)

| Passo                                         | Resultado                                                                                             |
| --------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Login, painel "Baixar minhas OS"              | 1 OS baixada ✅                                                                                       |
| Conteúdo da cópia local                       | 2 seções, **4 itens em cada**, template "Checklist Manutenção Preventiva", preparação com 4 itens ✅  |
| Rede desligada (`navigator.onLine === false`) | ✅                                                                                                    |
| Abrir `/servicos/{id}/executar`               | Abriu pela cópia, com o aviso âmbar "Aberto pela cópia do aparelho" ✅                                |
| Número da OS na tela                          | QA-OFF-0001 ✅                                                                                        |
| Questões do questionário visíveis             | "LIMPEZA DAS PLACAS EVAPORATIVAS E RESERVATÓRIO", "ENCANAMENTOS E BOMBAS D'ÁGUA", "HÉLICE E GRADE" ✅ |
| Botões Conforme/Irregular                     | 8 pares (2 equipamentos × 4 itens) ✅                                                                 |

### O que AINDA não funciona neste item (é o item 2)

Clicar em **"Salvar Rascunho" sem rede não mostra erro e não salva**: a tela ainda chama o servidor. O botão responde, nada acontece e nada avisa — comportamento pior que um erro, porque o técnico acha que salvou. **Isso é exatamente o que o item 2 resolve.**

**Não publicado** — segue no preview até o ciclo offline fechar.

---

## 15.9 ITEM 2 do offline — salvar o relatório no aparelho (2026-11-18)

Versão **0.0.104** no preview. Testado com a rede desligada.

### O problema que existia

Apertar "Salvar Rascunho" sem rede **não fazia nada e não avisava**. O botão respondia, o `catch` engolia o erro de rede e a tela ficava igual. O técnico achava que tinha salvado e perdia o serviço inteiro ao sair. Pior que um erro, porque um erro ele veria.

### O que o item 2 entrega

Sem rede, o relatório é gravado **no aparelho** e enfileirado para envio:

1. grava na cópia local, então reabrir a OS mostra o conteúdo preenchido;
2. enfileira o envio com o `baseUpdated` da cópia;
3. avisa em texto claro: _"Salvo no aparelho. Ainda não foi enviado — o sistema envia sozinho quando a internet voltar."_

Se o técnico mandou **finalizar** offline, o status também vai junto no mesmo envio (uma entrada por OS — duas entradas separadas fariam a segunda parecer "conflito", porque a primeira já muda o `updated` no servidor).

O envio acontece **ao abrir o app** e **ao abrir a OS**, não só pelo evento `online` do navegador — que nem sempre dispara ao trocar de rede ou sair do modo avião.

### Teste executado (rede desligada)

| Passo                                               | Resultado                                          |
| --------------------------------------------------- | -------------------------------------------------- |
| Abrir a OS offline, marcar itens, "Salvar Rascunho" | Aviso correto: "Salvo no aparelho..." ✅           |
| Fila local                                          | 1 entrada, tipo `relatorio` ✅                     |
| Cópia local marcada como pendente                   | `_offlinePendente: true`, 4/4 e 4/4 respondidos ✅ |
| Religar a rede e abrir o app                        | Fila zerada **sem ação manual** ✅                 |
| Relatório no servidor                               | 1 registro, **2 seções com 4 itens cada** ✅       |

### Correção de uma afirmação falsa minha

A primeira versão do aviso dizia _"As fotos vão junto nesse envio"_. **Não iam**: as fotos tiradas offline ficam só no aparelho. Corrigi o texto para avisar o contrário — fotos offline não sobem automaticamente e precisam ser tiradas de novo com internet. Isso continua como pendência real do modo offline.

---

## 15.10 ITEM 3 do offline — entrar no app sem internet (2026-11-18)

Versão **0.0.107** no preview. Testado com a rede desligada e token vencido.

### O problema

O técnico chega ao cliente, o token do PocketBase vence, o celular perde sinal — e ele fica **fora do app**, porque o login exige rede para conferir a senha. Todo o trabalho offline dos itens 1 e 2 ficava inacessível.

### O que o item 3 entrega

`src/lib/sessaoOffline.ts` guarda no aparelho, a cada login **confirmado pelo servidor**, o perfil do usuário e a data. Sem rede, o app aceita abrir com esse perfil dentro de uma janela de **30 dias**, e mostra no topo: _"Modo offline. Sem internet: você pode abrir as OS guardadas e preencher. O envio acontece quando a rede voltar. Acesso offline válido por N dias."_

### Decisões de segurança (deliberadas)

- Guarda o **perfil** (nome, papel, permissões), nunca a senha nem o hash.
- Janela curta e contada do último login validado; vencida, a credencial é apagada.
- **Sair do sistema apaga o acesso offline** — aparelho compartilhado não fica com acesso aberto.
- **Limite honesto:** se o usuário for desativado no painel, o aparelho não descobre isso offline. A próxima conexão corrige. Por isso a janela é limitada e o app sempre avisa que está offline.
- A fila de envios pendentes sobe **no próximo login válido**, não só no evento `online`: sem isso, a fila ficaria presa para sempre quando o token vencesse durante o trabalho offline.

### Teste executado

| Passo                                                          | Resultado                                                                 |
| -------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Login com rede                                                 | Entrou e guardou o perfil no aparelho ✅                                  |
| Baixar minhas OS                                               | 1 OS guardada ✅                                                          |
| **Token forçado a vencer** (`exp` no passado) + rede desligada | Abriu `/servicos` **logado**, com o aviso "Modo offline ... 30 dia(s)" ✅ |
| Abrir a OS nesse estado                                        | Abriu pela cópia, questionário completo, 8 botões Conforme/Irregular ✅   |
| Salvar offline nesse estado                                    | "Salvo no aparelho..." e fila com 1 entrada ✅                            |
| Religar a rede (token ainda vencido)                           | Vai para o login — correto, o token venceu de verdade ✅                  |
| Login válido                                                   | **Fila zerada sem ação manual**; servidor recebeu 2 seções × 4 itens ✅   |

### Pendência que continua

**Fotos offline não sobem** — ficam só no aparelho. Será tratado junto com o item 4 (PDF), porque os dois dependem de guardar arquivo localmente.

---

## 15.11 ITEM 4 do offline — PDF completo sem internet (2026-11-18)

Versão **0.0.117** no preview. Testado com a rede desligada.

### Decisão do dono que simplificou o item

O Murilo decidiu: **o QR sai do PDF**. O mesmo QR já existe no cadastro do equipamento em Clientes & Equipamentos, que é de onde ele é impresso e colado no aparelho. No PDF, o que importa é o equipamento estar identificado sem ambiguidade.

Isso removeu a parte mais arriscada (gerar QR local) e eliminou a dependência de `api.qrserver.com`, que deixava um espaço vazio no relatório sem rede.

### Identificação dos equipamentos no PDF

Cada seção agora traz:

- `EQUIPAMENTO #N` e `TAG: <código>` em destaque;
- tipo, nome, localização, vazão, **marca, modelo e nº de série** (quando cadastrados);
- selo **"Equipamento N de M"** quando a OS tem mais de um aparelho;
- frase explícita de vínculo: _"Esta seção trata **exclusivamente** do equipamento de TAG X — nome"_.

### Fotos no PDF sem internet

Antes as fotos eram carregadas por URL do servidor: sem rede a imagem não carregava e o relatório saía **sem nenhuma foto** — inútil como prova do serviço.

`src/lib/fotosLocais.ts` guarda o arquivo da foto como Blob no IndexedDB. O download da OS baixa as fotos junto (com rede), e ao montar o PDF cada `<img>` recebe a versão em `data:` do aparelho.

### Dois defeitos encontrados no teste

1. **Fotos sem equipamento vinculado nunca apareciam no PDF** — só eram contadas no resumo ("Fotos Anexadas: 1"). O cliente assinava um relatório dizendo ter foto que não via. Agora saem num bloco próprio: _"Registro Fotográfico Geral da OS"_.
2. **Referência órfã a `generateQRCodeSvg`** derrubava o módulo inteiro: a rota do relatório abria em branco (root vazio), sem mensagem de erro. Corrigido.
3. **Versão do IndexedDB divergente** entre `offline.ts` (v1) e `fotosLocais.ts` (v2): depois que as fotos criavam o banco na v2, a leitura da cópia local lançava `VersionError` e o relatório não abria offline. Alinhado na v2, com aviso em comentário nos dois arquivos.

### Teste final (rede desligada)

| Verificação                | Resultado                                                              |
| -------------------------- | ---------------------------------------------------------------------- |
| Abrir o relatório sem rede | Abriu pela cópia local ✅                                              |
| Equipamentos identificados | 3 TAGs (1, 1036AB, 1002AC) ✅                                          |
| Foto                       | Vinda do aparelho (`data:`), não do servidor ✅                        |
| Bloco de fotos             | "Registro Fotográfico Geral da OS (1)" ✅                              |
| **PDF gerado offline**     | 422 KB, **5 páginas**, 3 equipamentos ✅                               |
| Imagem no arquivo          | Foto 800×600 embutida (15 KB, página 4) — conferida com `pdfimages` ✅ |
| QR externo                 | 0 ocorrências ✅                                                       |

---

## 15.12 Fotos tiradas offline sobem para o servidor (2026-11-18)

Versões **0.0.119 a 0.0.121** no preview. Testado com a rede desligada.

### O problema

Era a última lacuna do modo offline: a foto tirada sem sinal **aparecia no PDF** (o relatório impresso sai correto), mas **nunca chegava ao servidor**. No histórico do sistema, o relatório ficava sem a imagem daquela visita.

Motivo: a foto vivia só na memória da tela (`newPhotos`), era enviada no `FormData` do salvamento — e offline esse envio não acontecia. Ao fechar o app, a foto se perdia.

### O que foi feito

1. **A foto é guardada no aparelho no momento em que é anexada** (`fotosLocais.guardarNova`), com ou sem rede. Isso já a protege de fechar o app por acidente.
2. No envio offline, a fila leva também **a qual equipamento cada foto pertence** (`_fotosPorEquip`, contagem por seção na ordem em que foram tiradas).
3. Quando a rede volta, `offlineSync.enviarPendentes` monta o `FormData` com os arquivos do aparelho e envia junto do relatório — o PocketBase gera nomes novos, então os arquivos são apagados do aparelho depois.
4. **Vínculo com o equipamento**: como o servidor renomeia o arquivo, o código relê o relatório, encontra as fotos que ficaram sem dono e as encaixa na seção do equipamento correspondente, usando `_fotosPorEquip`. Sem isso a foto apareceria só no bloco geral do PDF, e não na seção do aparelho a que pertence.

### Defeito encontrado e corrigido no caminho

**A loja `fotos` não existia em alguns aparelhos.** O banco local chegou a ser criado na versão 2 por `offline.ts`, que criava apenas `os` e `fila`. Abrir de novo na versão 2 **não dispara o `onupgradeneeded`**, então a loja `fotos` nunca era criada e toda escrita de foto falhava em silêncio — exatamente o sintoma relatado.

Correção: banco na **versão 3**, e a abertura passou a criar **todas** as lojas (`os`, `fila`, `fotos`), em qualquer um dos dois módulos que abrir primeiro. Comentário nos dois arquivos avisa que o número precisa subir junto.

### Teste executado (rede desligada)

| Verificação                   | Resultado                                                       |
| ----------------------------- | --------------------------------------------------------------- |
| Banco local                   | versão 3, lojas `fila`, `fotos`, `os` ✅                        |
| Foto anexada offline          | Guardada no aparelho (`osId:local:...`) ✅                      |
| Aviso ao salvar               | "As fotos vão junto nesse envio" ✅                             |
| Ao religar a rede             | Fila zerada sem ação manual ✅                                  |
| **Foto no servidor**          | `foto_1_5g7oh844ms.jpg` presente ✅                             |
| **Vínculo com o equipamento** | Foto na seção do equipamento `1` — o mesmo em que foi tirada ✅ |
| Equipamento sem foto          | `1036AB` continua com lista vazia, sem herdar a foto ✅         |

**Não publicado** — segue no preview.

---

## 15.13 Rodada completa de testes — pós-publicação 0.0.122 (2026-11-18)

Executada **contra produção** (`gestao-de-campo-8fdb1.goskip.app`), não contra o preview.

### Suíte automatizada

| Suíte                                         | Resultado                        |
| --------------------------------------------- | -------------------------------- |
| API (`qa-rota-perferro.py`)                   | **45/45**, 0 falhas, **0 pulos** |
| Interface (`qa-ui-rota-perferro.py`, 390x844) | **12/12**, 0 falhas              |
| **Total**                                     | **57/57**                        |

Para não deixar nenhum teste pulado por falta de dado, criei antes 3 OS reais com status distintos (`open`, `in_progress`, `finished`). Sem isso a suíte pula 1 teste de API e 2 de interface ("o ambiente não tem nenhuma OS").

Destaques que passaram: login pela tela, cabeçalho da OS em uma linha a 390 px com o valor inteiro, relatório como rota sem menu lateral, manifest e service worker (`rota-perferro-v3`), bundle sem senha nem e-mail de admin, salvar usuário sem senha.

### Ciclo offline completo em produção (teste manual guiado)

Fluxo executado ponta a ponta no site publicado:

| Passo                                                | Resultado                                                                                                |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| "Baixar minhas OS" com rede                          | **3 OS** guardadas                                                                                       |
| Banco local                                          | **versão 3**, lojas `fila`, `fotos`, `os`                                                                |
| Conteúdo guardado                                    | 3 relatórios, 2 seções cada, **4 itens por seção**, preparação completa                                  |
| Rede desligada + abrir a OS                          | Abriu pela cópia, com o aviso âmbar ✅                                                                   |
| Questionário na tela                                 | **8 questões** (2 equipamentos × 4) e 8 botões Conforme/Irregular ✅                                     |
| Marcar 3 conforme + 1 irregular, anexar foto, salvar | "Salvo no aparelho... As fotos vão junto nesse envio" ✅                                                 |
| Fila e foto locais                                   | 1 entrada de fila, 1 foto no aparelho ✅                                                                 |
| Religar a rede e abrir o app                         | Fila **zerada sem ação manual** ✅                                                                       |
| Relatório no servidor                                | Foto `foto_1_xgczi8ug84.jpg`, equipamento `1` com **4/4** e a foto; `1036AB` com 4/4 e **sem** a foto ✅ |
| PDF offline                                          | 3 páginas, 2 equipamentos por TAG, **foto 900×700 embutida** (conferida com `pdfimages`) ✅              |

### Estado do banco ao final

`clients` 111 · `equipments` 79 · `catalog_items` 13 · `stock_items` 7 · `users` 4 · `service_orders` 0 · `service_reports` 0 — os dados reais intactos; só as OS de teste foram criadas e apagadas.

---

## 15.14 Feriados nacionais no calendário (2026-11-18)

Versão **0.0.124** no preview. Pedido do dono: evitar agendar serviço em dia que o cliente não abre.

### Decisão que mudou o desenho

O pedido era "feriados nacionais". Mas o calendário oficial brasileiro tem **duas categorias**, e misturá-las faria o sistema bloquear dias errados:

| Categoria             | Vale para                                            | Exemplos                                                             |
| --------------------- | ---------------------------------------------------- | -------------------------------------------------------------------- |
| **Feriado nacional**  | Todo mundo, inclusive empresa privada                | 01/01, 03/04, 21/04, 01/05, 07/09, 12/10, 02/11, 15/11, 20/11, 25/12 |
| **Ponto facultativo** | Só serviço público federal; o comércio costuma abrir | Carnaval (16 e 17/02), Cinzas (18/02), Corpus Christi (04/06)        |

Mostrar Carnaval como "feriado" faria o técnico deixar de visitar um cliente que estava aberto. Por isso as duas categorias aparecem, com **cor e mensagem diferentes**: o feriado nacional em vermelho ("O cliente provavelmente não atende") e o facultativo em âmbar ("O comércio costuma abrir — confirme com o cliente").

### Implementação

`src/lib/feriados.ts` calcula os feriados pela **Páscoa** (algoritmo de Meeus/Jones/Butcher), sem tabela escrita à mão: Carnaval = Páscoa −48 e −47, Cinzas −46, Paixão −2, Corpus Christi +60. O calendário continua certo em qualquer ano, sem manutenção.

Conferido contra a **Portaria MGI nº 11.460/2025** (calendário oficial de 2026): Páscoa 2026 em 05/04 gera Carnaval 16 e 17/02, Cinzas 18/02, Paixão 03/04 e Corpus Christi 04/06 — todos batem com o Diário Oficial.

### Onde aparece

1. **Quadradinho do dia** no calendário mensal: fundo vermelho para feriado nacional, âmbar para facultativo, com o nome abreviado e `title` completo.
2. **Legenda do rodapé**: "Feriado nacional" e "Ponto facultativo", mais a lista dos feriados do mês por extenso.
3. **Ao criar a OS**: escolher uma data de feriado mostra o aviso na hora, com o texto adequado à categoria.

### Teste executado

| Verificação                                | Resultado                                                                                    |
| ------------------------------------------ | -------------------------------------------------------------------------------------------- |
| Novembro/2026 no calendário                | 3 feriados marcados ✅                                                                       |
| Datas corretas                             | 02/11 Finados (segunda), 15/11 Proclamação (domingo), 20/11 Consciência Negra (sexta) ✅     |
| Coluna correta na grade                    | 15/11 na coluna de domingo, 20/11 na de sexta ✅                                             |
| Lista do mês                               | "02/11 — Finados · 15/11 — Proclamação · 20/11 — Consciência Negra" ✅                       |
| Data de feriado nacional na nova OS        | "Feriado nacional: Consciência Negra. O cliente provavelmente não atende neste dia." ✅      |
| Data de ponto facultativo (17/02 Carnaval) | "Ponto facultativo: Carnaval (terça). O comércio costuma abrir — confirme com o cliente." ✅ |
| Data comum (24/11)                         | Nenhum aviso ✅                                                                              |
| Celular 390×844                            | Feriados e legenda visíveis, sem rolagem horizontal ✅                                       |

**Cuidado ao conferir por imagem:** a leitura de tela sugeriu que 15/11 estava na coluna de sábado. A checagem por posição no DOM mostrou coluna 6 = domingo, que é o correto. Imagem serve para ver o desenho; para conferir posição, medir o DOM.

### Correção de cor (0.0.126)

O dono apontou que a cor do feriado era a mesma de **Atrasado**. Estava certo — e o problema era maior: feriado nacional usava `rose` (idêntico a `delayed`) e ponto facultativo usava `amber` (idêntico a `in_progress`). Duas cores em conflito com a legenda de status.

Regra adotada: **feriado é sobre o DIA, status é sobre a OS** — então feriado não pode usar nenhuma cor da paleta de status (sky, amber, emerald, slate, rose, violet).

| Categoria         | Antes                        | Agora                                                                             |
| ----------------- | ---------------------------- | --------------------------------------------------------------------------------- |
| Feriado nacional  | `rose` (igual a Atrasado)    | **teal**, fundo e borda                                                           |
| Ponto facultativo | `amber` (igual a Executando) | **amarelo com borda tracejada** — o tracejado separa do âmbar cheio de Executando |

Aplicado nos três lugares: quadradinho do dia, legenda do rodapé e aviso na nova OS. Verificado no DOM: os 3 feriados de novembro com `teal: true, rose: false, amber: false`.

### Segunda correção: feriado deixou de usar cor (0.0.128)

O dono apontou que o **teal ficou parecido com verde de "Finalizado"**. Estava certo: verde-água fica na vizinhança do verde e, na leitura rápida do calendário, não se distingue.

Conclusão registrada: **o problema não era a cor escolhida, era procurar uma cor livre numa paleta que já usa todas.** Azul, âmbar, verde, cinza, vermelho e violeta pertencem ao status; qualquer tom novo cai perto de um deles.

Solução: **feriado não usa cor, usa textura.**

| Categoria         | Marca visual                                                                           |
| ----------------- | -------------------------------------------------------------------------------------- |
| Feriado nacional  | hachura diagonal cinza (opacidade 0,14) + borda tracejada + nome em cinza claro sólido |
| Ponto facultativo | mesma hachura, mais fraca (0,07) + borda tracejada + nome em contorno                  |

Cinza neutro não pertence a nenhuma paleta de status, e a hachura lê como "dia fora do comum" sem competir com os chips das OS. O número do dia ganha fundo cinza, o que também separa.

Testado com uma OS **finalizada no mesmo mês** para comparação lado a lado: os 3 feriados com `teal/rose/amber/emerald` todos `false`, `hachura: true`, `tracejada: true`; o chip verde da OS finalizada numa célula separada. Na leitura visual: feriado = quadradinho hachurado; OS finalizada = chip verde.

**Não publicado** — segue no preview.

---

## 15.15 Rodada completa de testes — pós 0.0.153 (2026-11-19)

Executada **contra produção** (`gestao-de-campo-8fdb1.goskip.app`, versão 0.0.153). Três suítes + navegação real:

| Suíte                                            | Resultado           |
| ------------------------------------------------ | ------------------- |
| API (`qa-rota-perferro.py`)                      | **45/45**, 0 falhas |
| Interface 390×844 (`qa-ui-rota-perferro.py`)     | **12/12**, 0 falhas |
| Recursos novos (`qa-novos-recursos.py`)          | **43/43**, 0 falhas |
| Navegação por telas e botões (`qa-navegacao.py`) | **17/17**, 0 falhas |
| **Total**                                        | **117/117**         |

### Cobertura nova (recursos de nov/2026)

`qa-novos-recursos.py` cobre o que não existia na rodada anterior:

- **Frontend**: 6 rotas, manifest, service worker (exclusão de `/api` e `/backend` do cache), favicon.
- **Feriados**: nomes no bundle publicado (5/5) e presença da hachura (`repeating-linear-gradient`).
- **Bling**: status autorizado, `redirect_uri` no backend correto, 20 pedidos em cache, autoteste de cifra (32 bytes, gravação e leitura OK), lista e detalhe de pedido com cliente/documento/itens, e **as 3 rotas exigindo login** (401 sem token).
- **Assistente**: conversas como lista, títulos preenchidos, mensagens como lista, chat em streaming com `X-Conversation-Id`, rota exigindo login.
- **Permissões**: cria técnico temporário, confirma que ele **não vê** conversas do admin (0) e **não cria OS** (400), e remove o técnico ao final.
- **Dados**: contagem mínima das 5 coleções principais.

`qa-navegacao.py` abre as 9 telas do menu capturando erro de console e tela vazia, clica nos botões de visão do calendário (Mês/Semana/Dia), confere os 5 filtros por tipo em Clientes, o aviso de feriado na nova OS e o histórico do assistente com a retomada ao sair e voltar.

### Defeitos da própria suíte corrigidos nesta rodada

Registrados porque voltam a acontecer se ninguém souber:

1. **`BASE_URL` já existe no ambiente** apontando para `maestro.adapta.one`. A suíte nova usava esse nome e batia no alvo errado — todas as rotas "falhavam" com 200. Renomeado para `QA_APP_URL`.
2. **Service worker**: o teste procurava a _ausência_ de `/api` no `sw.js`, mas a string aparece justamente na linha de **exclusão** (`url.pathname.startsWith('/api')`). A checagem certa é encontrar a exclusão.
3. **Bundle**: caminho montado com barra dupla (`//assets/...`) devolvia 48 bytes. Extrair com regex e usar o caminho completo.
4. **`eval` do agent-browser em subprocesso**: com `split(" ", 1)` sem shell, o JS com espaços quebrava e o comando devolvia o próprio texto. Corrigido com `shell=True` e `json.dumps` na expressão.
5. **Comparação por string com espaço**: `'"ok":true'` não casa com `{"ok": true}`. Passou a decodificar o JSON e comparar o valor.
6. **Rate limit**: 6 logins seguidos em uma execução deram **429** na conta. Esperar ~90 s resolve. Suítes futuras devem reaproveitar o token.

### Estado do banco ao final

`clients` 111 · `equipments` 79 · `catalog_items` 13 · `stock_items` 7 · `users` 4 · `service_orders` 0 · `service_reports` 0 · `bling_pedidos` 20 — dados reais intactos; só as 3 OS de teste e o técnico temporário foram criados e apagados.

---

## 16. Correções da rodada 6 (2026-11-16)

| Achado                                                           | Status       | Causa e correção                                                                                                                                                                                                                                                                                                                 |
| ---------------------------------------------------------------- | ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| "Não foi possível atualizar o usuário: Cannot be blank."         | ✅ CORRIGIDO | O servidor recusa `password` enviado vazio (`validation_required` → "Cannot be blank."), confirmado por teste direto na API. O envio agora **omite** senha e confirmação quando o campo está em branco, e manda telefone/veículo sempre como texto (permite apagar o dado). Arquivo: `src/components/UserManagementSection.tsx`. |
| Mensagem de erro não dizia o campo                               | ✅ CORRIGIDO | `describeSaveError` traduz o erro de validação e nomeia o campo: "Senha: não pode ficar em branco". Dicionário `FIELD_LABELS` em `UserManagementSection.tsx`.                                                                                                                                                                    |
| Cabeçalho do app sobrepunha a barra do celular (bateria/relógio) | ✅ CORRIGIDO | `index.html` usa `viewport-fit=cover`, mas o cabeçalho não reservava a área segura. O `header` do celular recebeu `paddingTop: env(safe-area-inset-top)`, a altura passou a `100dvh` e o `main` reserva `env(safe-area-inset-bottom)`. Arquivo: `src/components/Layout.tsx`.                                                     |

## 16.2 Ícone do aplicativo (2026-11-16)

| Achado                                                                 | Status       | Causa e correção                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ---------------------------------------------------------------------- | ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ícone do app era só a hélice; Murilo escolheu uma caixa de ferramentas | ✅ APLICADO  | `public/icons/app-icon.svg` redesenhado em contorno verde `#81C64D` sobre azul `#121926`, mesma linguagem do ícone anterior. As 6 opções avaliadas estão em `artifacts/icones-opcoes.png`.                                                                                                                                                                                                                                                                                                           |
| **iPhone não mostrava o ícone ao adicionar à tela de início**          | ✅ CORRIGIDO | O iOS exige um PNG **buscado por URL** e não passa pelo service worker. O `apple-touch-icon` apontava para `/icons/apple-touch-icon-180.png`, que respondia **404**; os PNG do manifest só existiam dentro do `sw.js`, inalcançável pelo iOS → ele desenhava um quadrado com a letra "R". Correção: rota `GET /backend/v1/app-icon/{name}` em `pocketbase/hooks/app_icon.js` serve um PNG real (`e.blob`), referenciada pelo `<link rel="apple-touch-icon">` no `index.html` e pelo `manifest.json`. |

⚠️ **Limite descoberto (importante para o futuro):** `skip_file_write` grava **só texto**. Um PNG enviado por ele é salvo como o texto base64, não como imagem. Além disso, ao gravar as versões de 180 e 192 bytes, o editor **corrompeu** o conteúdo (perdeu 3-4 caracteres em sequências repetidas tipo `AADdAADd`). Solução adotada: **um único PNG 512** em base64 no hook, servido para todos os nomes (`icon-192.png`, `icon-512.png`, `apple-touch-icon-180.png`) — o iOS e o Android redimensionam. Conferido byte a byte: `PIL` abre a imagem servida como 512x512.

**Verificação feita:** `GET` dos três nomes → `200 image/png`, 4312 bytes, imagem válida; HTML do preview com o `<link>` correto; manifest com 3 ícones. **Não verificado:** aparelho iPhone real (não tenho acesso) — vale o Murilo testar.

---

## 16.1 Correção da rodada 7 (2026-11-16)

| Achado                                                                          | Status       | Causa e correção                                                                                                                                                                                                                                                                                                                                                                                          |
| ------------------------------------------------------------------------------- | ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| "Valor da OS" deslocado/amassado no celular; código da OS quebrando em 3 linhas | ✅ CORRIGIDO | A linha de identificação da OS (`ServiceDetail.tsx`) era `flex` sem `flex-wrap`. No celular os badges não cabiam e o navegador espremia todos os itens: o `OS-2026-3432` quebrava em várias linhas e a caixa "Valor da OS" ficava com ~40px. Agora a linha usa `flex-wrap` (o que não couber desce para a linha de baixo), os itens têm `whitespace-nowrap` + `shrink-0` e o título ganhou `break-words`. |

⚠️ **BAIXA** — não foi possível reproduzir o erro de usuário pela tela no preview (o fluxo salvou normalmente lá). A causa foi confirmada por chamada direta à API do backend de produção. A nova mensagem nomeia o campo caso outro apareça.

---

## 18. Rodada 12 (2026-11-17) — resumo do relatório e seleção múltipla na nova OS

### 18.1 Resumo financeiro do relatório (`src/lib/pdfReport.ts`, `summaryBoxHtml`)

| Achado                                                                                                  | Status       | Causa e correção                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------------------------------------------------------------------------------------------- | ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Valor da OS repetido 3x ("Valor da OS", "Valor Definido da OS", "Total Peças/Serviços") e **sem total** | ✅ CORRIGIDO | O bloco montava uma linha de valor por origem. Agora há **um único total em destaque**: `serviceTotalValue = (Number(order.total_value) \|\| 0) + (Number(totalItemsCost) \|\| 0)`, exibido como **VALOR TOTAL DO SERVIÇO** (fundo verde, borda `#81C64D`, `page-break-inside: avoid`). Acima dele, um detalhamento discreto — só as parcelas que existem ("Serviço: …" e/ou "Peças/Serviços: …"), fonte 11px em `#64748b`. `total_value` null/'' conta como 0; tudo em pt-BR via `toLocaleString('pt-BR', {style:'currency'})`. |

**Aceite conferido no preview (0.0.70), OS-2026-4002 — serviço 320 + peças 2 × R$ 1.000:**

```
RESUMO GERAL DA ORDEM DE SERVIÇO
Equipamentos Atendidos: 3
Total de Peças/Insumos: 2 un
VALOR TOTAL DO SERVIÇO
Serviço: R$ 320,00
Peças/Serviços: R$ 2.000,00
R$ 2.320,00
```

Varredura do texto renderizado: **3 valores monetários** (`R$ 320,00`, `R$ 2.000,00`, `R$ 2.320,00`), **zero** ocorrências de "Valor da OS" e de "Valor Definido" dentro do relatório, **1** ocorrência de "VALOR TOTAL DO SERVIÇO". O cabeçalho da tela da OS (fora do relatório) continua mostrando "Valor da OS", como deve.

### 18.2 Seleção múltipla na Nova OS (`src/pages/NewServiceOrder.tsx`)

| Achado                                                                                                                                   | Status       | Causa e correção                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ---------------------------------------------------------------------------------------------------------------------------------------- | ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Seleção perdia o 1º equipamento ao marcar o 2º; clicar num marcado não desmarcava (tentativas anteriores gravaram 1, 0 e 0 equipamentos) | ✅ CORRIGIDO | **Causa raiz: área clicável colapsada.** A linha era uma `<div>` com `onClick`, sem largura/altura garantidas pelo layout: container e cada linha mediam **10×10 px** e o `elementFromPoint` no centro caía num `div.flex.items-center.gap-2.5.min-w-0`, não na linha — o clique ora ia para um filho, ora para nada. A linha passou a ser **`<button type="button">`** com `w-full min-h-[44px] flex items-stretch`, `role="checkbox"` + `aria-checked`, e os filhos com `pointer-events-none`. Hover/seleção por classe, foco visível por teclado.     |
| Estado zerado por remontagem do componente                                                                                               | ✅ CORRIGIDO | A seleção vazia em qualquer remontagem (troca de rota, re-render do guard de permissão) perdia o que o técnico marcou. A seleção passou a ser um **rascunho em `sessionStorage`** (`rota-perferro:nova-os:equipamentos`), lido no estado inicial, gravado a cada mudança e apagado ao criar a OS. Na restauração o rascunho é **filtrado contra os equipamentos existentes** e, se o primeiro pertence a outro cliente, o cliente é realinhado ao dono dos equipamentos marcados — senão a OS sairia com equipamento de um cliente e cabeçalho de outro. |
| Salvar sem equipamento                                                                                                                   | ✅ BLOQUEADO | Botão desabilitado com 0 selecionados + aviso visível **"Selecione ao menos um equipamento"** (âmbar) e `toast.error` na submissão. `MAX_SELECT = 50` mantido, com aviso ao usar "Selecionar todos" acima do limite.                                                                                                                                                                                                                                                                                                                                     |

**Verificado no preview (0.0.70), viewport 390×844, DOM real:** as 3 linhas medem **268×44 px** (antes 10×10) e o container 278 px; `elementFromPoint` no centro devolve a própria linha.

**Teste de ponta a ponta pela tela (login admin), com `equipment_ids` conferido no banco:**

| Caso                       | Ação na tela                                     | `equipment_ids` gravado  |
| -------------------------- | ------------------------------------------------ | ------------------------ |
| 2 equipamentos             | marca 2 → salvar (**OS-2026-7257**)              | 2 ✅                     |
| 3 equipamentos, desmarca 1 | marca 3 → desmarca 1 → salvar (**OS-2026-2567**) | 2 ✅ (saiu o desmarcado) |
| 3 equipamentos             | marca 3 → salvar (**OS-2026-5449**)              | 3 ✅                     |

O badge contador acompanhou cada passo (1 → 2 → 3 → 2), o chip do equipamento apareceu/desapareceu junto e "Limpar seleção" zerou tudo.

### 18.3 QA da rodada

| Verificação                                                 | Resultado                                                                                                            |
| ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `lint` + `typecheck` + `build` (Skip QA, versão **0.0.70**) | ✅ setup, análise estática, build e integrações OK. A plataforma não executa suíte de testes (`qa.test.ran: false`). |
| Suíte de API `scripts/qa-rota-perferro.py`                  | ✅ **45/45**                                                                                                         |
| Suíte de interface `scripts/qa-ui-rota-perferro.py`         | ⚠️ **10/11** — ver nota abaixo (falso negativo do teste, não do app)                                                 |

⚠️ **BAIXA — falso negativo na suíte de UI (não é bug do app):** o teste "Salvar usuário sem senha pela tela" clica no **primeiro** botão "Editar" da lista de usuários; esse primeiro registro é um usuário **sem e-mail**, e o campo e-mail é `required` — o próprio navegador bloqueia o submit (`Please fill out this field`) antes de qualquer requisição. É o comportamento correto da tela (o registro realmente precisa de e-mail). O teste deve escolher um usuário **que já tenha e-mail**. Sem relação com esta rodada: na mesma execução passaram "Lista de usuários convive com registro sem e-mail" e o salvamento de usuário sem senha via API.

---

## 17. Histórico de execuções de QA

| Data       | Rodada                                                 | Resultado                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ---------- | ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2026-11-17 | **Rodada 12 — resumo do relatório + seleção múltipla** | Versão **0.0.70**. Resumo financeiro com **um único total** (`VALOR TOTAL DO SERVIÇO` = serviço + peças; OS 320 + peças 2.000 → **R$ 2.320,00**, sem repetição). Seleção múltipla da nova OS corrigida na raiz (linha virou `<button>` de 268×44 px; antes 10×10), com rascunho em `sessionStorage` e bloqueio de salvar sem equipamento. Preview: 2→2, 3→3 e 3 menos 1→2 equipamentos conferidos no banco. QA 0.0.70: lint/typecheck/build OK; 45/45 na suíte de API e 10/11 na de UI (1 falso negativo: o primeiro "Editar" é usuário sem e-mail, campo `required`). ⚠️ Não publicado. |
| 2026-11-17 | Rodada 11 — filtro por tipo de equipamento             | QA OK na 0.0.73. Filtro com 6 opções (Todos + 5 tipos), com contagem. Conferido no preview a 390x844 contra consulta ao banco: Parede 21, Teto 7, Portátil 2, Exaustor 4, Evaporativo 1 — todos batem. Botões com 44px e quebra de linha. ⚠️ Não publicado.                                                                                                                                                                                                                                                                                                                              |
| 2026-11-16 | Rodada 10 — suíte automatizada                         | Criados `scripts/qa-rota-perferro.py` (45 testes) e `scripts/qa-ui-rota-perferro.py` (11 testes). Execução na versão 0.0.68: **56/56 passaram**. A suíte encontrou e comprovou a correção de um bug real: salvar usuário travava quando existia registro sem e-mail na lista (`u.email.toLowerCase()` em `undefined`). Versão 0.0.67 corrige. ⚠️ Não publicado.                                                                                                                                                                                                                          |
| 2026-11-16 | Rodada 9 — ícone novo + iPhone                         | QA OK nas versões 0.0.60 a 0.0.65. Ícone de caixa de ferramentas aplicado. PNG real servido por `pocketbase/hooks/app_icon.js` para o `apple-touch-icon` (iPhone) e para o manifest (Android). Conferido por `curl` + `PIL`. ⚠️ Falta testar em iPhone real e publicar.                                                                                                                                                                                                                                                                                                                  |
| 2026-11-16 | Rodada 7 — cabeçalho da OS no celular                  | QA OK na versão 0.0.58. Testado no preview em viewport 390x844: `OS-2026-3432` em uma linha, `PREVENTIVA` ao lado, e `FINALIZADO` + `Valor da OS: R$ 350,00` na linha seguinte, ambos inteiros.                                                                                                                                                                                                                                                                                                                                                                                          |
| 2026-11-16 | Rodada 6 — salvar usuário + área segura                | QA OK na versão 0.0.53 (lint, typecheck e build limpos). Testado no preview: editar o próprio usuário sem senha → salvou sem erro. Correção do cabeçalho aplicada com `env(safe-area-inset-top)`. ⚠️ Aguarda publicação para chegar à produção.                                                                                                                                                                                                                                                                                                                                          |
| 2026-11-16 | Rodada 5 — PWA (aplicativo instalável no celular)      | QA OK na versão 0.0.51 (lint, typecheck e build limpos). Manifest, ícones (SVG + PNG servidos pelo worker) e service worker conferidos no preview: 200 com `image/png`/`image/svg+xml`/`application/json`, worker registrado com scope `/` e controller ativo. Testado com login real: painel e estoque carregando. ⚠️ Não publicado — aguarda aprovação do Murilo.                                                                                                                                                                                                                      |
| 2026-11-13 | Rodada 4 — bugs catálogo/estoque (bugs 1-4 + extra)    | QA OK (lint, typecheck, build limpos) na versão 0.0.44. Migration 0018 aplicada (campo `active` + índices únicos + consolidação de duplicados). Removeu o autologin com credenciais do `AuthContext`. Testado no preview: login manual OK, editar catálogo OK, exclusão bloqueada por vínculo OK, 8+2=10 em uma linha OK, editar saldo OK, excluir linha OK. ⚠️ Não publicado — aguarda aprovação do Murilo. ⚠️ A senha de admin que estava no bundle público deve ser trocada (ela ficou exposta em versões anteriores).                                                                |
| 2026-11-13 | Avaliação completa (sem refatorações)                  | 1º run_qa: FALHOU — `translateAuthError` ausente em `src/lib/pocketbase/errors.ts` (Login e UserManagementSection importavam-na; regressão pré-existente do build). Corrigido com a reintrodução do export. 2º run_qa: OK (lint, typecheck e build limpos). Plataforma não executa suíte de testes automatizados — validação foi por análise estática + build.                                                                                                                                                                                                                           |
