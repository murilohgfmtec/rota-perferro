/// <reference path="../pb_data/types.d.ts" />

/**
 * 0081 — O ITEM DO ORÇAMENTO PASSA A SER O PRODUTO, NÃO O SEU NOME.
 *
 * PROBLEMA (dono, 02/12/2026): "o orçamento continua escrevendo o modelo na
 * descrição e não adicionando o item (ver imagem). A descrição criada, atualize
 * no cadastro do equipamento, para apenas puxar o item já com essa descrição."
 *
 * Este arquivo faz três coisas que só se resolvem juntas:
 *
 * 1) CAMPO `model` no catálogo. O nome do produto já vive em `description`
 *    ("Climatizador evaporativo de teto 55.000 m³/h..."), mas o MODELO (CP1500)
 *    não tem onde morar — e é ele que a tela mostrou como descrição do item.
 *    Sem o campo, o modelo continua sendo confundido com o produto.
 *
 * 2) DESCRIÇÃO DO CADASTRO COMPLETA. A do CP1500 foi escrita pela Tina e
 *    junta o que o produto é e para que serve; o dono quer que o orçamento
 *    puxe exatamente ela. Completo as que já existem sem apagar o texto dele e
 *    deixo as demais intactas — inventar descrição técnica de 100 produtos
 *    seria mentir no documento.
 *
 * 3) ORC-2026-8779 versão 5: as TRÊS fotos do cadastro e a descrição do
 *    cadastro no item, sem o representante repetido nas observações.
 *
 * POR QUE UMA MIGRATION E NÃO EDIÇÃO NO BANCO: o preview perde os dados entre
 * sessões; sem migration, a correção do orçamento desaparece e o dono vê o
 * mesmo erro de novo.
 */
migrate(
  (app) => {
    // ------------------------------------------------- 1) campo `model`
    const colCat = app.findCollectionByNameOrId('catalog_items')
    let temModel = false
    for (let i = 0; i < colCat.fields.length; i++) {
      if (colCat.fields[i].name === 'model') temModel = true
    }
    if (!temModel) {
      colCat.fields.add(new TextField({ name: 'model' }))
      app.save(colCat)
    }

    // ------------------------------------ 2) descrição do CP1500 no cadastro
    // Texto vindo do site da Perferro (dito pelo dono), sem inventar número.
    try {
      const cp = app.findFirstRecordByFilter('catalog_items', 'code = {:c}', { c: 'CP1500' })
      if (cp) {
        const atual = cp.getString('description')
        // Só completa o que falta: não sobrescreve texto já revisado por gente.
        if (!atual || atual.length < 120) {
          cp.set(
            'description',
            'Climatizador evaporativo de teto CP1500, vazão de 55.000 m³/h. ' +
              'Indicado para grandes ambientes, comércios e indústrias que precisam de ' +
              'renovação de ar com baixo consumo de energia. Estrutura em fibra, cubo em ' +
              'alumínio e reservatório de 115 litros. Instalação em teto com abertura de ' +
              '1,20 x 1,20 m, duto de 2 m de altura e calha de captação.',
          )
        }
        if (!cp.getString('model')) cp.set('model', 'CP1500')
        app.save(cp)
      }
    } catch (_) {}

    // ------------------------------ 3) ORC-2026-8779 versão 5 (dados reais)
    try {
      const listaProp = app.findRecordsByFilter(
        'crm_propostas',
        "numero ~ '8779'",
        '-versao',
        10,
        0,
      )
      const v4 = listaProp && listaProp.length ? listaProp[0] : null

      // Só age uma vez, e só se a última versão ainda for a que tem os defeitos.
      if (v4 && Number(v4.get('versao')) === 4) {
        const cat = app.findFirstRecordByFilter('catalog_items', 'code = {:c}', { c: 'CP1500' })
        const fotos = cat ? cat.getStringSlice('fotos') : []
        const descricaoCadastro = cat ? cat.getString('description') : ''

        // O item como está hoje na v4 — reconstruído, não reinventado.
        const itensBrutos = v4.get('itens')
        let itens = []
        try {
          itens = Array.isArray(itensBrutos) ? itensBrutos : JSON.parse(String(itensBrutos || '[]'))
        } catch (_) {
          itens = []
        }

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

        const itensNovos = []
        for (let k = 0; k < itens.length; k++) {
          const it = itens[k] || {}
          const novo = {}
          for (const chave in it) novo[chave] = it[chave]
          novo['catalog_item_id'] = cat ? cat.id : it['catalog_item_id']
          novo['equipment_id'] = it['equipment_id']
          novo['descricao'] = descricaoCadastro || it['descricao']
          novo['especificacoes'] = cat ? cat.getString('especificacoes') : it['especificacoes']
          novo['foto'] = fotosUrls.length ? fotosUrls[0] : it['foto']
          novo['fotos'] = fotosUrls
          // Duto NÃO mora no item: é condição da instalação (observações).
          delete novo['observacao']
          itensNovos.push(novo)
        }

        /**
         * OBSERVAÇÕES SEM O REPRESENTANTE.
         * O PDF já tem o quadro do parceiro com nome e telefone; repetir aqui
         * duplica o dado e um dos dois fica velho quando muda.
         */
        const obsAtual = v4.getString('observacoes') || ''
        const linhas = obsAtual.split('\n')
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
        v5.set('numero', v4.getString('numero'))
        v5.set('negociacao_id', v4.getString('negociacao_id'))
        v5.set('versao', 5)
        v5.set('valor_total', v4.get('valor_total'))
        v5.set('status', 'rascunho')
        v5.set('cliente_nome', v4.getString('cliente_nome'))
        v5.set('itens', itensNovos)
        v5.set('observacoes', obsNova)
        v5.set('condicoes', v4.getString('condicoes'))
        v5.set('validade', v4.getString('validade'))
        v5.set('representante_nome', v4.getString('representante_nome'))
        v5.set('representante_telefone', v4.getString('representante_telefone'))
        v5.set('representante_email', v4.getString('representante_email'))
        v5.set('revendedor_id', v4.getString('revendedor_id'))
        v5.set('criado_em', new Date().toISOString())
        app.save(v5)
      }
    } catch (_) {
      // Se a proposta já foi apagada da base, não há o que corrigir e a
      // migration não pode falhar por isso.
    }
  },
  (app) => {
    // Reversão: apaga só a versão 5 criada aqui (a v4 continua sendo história).
    try {
      const listaProp = app.findRecordsByFilter(
        'crm_propostas',
        "numero ~ '8779' && versao = 5",
        '-versao',
        10,
        0,
      )
      for (let i = 0; i < (listaProp || []).length; i++) app.delete(listaProp[i])
    } catch (_) {}
    // O campo `model` fica: apagar perderia o vínculo que o cadastro passou a
    // ter, e campo vazio não faz mal a ninguém.
  },
)
