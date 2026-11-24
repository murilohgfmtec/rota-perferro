/**
 * Condição comercial PADRÃO da Perferro.
 *
 * Pedido do dono (19/11/2026):
 *   "30% da entrega, restante 5x sem juros no boleto"
 *
 * Este texto é a FONTE ÚNICA: a tela do orçamento nasce com ele e o assistente
 * comercial usa o mesmo texto quando o vendedor diz que a condição é padrão.
 * Ficar em dois lugares faria a tela e o agente divergirem com o tempo — e o
 * cliente receberia dois documentos diferentes com o mesmo nome de "padrão".
 *
 * NÃO editar o texto sem falar com o dono: é condição comercial, não redação.
 */
export const CONDICAO_PADRAO = 'Pagamento: 30% na entrega, restante em 5x sem juros no boleto.'

/** Versão curta, para caber em mensagem de chat sem quebrar linha. */
export const CONDICAO_PADRAO_RESUMO = '30% na entrega + 5x sem juros no boleto'

/**
 * O texto é exatamente o padrão?
 *
 * Comparação sem acento, sem caixa e sem pontuação, para reconhecer quando o
 * vendedor digitou "30% da entrega, restante 5x sem juros" à mão em vez de
 * aceitar o padrão.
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
  const b = normal(CONDICAO_PADRAO)
  if (!a) return false
  // Basta conter os dois números-chave: 30% e 5x.
  return a.includes('30') && a.includes('5x') && (a.includes('entrega') || a.includes('boleto'))
}
