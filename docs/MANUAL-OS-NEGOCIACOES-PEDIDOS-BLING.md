# Manual — OS, negociações e pedidos no Bling nas três empresas

**Para: Tina, VALDECIR, VALDECIR ORÇAMENTOS, Vendas e assistentes do Rota**
Atualizado em 18/12/2026 · vale a partir da versão **0.0.617**

> Este arquivo mora no projeto (não só no workspace de quem o escreveu) para os assistentes poderem lê-lo com `skip_file_read`.

---

## 1. A regra que resolve 90% dos erros

**O filtro de empresa da tela é de LEITURA. Ele não diz onde escrever.**

Quem decide a empresa de um registro novo é, nesta ordem:

1. **O que o usuário FALOU.** "abrir um pedido na GF", "para a GF Mato Grosso", "na Perferro" — é isso que vale, mesmo que a tela esteja em outra empresa.
2. **O registro de origem.** A negociação tem `empresa_id`; a OS herda dele; o pedido segue a negociação. Não invente: leia.
3. **Nada.** Pergunte. Nunca chute.

> **Caso real que o dono citou:** usuário está na Perferro, com a Perferro selecionada na tela, e fala _"abrir um pedido na GF"_. O pedido tem de sair **na GF** — não na Perferro.

---

## 2. As três empresas — decore esta tabela

| Como o usuário fala                                      | `empresa_id`      | CNPJ               | Conta Bling | Unidade de negócio |
| -------------------------------------------------------- | ----------------- | ------------------ | ----------- | ------------------ |
| **Perferro** (Peabiru/PR)                                | `7jpc01khta0rxxk` | 22.159.872/0001-30 | `perferro`  | — (não usa)        |
| **GF Matriz** (PR) · "matriz", "gf pr", "paraná"         | `08grye8guls62sa` | 48.059.076/0001-19 | `gf`        | **1403881**        |
| **GF MT** · "gf mt", "mato grosso", "guarantã", "filial" | `si1dityvn35fz2i` | 48.059.076/0002-08 | `gf`        | **1403903**        |

**A loja é a mesma nas duas GF:** `204479969` (GF CLIMATIZAÇÃO). Quem separa matriz de filial é a **unidade de negócio**.

### Se o usuário falar só "GF"

Existem **duas** GF. **Pergunte qual**: matriz (PR) ou MT. Nunca escolha no chute — pedido na empresa errada tem de ser cancelado e refeito.

---

## 3. Abrir pedido no Bling — a rota única

```
POST /backend/v1/bling/pedido-empresa
```

```json
{
  "empresa": "gf mato grosso",
  "numero_documento": "68.480.270/0002-61",
  "itens": [{ "produto_codigo": "CP1500", "quantidade": 2, "valor": 26500 }],
  "observacoes": "Referente ao ORC-2026-9539.",
  "observacoes_internas": "Forma de pagamento: 30% na entrega + 5x",
  "data": "2026-12-18",
  "confirmar": false
}
```

| Campo              | Regra                                                                                                                                                        |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `empresa`          | O que o usuário falou. Aceita `perferro`, `gf`, `gf matriz`, `gf mt`, `mato grosso`, `matriz`, `filial`, `guaranta` — com ou sem acento, dentro de uma frase |
| `empresa_id`       | Use quando já tiver o id (vem da negociação). A `empresa` falada **vence**                                                                                   |
| `numero_documento` | CNPJ/CPF **sem pontuação**. O contato tem de existir **na conta certa**                                                                                      |
| `produto_codigo`   | **Sempre o código** (CP840, CP1500). Nunca o id do produto                                                                                                   |
| `confirmar`        | `false` = simulação (padrão). Só `true` cria                                                                                                                 |
| `situacao_id`      | **Não mande**: o pedido nasce "Em aberto" sozinho                                                                                                            |

A simulação devolve `empresa`, `conta_bling`, `loja`, `unidade_negocio`, `total` e `corpo_que_seria_enviado`. Mostre e espere o "ok".

Ao criar, guarde em `pedido_bling` o valor de **`guardar_em_pedido_bling`** (é o número).

### O que a rota recusa

| Situação                             | Resposta                                       |
| ------------------------------------ | ---------------------------------------------- |
| Falou só "gf"                        | **400 + as duas GF** — pergunte qual           |
| Sem empresa                          | **400 + as três opções**                       |
| Cliente não existe **naquela conta** | **400** — existir na outra não serve           |
| Produto não existe **naquela conta** | **400**                                        |
| `produto_id` de outra conta          | **400** — confere o id no Bling da conta certa |
| 429 do Bling                         | **429** — limite de 3 req/s, nada foi criado   |

**Nunca crie contato no Bling sozinho** — procure pelo documento e pare.

---

## 4. Negociação

- `empresa_id` é **obrigatório** para venda da GF e recomendado na Perferro.
- **OS e negociações são filtradas por empresa.** Clientes, equipamentos, catálogo e estoque são **compartilhados** nas três.
- Grave `empresa_id` **na criação**. Registro sem empresa some das listas filtradas.

### Venda perdida — regra do dono

**Nunca apague uma negociação.** O histórico de por que a venda caiu é o que se consulta depois.

```
1) Pergunte o motivo (crm_motivos_perda):
   Preço alto · Fechou com o concorrente · Cliente adiou a decisão ·
   Não era o problema que ele achava · Peça indisponível ·
   Sem retorno do cliente · Fora da área de atendimento
   (aceite motivo livre em motivo_perda_texto)

2) Atualize: status="perdida", motivo_perda_id ou motivo_perda_texto,
   etapa_id = etapa "Perdido"

3) Se tem pedido_bling: cancele no Bling
```

---

## 5. Cancelar pedido no Bling

```
POST /backend/v1/bling/cancelar-pedido
{ "numero": "281", "conta": "gf", "confirmar": false }
```

- Aceita `numero` **ou** `id` (campo separado — não passe id em `numero`).
- `conta`: `perferro` ou `gf` — sai do CNPJ da empresa da negociação.
- O Bling **não apaga pedido**: muda a situação para **Cancelado**.

---

## 6. OS

### Ao criar

- Herde `empresa_id` da **negociação**.
- `service_type`: `preventive`, `corrective`, `installation`, `inspection`.
- `status`: `open` (válidos: open/in_progress/finished/canceled/delayed/paused).
- **Número:** `OS-<ano>-<sequencial>`. O sequencial é o que vem **depois do último hífen** — pegar todos os dígitos de "OS-2026-1210" dá 20261210 e produz "OS-2026-20261213".
- Técnico não pode ter outro serviço na mesma data/hora.

### Na venda (automático, hook `crm_venda_gf.js`)

| Tipo           | O que é criado                                  |
| -------------- | ----------------------------------------------- |
| **Instalação** | Pedido no Bling + **OS de instalação** + **OP** |
| **Serviço**    | Pedido no Bling + **OS de serviço**             |

### Ao excluir — **permitido**

1. Mostre número, cliente, data, técnico e valor; pergunte antes. É irreversível.
2. **Não apague** OS com relatório preenchido ou que já saiu de `open` — ofereça `canceled`.
3. Se veio de uma venda, limpe `os_id` / `os_instalacao_id` na negociação depois de apagar.

---

## 7. OP (ordem de produção)

- `status` válidos: **`aberta`**, `em_producao`, `finalizada`, `cancelada`.
- **`pendente` NÃO existe** — e a gravação falha **em silêncio**: o pedido sai certo e a OP não nasce.
- Rota de criação: **`POST /backend/v1/bling/ordem-producao`** (SINGULAR — o plural dá 404).
- Só a **Perferro** gera OP no Bling. Na GF a OP é só do Rota.

---

## 8. Loja e unidade de negócio — como foram descobertas

A API v3 **não expõe** `/lojas` nem `/unidades-negocio` (404 nos dois). Os IDs só aparecem nos pedidos existentes. Varrendo os pedidos de 2026 da conta GF — **59** deles entram na tabela abaixo:

> **Correção de 19/12/2026 (achado do AUDITOR PROCESSOS):** este parágrafo dizia "61 pedidos" e a tabela soma **59** (10 + 3 + 46). Os dois números são de medições diferentes e eu não registrei quais 2 pedidos ficaram de fora, então não atribuo causa: fica registrado que **59** é o número que a tabela fecha e **61** é o que a leitura original contou. Quem for conferir deve reler o Bling, não esta tabela.

| Loja      | Unidade     | Quantos | Quem                                                                       | Conclusão     |
| --------- | ----------- | ------- | -------------------------------------------------------------------------- | ------------- |
| 204479969 | **1403903** | 10      | Brito Pneus, Studio Taurus (Guarantã do Norte/MT), Rosana (Marcelândia/MT) | **FILIAL MT** |
| 204479969 | **1403881** | 3       | contato "GF CLIMATIZACAO LTDA" CNPJ 0001-19                                | **MATRIZ PR** |
| 0         | 0           | **46**  | o resto                                                                    | o defeito     |

Se um dia mudar: leia o campo `loja` de um pedido que saiu certo para aquela empresa.

---

## 9. Erros que já custaram caro

| Erro                                       | O que acontece                                                                   |
| ------------------------------------------ | -------------------------------------------------------------------------------- |
| Usar o id de produto da Perferro na GF     | Pedido com produto errado (antes passava calado; hoje é recusado)                |
| Mandar `loja` na Perferro                  | A Perferro não usa loja/unidade                                                  |
| Deixar os **dois** hooks rodarem           | O da Perferro cria na conta errada e marca `pedido_bling`; o da GF desiste       |
| `status: 'pendente'` na OP                 | Falha em silêncio; a OP não nasce                                                |
| Tirar todos os dígitos do número da OS     | `OS-2026-20261213`                                                               |
| Guardar o id do Bling no `pedido_bling`    | Ninguém acha pelo número                                                         |
| Tratar 429 como "cliente não existe"       | Manda cadastrar cliente que já existe                                            |
| Esperar de verdade num hook                | O JSVM é uma thread só: **o sistema inteiro trava**                              |
| Reescrever arquivo grande de hook          | Trunca em ~20 KB e apaga rotas                                                   |
| Testar rota no PLURAL e dizer "não existe" | As rotas daqui são no singular: `ordem-producao`, `pedido`, `contato`, `produto` |

---

## 10. Listagens — o que cada uma cobre

| Rota                                      | Cobre                                                       |
| ----------------------------------------- | ----------------------------------------------------------- |
| `GET /bling/pedidos`                      | **Só o cache da PERFERRO** (responde `"conta": "perferro"`) |
| `GET /bling/pedidos?conta=gf`             | **400** — não existe cache da GF; a rota diz onde buscar    |
| `GET /bling/gf/pedidos-situacao?de=&ate=` | Pedidos da **GF ao vivo**, por período                      |
| `GET /bling/gf/pedido-raw?numero=`        | Um pedido da GF, JSON cru                                   |
| `GET /bling/pedido/{numero}`              | Cache da Perferro e, se faltar, Bling ao vivo               |

Os situações oficiais: 6=Em aberto, 15=Em andamento, 9=Atendido, 12=Cancelado, 18=Venda Agenciada, 21=Em digitação, 24=Verificado.

---

## 11. Checklist antes de dizer "pronto"

- [ ] A empresa veio da **fala do usuário** ou da negociação — e eu disse qual usei?
- [ ] Se falou só "GF", eu **perguntei** matriz ou MT?
- [ ] Usei **`produto_codigo`**, não id?
- [ ] Rodei a **simulação** e mostrei empresa, conta, loja/unidade e total?
- [ ] Esperei o "ok" antes de `confirmar: true`?
- [ ] O cliente existe **na conta certa**?
- [ ] Venda perdida: **não apaguei**, perguntei o motivo?
- [ ] Cancelei pedido: conferi a situação **lendo de volta**?
