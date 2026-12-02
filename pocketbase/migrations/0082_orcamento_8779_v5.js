/// <reference path="../pb_data/types.d.ts" />

/**
 * 0082 — ORC-2026-8779 versão 5 (a 0081 não conseguiu criar).
 *
 * POR QUE ESTE ARQUIVO EXISTE: a 0081 rodou sem erro de build, criou o campo
 * `model` e completou a descrição do CP1500, mas a versão 5 do orçamento NÃO
 * apareceu. Como a 0081 já está aplicada, migration aplicada não reexecuta —
 * a correção do dado precisa de uma migration nova. (Regra do runbook.)
 *
 * CAUSA PROVÁVEL: `reg.set()` num campo que não existe na coleção não devolve
 * erro de build, dá exceção em tempo de execução — e o `try/catch` da 0081
 * engoliu. O `GET` da rota aceitava campos extras em silêncio, o que escondeu
 * o problema quando testei pela API.
 *
 * O QUE MUDA AQUI: copio APENAS os campos que existem de verdade na coleção,
 * conferindo antes de escrever. E deixo o erro subir no log em vez de engolir.
 */

function camposDe(app, colecao) {
  const col = app.findCollectionByNameOrId(colecao)
  const nomes = {}
  for (let i = 0; i < col.fields.length; i++) nomes[col.fields[i].name] = true
  return nomes
}

migrate(
  (app) => {
    let propostas = []
    try {
      propostas = app.findRecordsByFilter('crm_propostas', "numero ~ '8779'", '-versao', 20, 0)
    } catch (_) {
      propostas = []
    }
    if (!propostas || !propostas.length) return

    let v4 = null
    for (let i = 0; i < propostas.length; i++) {
      if (Number(propostas[i].get('versao')) === 4) v4 = propostas[i]
    }
    // Sem v4 não há de onde partir; e se já existe a 5, não duplica.
    if (!v4) return
    for (let i = 0; i < propostas.length; i++) {
      if (Number(propostas[i].get('versao')) === 5) return
    }

    const podeNoOrcamento = camposDe(app, 'crm_propostas')

    let cat = null
    try {
      cat = app.findFirstRecordByFilter('catalog_items', 'code = {:c}', { c: 'CP1500' })
    } catch (_) {}

    const fotos = cat ? cat.getStringSlice('fotos') : []
    const fotosUrls = []
    for (let f = 0; f < fotos.length; f++) {
      fotosUrls.push(
        '/api/files/' +
          cat.collection().id +
          '/' +
          cat.id +
          '/' +
          encodeURIComponent(String(fotos[f])),
      )
    }
    const descricaoCadastro = cat ? cat.getString('description') : ''
    const especificacoes = cat ? cat.getString('especificacoes') : ''

    /**
     * ARMADILHA DO JSVM (custou duas tentativas em 02/12/2026): num campo
     * `json`, `record.get()` devolve BYTES, não o valor. E `Array.isArray(bytes)`
     * dá `true` — então a leitura "certa" virava uma lista de números, um por
     * caractere. O laço abaixo criava centenas de itens vazios e o JSON
     * estourava o limite de 200 KB da coleção ("maximum allowed JSON size").
     *
     * O único jeito seguro: `getString()` + `JSON.parse`.
     */
    let itens = []
    try {
      const textoItens = v4.getString('itens')
      if (textoItens) itens = JSON.parse(textoItens)
      if (!Array.isArray(itens)) itens = []
    } catch (_) {
      itens = []
    }

    const itensNovos = []
    for (let k = 0; k < itens.length; k++) {
      const it = itens[k] || {}
      const novo = {}
      for (const chave in it) {
        if (chave === 'observacao') continue // duto não mora no item
        novo[chave] = it[chave]
      }
      if (cat) novo['catalog_item_id'] = cat.id
      // Descrição do CADASTRO, não o nome do modelo — pedido do dono.
      if (descricaoCadastro) novo['descricao'] = descricaoCadastro
      if (especificacoes) novo['especificacoes'] = especificacoes
      if (fotosUrls.length) {
        novo['foto'] = fotosUrls[0]
        novo['fotos'] = fotosUrls // as três, como no cadastro
      }
      itensNovos.push(novo)
    }

    // Observações sem o representante (o PDF já tem o quadro do parceiro).
    const linhas = (v4.getString('observacoes') || '').split('\n')
    const mantidas = []
    for (let l = 0; l < linhas.length; l++) {
      if (/representante|juraaci|regis/i.test(linhas[l])) continue
      mantidas.push(linhas[l])
    }
    const obsNova = mantidas
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim()

    const v5 = new Record(app.findCollectionByNameOrId('crm_propostas'))
    const copiar = [
      'numero',
      'negociacao_id',
      'valor_total',
      'cliente_nome',
      'condicoes',
      'validade',
      'representante_nome',
      'representante_telefone',
      'representante_email',
      'revendedor_id',
    ]
    for (let c = 0; c < copiar.length; c++) {
      if (!podeNoOrcamento[copiar[c]]) continue
      v5.set(copiar[c], v4.get(copiar[c]))
    }
    v5.set('versao', 5)
    v5.set('status', 'rascunho')
    v5.set('itens', itensNovos)
    v5.set('observacoes', obsNova)
    v5.set('criado_em', new Date().toISOString())
    app.save(v5)
  },
  (app) => {
    try {
      const lista = app.findRecordsByFilter(
        'crm_propostas',
        "numero ~ '8779' && versao = 5",
        '-versao',
        10,
        0,
      )
      for (let i = 0; i < (lista || []).length; i++) app.delete(lista[i])
    } catch (_) {}
  },
)
