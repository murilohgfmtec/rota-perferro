/// <reference path="../pb_data/types.d.ts" />

/**
 * MÃO DE OBRA — serviços da Perferro no catálogo (02/12/2026).
 *
 * PEDIDO DO DONO: "ao realizar a troca de alguma peça, o técnico também precisa
 * inserir o valor da mão de obra dessa troca. Crie um serviço no catálogo
 * chamado MÃO DE OBRA, mas não consigo adicionar como item na hora de finalizar
 * a OS."
 *
 * O QUE ACONTECIA: o catálogo tinha 1 serviço chamado "MÃO DE OBRA", e o
 * seletor do relatório só listava o ESTOQUE DO TÉCNICO. Serviço não existe em
 * estoque (não acaba, não tem saldo), então nunca aparecia para escolher. Não
 * era falta de cadastro — era falta de caminho.
 *
 * O QUE ESTA MIGRATION FAZ
 * Cadastra os 22 serviços da tabela oficial de preços enviada pelo dono.
 * `type = 'service'` é o que impede a baixa de estoque (stockMovements só
 * movimenta product/part) e `unit = 'serviço'` deixa claro que não há
 * quantidade.
 *
 * IDEMPOTENTE: só cria o que não existir pelo nome, comparando sem acento e
 * sem caixa. Rodar de novo não duplica.
 *
 * NÃO ATIVADA: "ESTRUTURA METÁLICA" (R$ 13.000) e "ESTRUTURA DE TUBOS E PORTAS"
 * (R$ 14.533) entram como serviço normal — são venda de estrutura, não mão de
 * obra avulsa, mas o dono as listou junto e o técnico precisa poder lançar.
 */
migrate(
  (app) => {
    const tabela = [
      ['MÃO DE OBRA TROCA DE CORREIA', 150],
      ['MÃO DE OBRA TROCA DE HÉLICE', 500],
      ['MÃO DE OBRA DA TROCA DE INVERSOR', 500],
      ['MÃO DE OBRA DA TROCA DE BOMBA', 250],
      ['MÃO DE OBRA DA TROCA DE PLACAS EVAPORATIVAS', 500],
      ['MÃO DE OBRA DA TROCA DE ROLAMENTO DA HÉLICE', 500],
      ['MÃO DE OBRA DA TROCA DO MOTOR', 500],
      ['RELOCAÇÃO DE EQUIPAMENTO', 3000],
      ['MÃO DE OBRA DA TROCA DO SWING', 250],
      ['MÃO DE OBRA TROCA HIDRÁULICA DO APARELHO', 250],
      ['MÃO DE OBRA DA TROCA DO SENSOR', 150],
      ['MÃO DE OBRA DE VAZAMENTO', 300],
      ['ESTRUTURA DE TUBOS E PORTAS', 14533],
      ['MÃO DE OBRA TROCA DE GRADE DUPLA', 400],
      ['MÃO DE OBRA TROCA DE HÉLICE E ARANHA', 500],
      ['MÃO DE OBRA TROCA DE DIFUSOR SEXTAVADO TETO', 500],
      ['MÃO DE OBRA TROCA KIT CUBO POLIA', 500],
      ['MÃO DE OBRA TROCA POLIA DO MOTOR', 300],
      ['MÃO DE OBRA TROCA DE TELA DE PROTEÇÃO PARA PLACA EVAPORATIVA', 400],
      ['INSTALAÇÃO', 250],
      ['ESTRUTURA METÁLICA', 13000],
      ['SERVIÇO ELETRICO', 250],
    ]

    // Normaliza para comparar: sem acento, sem caixa, espaço único.
    const normalizar = (t) =>
      String(t || '')
        .toUpperCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/\s+/g, ' ')
        .trim()

    // Serviços que já existem (para não duplicar).
    let existentes = []
    try {
      existentes = app.findRecordsByFilter('catalog_items', 'type = "service"', '', 500, 0)
    } catch (_) {
      existentes = []
    }
    const jaTem = {}
    for (let i = 0; i < existentes.length; i++) {
      jaTem[normalizar(existentes[i].getString('name'))] = existentes[i]
    }

    const colecao = app.findCollectionByNameOrId('catalog_items')
    let criados = 0

    for (let i = 0; i < tabela.length; i++) {
      const nome = tabela[i][0]
      const preco = tabela[i][1]
      const chave = normalizar(nome)

      const atual = jaTem[chave]
      if (atual) {
        // Já existe: acerta o preço e liga, sem duplicar.
        atual.set('price', preco)
        atual.set('type', 'service')
        atual.set('active', true)
        try {
          app.save(atual)
        } catch (_) {}
        continue
      }

      const rec = new Record(colecao)
      rec.set('name', nome)
      rec.set('type', 'service')
      rec.set('unit', 'serviço')
      rec.set('price', preco)
      rec.set('active', true)
      try {
        app.save(rec)
        criados++
      } catch (err) {
        // Nome repetido no meio da lista: segue, não derruba a migration.
      }
    }

    app.logger().info('mao de obra: ' + criados + ' servico(s) criado(s)')
  },
  (app) => {
    // Reverter: NÃO apaga nada. Um serviço pode já estar em orçamento ou em
    // relatório de OS; apagar deixaria o histórico apontando para o vazio.
  },
)
