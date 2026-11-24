/// <reference path="../pb_data/types.d.ts" />

/**
 * 0055 — Cores de etapa BEM separadas, não tons vizinhos.
 *
 * SEGUNDA RECLAMAÇÃO (24/11/2026): "tons de cores, como azul, roxo e verde,
 * ficaram praticamente a mesma cor, evite usar tons pouco diferentes".
 *
 * O ERRO DA 0054: eu usei uma progressão de matizes VIZINHOS — azul → ciano →
 * índigo → violeta → fúcsia num lado, e esmeralda → verde → verde-água no
 * outro. São 10 valores distintos no banco e indistinguíveis no olho: em ponto
 * de 8 px, #0ea5e9 (azul) e #22d3ee (ciano) são a mesma mancha.
 *
 * REGRA NOVA: matiz bem separado, no máximo DUAS etapas por família, e quando
 * repetir, um tom muito mais escuro — nunca dois tons próximos.
 *
 *   cinza    claro  -> Novo contato
 *   azul             -> Em contato
 *   amarelo          -> Qualificado
 *   laranja          -> Orçamento enviado
 *   rosa             -> Negociação
 *   roxo             -> Fechamento
 *   verde            -> Venda Realizada
 *   ciano            -> OS agendada
 *   verde    escuro  -> Finalizado      (2ª vez do verde, bem mais escuro)
 *   cinza    escuro  -> Perdido         (2ª vez do cinza, bem mais escuro)
 *
 * Oito famílias de matiz para dez etapas, cada repetição em tom distante.
 * Vermelho continua fora: é a cor de atraso e erro no resto do sistema.
 */
migrate(
  (app) => {
    const cores = [
      { ordem: 1, cor: 'slate', nome: 'Novo contato' },
      { ordem: 2, cor: 'blue', nome: 'Em contato' },
      { ordem: 3, cor: 'yellow', nome: 'Qualificado' },
      { ordem: 4, cor: 'orange', nome: 'Orçamento enviado' },
      { ordem: 5, cor: 'pink', nome: 'Negociação' },
      { ordem: 6, cor: 'purple', nome: 'Fechamento' },
      { ordem: 7, cor: 'green', nome: 'Venda Realizada' },
      { ordem: 8, cor: 'cyan', nome: 'OS agendada' },
      { ordem: 9, cor: 'green-dark', nome: 'Finalizado' },
      { ordem: 10, cor: 'slate-dark', nome: 'Perdido' },
    ]

    for (let i = 0; i < cores.length; i++) {
      const c = cores[i]
      let reg = null
      try {
        reg = app.findFirstRecordByFilter('crm_etapas', 'ordem = {:o}', { o: c.ordem })
      } catch (_) {
        reg = null
      }
      if (!reg) continue
      reg.set('cor', c.cor)
      app.save(reg)
    }
  },
  (app) => {
    // Volta às cores da 0054 (tons vizinhos).
    const volta = [
      'slate',
      'sky',
      'cyan',
      'indigo',
      'violet',
      'fuchsia',
      'emerald',
      'green',
      'teal',
      'rose',
    ]
    for (let i = 0; i < volta.length; i++) {
      let reg = null
      try {
        reg = app.findFirstRecordByFilter('crm_etapas', 'ordem = {:o}', { o: i + 1 })
      } catch (_) {
        reg = null
      }
      if (!reg) continue
      reg.set('cor', volta[i])
      app.save(reg)
    }
  },
)
