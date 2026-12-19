# Acesso de teste ao Rota — usuário só-leitura

**Criado em 18/12/2026** porque o ADUITOR TELAS não conseguia logar: a senha do admin está com o dono e as senhas antigas das migrations foram trocadas.

## O usuário

| Campo  | Valor                          |
| ------ | ------------------------------ |
| E-mail | `auditor.telas@perferro.local` |
| Senha  | `Tela#2026Rota`                |
| Nome   | AUDITOR TELAS (teste)          |
| Role   | `custom`                       |
| id     | `0m0h2mwpdh1kzan`              |

**É um usuário de teste, não uma pessoa.** Serve para os auditores abrirem a tela logados. Não tem acesso a nada além de leitura.

## O que ele pode fazer (medido, não estimado)

**LÊ tudo que a auditoria precisa:**

| Coleção         | Registros visíveis                |
| --------------- | --------------------------------- |
| clients         | 222                               |
| equipments      | 102                               |
| catalog_items   | 132                               |
| stock_items     | 33                                |
| service_orders  | 32                                |
| crm_negociacoes | 20                                |
| producao_ordens | 0 (é regra de admin — ver abaixo) |

**NÃO escreve nada.** Testado e recusado:

| Tentativa        | Resultado |
| ---------------- | --------- |
| criar cliente    | 400       |
| editar cliente   | 404       |
| criar OS         | 400       |
| criar negociação | 400       |
| apagar cliente   | 404       |

A causa é a regra das coleções: exigem `role='admin'` **ou** `permissions.<colecao>.create/edit/delete = true`. O usuário tem as permissões com **só `view: true`**.

## Como dar mais acesso, se precisar

`permissions` é um campo JSON na coleção `users`. Cada área aceita `view`, `create`, `edit`, `delete`:

```
service_orders, clients, equipments, catalog, stock, crm, technicians, settings, relatorios, questionnaires
```

**Regra:** auditor recebe **só `view`**. Se um dia precisar de escrita para testar, cria-se um segundo usuário — nunca se amplia o do auditor.

## Limitações conhecidas

- **`producao_ordens` exige `role='admin'`** nas cinco regras; não há permissão que abra para outro papel. O TELAS não vê o Painel de Produção. Se isso for necessário, precisa de migration nova alterando a regra — decisão do dono.
- **Este usuário não serve para testar escrita de propósito** (é o VALDECIR que faz isso, com usuário próprio).
- A senha está neste arquivo em texto puro. É um usuário de teste sem poder de escrita; se o projeto for para o GitHub, trocar a senha antes.

## Como o auditor usa

1. Abre a tela do Rota (produção ou preview).
2. Login com o e-mail e senha acima.
3. Executa a auditoria normalmente.
4. No relatório, **nunca** citar a senha — dizer apenas "usei o usuário de teste documentado em `docs/ACESSO-DE-TESTE.md`".
