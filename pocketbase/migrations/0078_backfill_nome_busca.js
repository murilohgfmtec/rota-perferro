/// <reference path="../pb_data/types.d.ts" />

/**
 * 0078 — PREENCHER `nome_busca` NOS CONTATOS QUE JÁ EXISTEM.
 *
 * POR QUE ESTA MIGRATION EXISTE (01/12/2026): a 0077 criou o campo
 * `nome_busca`, mas campo novo nasce VAZIO nos registros antigos. A busca da
 * rota de contatos passou a filtrar por ele e passou a devolver ZERO para
 * qualquer termo — porque todos os contatos sincronizados antes da 0077 têm
 * `nome_busca` em branco. Testei e deu exatamente isso: `busca=tradicao`
 * respondeu total 0.
 *
 * É o mesmo tipo de armadilha que já custou caro aqui: mudar a regra de leitura
 * sem preencher o dado que a regra lê faz o sistema "funcionar" e não achar
 * nada — pior que dar erro, porque parece que o cliente não existe.
 *
 * O QUE ELA NÃO FAZ: `fantasia` não pode ser preenchida aqui. Esse dado só
 * existe no Bling, e depende de uma sincronização com token válido. Enquanto
 * isso, a busca já funciona pela razão social (que é o que o dono usa).
 */
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('bling_contatos')

    // Normalizador local: acento fora, minúsculo, espaços colapsados. A mesma
    // regra do hook, repetida aqui de propósito — a migration não enxerga
    // funções de outro arquivo no JSVM.
    const normalizar = function (texto) {
      let s = String(texto || '').toLowerCase()
      const de = 'áàâãäéèêëíìîïóòôõöúùûüçñ'
      const para = 'aaaaaeeeeiiiiooooouuuucn'
      let saida = ''
      for (let i = 0; i < s.length; i++) {
        const ch = s.charAt(i)
        const pos = de.indexOf(ch)
        saida += pos >= 0 ? para.charAt(pos) : ch
      }
      return saida.replace(/\s+/g, ' ').replace(/^\s+|\s+$/g, '')
    }

    const todos = app.findRecordsByFilter('bling_contatos', 'id != ""', 'id', 5000, 0)
    let preenchidos = 0
    for (let i = 0; i < todos.length; i++) {
      const r = todos[i]
      const nome = r.getString('nome')
      const fantasia = r.getString('fantasia')
      const atual = r.getString('nome_busca')
      const calculado = normalizar(nome + ' ' + fantasia)
      if (calculado !== '' && calculado !== atual) {
        r.set('nome_busca', calculado)
        try {
          app.save(r)
          preenchidos++
        } catch (_) {}
      }
    }
    $app.logger().info('0078: nome_busca preenchido', 'registros', String(preenchidos))
  },
  (app) => {
    // Reversão: limpar o campo normalizado. Os registros continuam íntegros;
    // a busca volta a depender da sincronização.
    const todos = app.findRecordsByFilter('bling_contatos', 'id != ""', 'id', 5000, 0)
    for (let i = 0; i < todos.length; i++) {
      const r = todos[i]
      if (r.getString('nome_busca')) {
        r.set('nome_busca', '')
        try {
          app.save(r)
        } catch (_) {}
      }
    }
  },
)
