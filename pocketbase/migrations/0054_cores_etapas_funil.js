/// <reference path="../pb_data/types.d.ts" />

/**
 * 0054 — Uma cor por etapa do funil.
 *
 * PROBLEMA (relatado pelo dono em 24/11/2026): "as etapas estão com as cores
 * repetidas".
 *
 * Eu havia usado só 4 cores para 10 etapas (sky, amber, emerald, slate), com a
 * ideia de que cor significaria FASE — azul = início, âmbar = meio, verde =
 * fim. Na prática não funciona: quatro colunas verdes seguidas são
 * indistinguíveis de relance, e o vendedor não consegue dizer "estou na
 * coluna 8" olhando a cor. Cada coluna precisa da sua própria cor.
 *
 * A PROGRESSÃO AQUI TEM SENTIDO, não é arco-íris:
 *   frio (azul/cinza) → aprofundando (índigo/violeta) → quente (âmbar/laranja)
 *   → verde (fechou) → cinza (perdeu)
 * Ou seja: quanto mais perto de fechar, mais quente; fechado é verde; perdido
 * é cinza apagado.
 *
 * Cinza (slate) fica reservado ao PERDIDO, para nunca competir visualmente com
 * uma etapa viva. Vermelho também não entra: é a cor do atraso e do erro no
 * resto do sistema, e uma etapa vermelha pareceria problema.
 *
 * A tela (`ComercialFunil.tsx`) precisa conhecer todas essas cores — nesta
 * mesma versão o mapa de cores dela foi ampliado. Cor que o banco grava e a
 * tela não conhece cai no padrão azul, e a etapa perde a identidade.
 */
migrate(
  (app) => {
    // ordem -> cor. Slug simples; a tela mapeia slug para classe Tailwind.
    const cores = [
      { ordem: 1, cor: 'slate', nome: 'Novo contato' },
      { ordem: 2, cor: 'sky', nome: 'Em contato' },
      { ordem: 3, cor: 'cyan', nome: 'Qualificado' },
      { ordem: 4, cor: 'indigo', nome: 'Orçamento enviado' },
      { ordem: 5, cor: 'violet', nome: 'Negociação' },
      { ordem: 6, cor: 'fuchsia', nome: 'Fechamento' },
      { ordem: 7, cor: 'emerald', nome: 'Venda Realizada' },
      { ordem: 8, cor: 'green', nome: 'OS agendada' },
      { ordem: 9, cor: 'teal', nome: 'Finalizado' },
      { ordem: 10, cor: 'rose', nome: 'Perdido' },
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
    // Volta às cores por fase (4 cores repetidas).
    const volta = [
      { ordem: 1, cor: 'sky' },
      { ordem: 2, cor: 'sky' },
      { ordem: 3, cor: 'amber' },
      { ordem: 4, cor: 'amber' },
      { ordem: 5, cor: 'amber' },
      { ordem: 6, cor: 'emerald' },
      { ordem: 7, cor: 'emerald' },
      { ordem: 8, cor: 'emerald' },
      { ordem: 9, cor: 'emerald' },
      { ordem: 10, cor: 'slate' },
    ]
    for (let i = 0; i < volta.length; i++) {
      const c = volta[i]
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
)
