/// <reference path="../pb_data/types.d.ts" />

/**
 * 0087 — FICHA TECNICA DOS PRODUTOS DO CATALOGO, DIRETO DO SITE.
 *
 * PEDIDO DO DONO (02/12/2026): "Atualizar o cadastro de todos os equipamentos
 * conforme feito com o CP1500, com a descricao e especificacoes corretas e
 * imagens de cada um, use o bling e o site como fonte."
 *
 * FONTE: climatizadoresperferro.com.br, lida produto a produto. A descricao vem
 * do schema.org de cada pagina; a ficha, da tabela de especificacoes da propria
 * pagina; o peso, do mesmo schema.org.
 *
 * NADA FOI INVENTADO. Onde o site nao publica dimensao, o campo fica sem ela —
 * ficha incompleta e melhor que numero errado com que o cliente prepara a obra.
 * E por isso que "Motor" NAO aparece: a unica ocorrencia de "motor" na pagina
 * era o MENU de pecas ("Bomba d'agua"), e gravar aquilo afirmaria especificacao
 * falsa no orcamento.
 *
 * POR QUE MIGRATION: o preview perde dado entre builds. O texto foi gravado por
 * API, mas sem isto a proxima publicacao apagaria e o catalogo voltaria a ter
 * so o nome do modelo.
 *
 * AS IMAGENS NAO ESTAO AQUI: arquivo binario nao entra por migration de texto.
 * Foram enviadas por upload real (2 por produto, vindas do site).
 */
migrate(
  (app) => {
    const dados = [
      {
        code: 'CP1100',
        description:
          'Climatizador de parede para mercados, restaurantes, lojas e padarias. Vazão de 30.000 m³/h, controle remoto e consumo de apenas 0,9kW/h.',
        especificacoes:
          'Voltagem: 220V\nConsumo: 0,9 kW/h\nPainel: Digital\nPotência: 1,5 CV 4P\nPeso: 90 kg',
      },
      {
        code: 'CP1400',
        description:
          'Climatizador de parede para grandes ambientes, indústrias e igrejas. Baixo consumo de energia (1,2 kW/h), painel digital e controle remoto.',
        especificacoes:
          'Voltagem: 220V\nConsumo: 1,2 kW/h\nPainel: Digital\nPotência: 1,5 CV 4P\nPeso: 130 kg',
      },
      {
        code: 'CP1500',
        description:
          'Climatizador evaporativo de teto CP1500, vazão de 55.000 m³/h. Indicado para grandes ambientes, comércios e indústrias que precisam de renovação de ar com baixo consumo de energia.',
        especificacoes:
          'Voltagem: 220V\nConsumo: 1,2 kW/h\nPainel: Digital\nPotência: 1,5 CV 4P\nPeso: 115 kg',
      },
      {
        code: 'CP2800',
        description:
          'Climatizador evaporativo de parede CP2800, vazão de 100.000 m³/h. Alta eficiência para grandes espaços industriais.',
        especificacoes: 'Voltagem: 220V\nConsumo: 1,2 kW/h\nPainel: Digital\nPotência: 1,5 CV 4P',
      },
      {
        code: 'CP600',
        description:
          'Climatizador de parede para residências, escritórios, padarias e salões. Vazão de 13.000 m³/h, econômico (0,9 kW/h) e compacto.',
        especificacoes:
          'Voltagem: 220V\nConsumo: 0,9 kW/h\nPainel: Digital\nPotência: 1,5 CV 4P\nPeso: 50 kg',
      },
      {
        code: 'CP650',
        description:
          'Climatizador evaporativo portátil CP650. Vazão de 13.000 m³/h, reservatório de 130 L e baixo consumo de energia.',
        especificacoes:
          'Voltagem: 220V\nConsumo: 0,9 kW/h\nPainel: Digital\nPotência: 1,5 CV 4P\nPeso: 50 kg',
      },
      {
        code: 'CP800',
        description:
          'Climatizador CP800, com controle digital e alta vazão para ambientes industriais e comerciais.',
        especificacoes: 'Voltagem: 220V\nConsumo: 1,2 kW/h\nPainel: Digital\nPotência: 1,5 CV 4P',
      },
      {
        code: 'CP840',
        description:
          'Climatizador de parede para residências, escritórios, padarias e salões. Vazão de 24.000 m³/h, com economia de energia e conforto térmico.',
        especificacoes:
          'Voltagem: 220V\nConsumo: 1,2 kW/h\nPainel: Digital\nPotência: 1,5 CV 4P\nPeso: 66 kg',
      },
      {
        code: 'CP900',
        description:
          'Climatizador de teto residencial e comercial. Indicado para padarias, escritórios, salões e residências grandes, com baixo consumo.',
        especificacoes:
          'Voltagem: 220V\nConsumo: 1,2 kW/h\nPainel: Digital\nPotência: 1,5 CV 4P\nPeso: 95 kg',
      },
      {
        code: 'CP950',
        description:
          'Climatizador evaporativo portátil CP950. Vazão de 30.000 m³/h, reservatório de 115 L e alta eficiência para grandes ambientes.',
        especificacoes:
          'Voltagem: 220V\nConsumo: 1,2 kW/h\nPainel: Digital\nPotência: 1,5 CV 4P\nPeso: 95 kg',
      },
    ]

    /**
     * Grava em TODOS os registros com aquele código (há CP840 duplicado no
     * cadastro). Não sobrescreve texto que alguém já revisou à mão: só preenche
     * campo vazio ou texto curto, que é o resíduo genérico antigo.
     */
    for (let i = 0; i < dados.length; i++) {
      const d = dados[i]
      let lista = []
      try {
        lista = app.findRecordsByFilter(
          'catalog_items',
          'code = {:c} || name = {:c}',
          'id',
          20,
          0,
          { c: d.code },
        )
      } catch (_) {
        lista = []
      }

      for (let k = 0; k < (lista || []).length; k++) {
        const rec = lista[k]
        if (rec.getString('type') !== 'product') continue

        const descAtual = rec.getString('description') || ''
        const espAtual = rec.getString('especificacoes') || ''

        if (!rec.getString('model')) rec.set('model', d.code)
        // Só substitui a descrição curta (o genérico tinha ~34 caracteres).
        if (d.description && descAtual.length < 100) rec.set('description', d.description)
        if (d.especificacoes && espAtual.length < 40) rec.set('especificacoes', d.especificacoes)
        app.save(rec)
      }
    }
  },
  (app) => {
    // Sem reversão: restaurar o texto genérico apagaria informação correta.
  },
)
