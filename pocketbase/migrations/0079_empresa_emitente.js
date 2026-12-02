/// <reference path="../pb_data/types.d.ts" />

/**
 * 0079 — DADOS DA PRÓPRIA EMPRESA (emitente do orçamento).
 *
 * PROBLEMA (02/12/2026, relatado pelo dono): o PDF gerado pela tela do Rota
 * imprime só a logo da Perferro — sem CNPJ, endereço, telefone e e-mail. Por
 * causa disso a Tina não conseguia fechar o orçamento pela tela e montou um PDF
 * por fora, com os dados digitados à mão. Isso é exatamente o tipo de contorno
 * que o dono proibiu: o documento tem de sair do sistema.
 *
 * CAUSA RAIZ: não existia onde guardar os dados da emitente. Procurei em todas
 * as coleções e não havia nenhuma com CNPJ/endereço da própria empresa.
 *
 * SOLUÇÃO: coleção de registro único (`empresa`), com os campos que aparecem
 * no cabeçalho do orçamento e da OS. Quem lê é o gerador de PDF; quem edita é o
 * administrador, em Configurações.
 *
 * POR QUE REGISTRO ÚNICO E NÃO UMA COLEÇÃO DE EMPRESAS: a Perferro emite por
 * um CNPJ só. Criar lista abriria a porta para dois documentos com emitentes
 * diferentes e ninguém saber qual é o certo. Se um dia houver filial emitindo,
 * aí sim vira lista — e será uma decisão com data e motivo.
 *
 * ATENÇÃO AO VALIDADOR: criar e salvar a coleção antes de qualquer busca; e
 * nenhum nome de coleção citado em comentário neste arquivo.
 */
migrate(
  (app) => {
    const nova = new Collection({
      name: 'empresa',
      type: 'base',
      // Dado público por natureza (vai no papel), mas a escrita é só do admin:
      // trocar o CNPJ da emitente num sistema fiscal é coisa de administrador.
      listRule: '@request.auth.id != ""',
      viewRule: '@request.auth.id != ""',
      createRule: '@request.auth.role = "admin"',
      updateRule: '@request.auth.role = "admin"',
      deleteRule: '@request.auth.role = "admin"',
    })

    let col = null
    try {
      app.save(nova)
      col = app.findCollectionByNameOrId('empresa')
    } catch (_) {
      col = app.findCollectionByNameOrId('empresa')
    }

    const GUARDAR = {}
    for (let i = 0; i < col.fields.length; i++) GUARDAR[col.fields[i].name] = true

    const texto = function (nome) {
      if (GUARDAR[nome]) return
      col.fields.add(new TextField({ name: nome }))
    }

    texto('razao_social')
    texto('nome_fantasia')
    texto('cnpj')
    texto('inscricao_estadual')
    texto('endereco')
    texto('numero')
    texto('complemento')
    texto('bairro')
    texto('cidade')
    texto('uf')
    texto('cep')
    texto('telefone')
    texto('whatsapp')
    texto('email')
    texto('site')
    // Caminho da logo (arquivo do projeto ou URL). Fica em texto para o
    // gerador de PDF resolver com a mesma função `absoluta()` que já existe.
    texto('logo')
    // Texto livre que entra no rodapé de todo orçamento: garantia, condições
    // gerais, observação fiscal. Uma linha por item, separadas por quebra.
    texto('rodape_orcamento')

    app.save(col)

    // ---------- seed idempotente ----------
    // Os dados reais da Perferro, conferidos na conversa de 02/12/2026 e no
    // cadastro do Bling. Sem seed, a coleção nasceria vazia e o PDF voltaria a
    // sair sem emitente — o problema continuaria, só que "arrumado".
    let existentes = []
    try {
      existentes = app.findRecordsByFilter('empresa', 'id != ""', 'id', 5, 0)
    } catch (_) {
      existentes = []
    }
    if (!existentes || existentes.length === 0) {
      const reg = new Record(app.findCollectionByNameOrId('empresa'))
      reg.set('razao_social', 'PERFERRO CLIMATIZADORES LTDA')
      reg.set('nome_fantasia', 'Perferro Climatizadores')
      reg.set('cnpj', '22.159.872/0001-30')
      reg.set('endereco', 'Rua Pista Exclusiva do Parque Industrial')
      reg.set('numero', '683')
      reg.set('complemento', 'Sala A')
      reg.set('cidade', 'Peabiru')
      reg.set('uf', 'PR')
      reg.set('cep', '87.250-000')
      reg.set('telefone', '(44) 3531-1150')
      reg.set('email', 'contato@climatizadoresperferro.com.br')
      reg.set(
        'rodape_orcamento',
        'Validade da proposta conforme data indicada. DIFAL (diferencial de alíquota) por conta do cliente, quando aplicável.',
      )
      app.save(reg)
    }
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('empresa')
      if (col) app.delete(col)
    } catch (_) {}
  },
)
