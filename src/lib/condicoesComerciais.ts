/**
 * Condição comercial PADRÃO da Perferro.
 *
 * Pedido do dono (19/11/2026): "30% da entrega, restante 5x sem juros no boleto".
 *
 * ATUALIZADO EM 02/12/2026 — pedido do dono: "inserir os valores de pagamento
 * de cada parcela e da entrada. será tudo no boleto. Este modelo de orçamento
 * precisa ser padrão para todos os orçamentos dentro do rota".
 *
 * O QUE MUDOU: antes o texto era fixo e NÃO trazia valor nenhum — o cliente
 * recebia "30% na entrega, restante em 5x" e tinha de calcular quanto era cada
 * boleto. Agora o texto é GERADO a partir do total do orçamento e mostra o
 * valor da entrada e o de cada parcela, com a soma fechando exatamente no
 * total (a diferença de arredondamento vai na última parcela).
 *
 * POR QUE UMA FUNÇÃO E NÃO UMA CONSTANTE: o valor depende do total, e o total
 * muda enquanto o vendedor digita os itens. Uma constante só poderia ser
 * escrita depois de fechar a venda — e aí o texto ficaria dessincronizado
 * assim que alguém alterasse um item.
 *
 * Este arquivo é a FONTE ÚNICA: a tela do orçamento nasce com este texto, ele
 * é regenerado a cada mudança de total, e o agente comercial usa o mesmo
 * gerador quando o vendedor diz que a condição é padrão. Ficar em dois lugares
 * faria a tela e o agente divergirem — e o cliente receberia dois documentos
 * diferentes com o mesmo nome de "padrão".
 *
 * NÃO editar a proporção (30%/5x) sem falar com o dono: é condição comercial,
 * não redação.
 */

/** Entrada padrão: 30% do total. */
export const ENTRADA_PADRAO = 0.3

/** Quantidade de parcelas padrão (além da entrada). */
export const PARCELAS_PADRAO = 5

/** Valor formatado em real brasileiro. */
function brl(v: number): string {
  return (v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

/**
 * Texto padrão das condições para um total.
 *
 * Total zero (orçamento ainda sem itens) devolve a versão em percentual, sem
 * valores — melhor não mostrar "R$ 0,00" para o cliente do que mostrar uma
 * conta que ainda não existe.
 */
export function condicaoPadrao(total: number): string {
  const t = Number(total) || 0
  if (t <= 0) {
    return (
      'Pagamento: entrada de 30% na montagem do equipamento, em boleto bancário; ' +
      'e o restante em 5 parcelas sem juros, em boleto bancário.'
    )
  }

  const entrada = Math.round(t * ENTRADA_PADRAO * 100) / 100
  const restante = Math.round((t - entrada) * 100) / 100
  const parcela = Math.floor((restante / PARCELAS_PADRAO) * 100) / 100
  // A última parcela absorve a diferença de centavos, para a soma fechar
  // exatamente no total. Sem isso o cliente soma e falta (ou sobra) 1 centavo.
  const ultima = Math.round((restante - parcela * (PARCELAS_PADRAO - 1)) * 100) / 100

  /**
   * VENCIMENTO DA ENTRADA — corrigido em 02/12/2026.
   *
   * O dono corrigiu: "a entrada não é no ato da assinatura e sim na montagem
   * do equipamento". A versão anterior dizia "no ato da assinatura", o que
   * cobrava o cliente antes de qualquer serviço prestado.
   */
  const linhas = [`Entrada: ${brl(entrada)} (30%) na montagem do equipamento, em boleto bancário.`]
  if (PARCELAS_PADRAO > 1) {
    linhas.push(
      `${PARCELAS_PADRAO} parcelas de ${brl(parcela)} sem juros, em boleto bancário` +
        (ultima !== parcela ? ` (última de ${brl(ultima)}).` : '.'),
    )
  }
  linhas.push(`Total: ${brl(t)}.`)

  return 'Pagamento:\n' + linhas.join('\n')
}

/** Versão curta, para caber em mensagem de chat sem quebrar linha. */
export const CONDICAO_PADRAO_RESUMO = '30% de entrada + 5x sem juros no boleto'

/**
 * DUTO PADRÃO — regra do dono (02/12/2026).
 *
 * "o duto é padrão para os equipamentos de teto e não parede: sai no orçamento
 * os dutos, salvo quando o usuário pedir para alterar."
 *
 * CONSEQUÊNCIA PRÁTICA: equipamento de TETO (posição "Teto") sai no orçamento
 * com duto já descrito nas observações, sem ninguém digitar. Equipamento de
 * PAREDE não leva duto; e em nenhum dos dois o duto entra na DESCRIÇÃO do item
 * — descrição é do produto (modelo, vazão), duto é condição da instalação.
 *
 * POR QUE AQUI E NÃO NO ITEM: o duto é o mesmo para todo equipamento de teto
 * vendido. Escrever à mão em cada orçamento garante que um deles saia sem.
 *
 * COMO SOBRESCREVER: quem vende pode trocar o texto nas observações do
 * orçamento. A função só fornece o PADRÃO; o campo editado manda.
 */
export const DUTO_TETO_PADRAO =
  'Dutos inclusos para equipamento de teto (medidas conforme o local da instalação).'

/**
 * SUPORTE E MOLDURA — regra do dono (02/12/2026).
 *
 * "Como o duto é regra para os modelos de teto, para os modelos de parede,
 * coloque como regra no orçamento o suporte de instalação e moldura."
 *
 * ESPELHO DA REGRA DO TETO: instalação de teto pede duto; instalação de parede
 * pede suporte de fixação e moldura de acabamento. Um sem o outro deixava o
 * orçamento de parede sem o item que o instalador precisa levar.
 *
 * MESMO LUGAR DO DUTO: nas OBSERVAÇÕES do orçamento, nunca na descrição do
 * item — descrição é do produto, o que a instalação exige é condição.
 */
export const SUPORTE_PAREDE_PADRAO =
  'Instalação em equipamento de parede inclui: suporte de fixação e moldura de acabamento.'

/**
 * O aparelho é de PAREDE?
 *
 * Espelho de `ehEquipamentoDeTeto`. Casa com "parede", "de parede", "na parede"
 * e variações com acento, porque o cadastro é texto livre e falso negativo aqui
 * significa orçamento de parede saindo sem suporte.
 */
export function ehEquipamentoDeParede(posicao: string | null | undefined): boolean {
  if (!posicao) return false
  const p = String(posicao)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
  return p.indexOf('parede') >= 0
}

/**
 * O que a INSTALAÇÃO exige, conforme a posição do aparelho.
 *
 * Devolve uma linha por exigência, no singular: quem chama junta com as demais
 * observações. Aparelho sem posição declarada não recebe nenhuma das duas — não
 * se inventa exigência de instalação para produto que não se sabe onde vai.
 */
export function linhasDeInstalacao(posicao: string | null | undefined): string[] {
  if (ehEquipamentoDeTeto(posicao)) return [DUTO_TETO_PADRAO]
  if (ehEquipamentoDeParede(posicao)) return [SUPORTE_PAREDE_PADRAO]
  return []
}

/**
 * O equipamento é de teto?
 *
 * O Rota guarda a posição em texto livre e o cadastro tem variações reais
 * ("Teto", "teto", "TETO", "No teto"). Comparação sem acento e sem caixa evita
 * o falso negativo — e falso negativo aqui significa orçamento de teto saindo
 * sem duto, que é erro comercial, não de tela.
 */
export function ehEquipamentoDeTeto(posicao: string | null | undefined): boolean {
  if (!posicao) return false
  const p = String(posicao)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
  return p.indexOf('teto') >= 0
}

/**
 * Linha de duto que deve entrar nas observações, ou string vazia.
 *
 * `pedidoDoUsuario` vazio = usa o padrão; preenchido = o que o vendedor disse
 * (inclusive "sem duto"), porque a regra do dono é explícita: o padrão vale
 * "salvo quando o usuário pedir para alterar".
 */
export function linhaDutoParaObservacoes(
  posicao: string | null | undefined,
  pedidoDoUsuario?: string | null,
): string {
  const pedido = String(pedidoDoUsuario || '').trim()
  if (pedido) return pedido
  return ehEquipamentoDeTeto(posicao) ? DUTO_TETO_PADRAO : ''
}

/**
 * Texto legado, sem valores.
 *
 * Mantido apenas para não quebrar import antigo. Código novo usa
 * `condicaoPadrao(total)`, que traz os valores de cada parcela.
 */
export const CONDICAO_PADRAO = 'Pagamento: 30% na entrega, restante em 5x sem juros no boleto.'

/**
 * O texto é o padrão da empresa?
 *
 * Serve para a tela decidir se mostra "usar padrão" e se rotula o campo como
 * padrão. Reconhece as DUAS formas:
 *   - a antiga, sem valores ("30% na entrega, restante em 5x...");
 *   - a nova, com valores ("Entrada: R$ ... 5 parcelas de R$ ...").
 *
 * Comparação sem acento, sem caixa e sem pontuação, porque o vendedor às vezes
 * digita a condição à mão em vez de aceitar o padrão.
 */
export function ehCondicaoPadrao(texto: string | null | undefined): boolean {
  if (!texto) return false
  const normal = (s: string) =>
    s
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9%]/g, '')
  const a = normal(texto)
  if (!a) return false
  const temCincoParcelas = a.includes('5parcelas') || a.includes('5x')
  const temEntrada = a.includes('entrada') || a.includes('30')
  return temCincoParcelas && temEntrada && a.includes('boleto')
}
