import { empresaAtivaIdSincrono } from '@/lib/empresaAtiva'

/**
 * FILTRO POR EMPRESA ATIVA — um lugar só (dono, 18/12/2026).
 *
 * PEDIDO: "ao selecionar a empresa (perferro, gf matri ou gf filiarl) todo o
 * rota muda, mostrando apenas as OS, OP, negociações e vendas daquela empresa
 * sem mostrar das outras." Depois: "Sim aplique o filtro em todas as telas".
 *
 * ---------------------------------------------------------------------------
 * POR QUE UM HELPER, E NÃO A CLÁUSULA ESCRITA EM CADA SERVIÇO
 *
 * São oito serviços (OS, clientes, equipamentos, catálogo, estoque, negociação,
 * orçamento, conserto). Escrever a mesma linha em oito arquivos garante que um
 * deles fique de fora — e o que ficar mostra dado da empresa errada, que é
 * exatamente o que o dono não quer. Aqui a regra tem um dono.
 *
 * A EMPRESA VEM DE `localStorage`, e não de um parâmetro: os serviços não são
 * componentes React e não enxergam o contexto. É o mesmo caminho que a gravação
 * automática já usa (`empresaAtivaIdSincrono` no `client.ts`), então leitura e
 * escrita concordam sobre qual é a empresa ativa.
 * ---------------------------------------------------------------------------
 */

/** Nome do campo em cada coleção. Todas usam `empresa_id`. */
const CAMPO = 'empresa_id'

/**
 * Devolve o filtro pronto, ou string vazia quando não há empresa conhecida.
 *
 * VAZIO = SEM FILTRO, de propósito: se o `localStorage` estiver limpo (primeiro
 * acesso, modo privado, navegador novo), filtrar por nada devolveria lista
 * vazia e o sistema pareceria quebrado. Sem empresa ativa, mostra tudo — e a
 * pessoa resolve escolhendo.
 */
export function filtroEmpresa(empresaId?: string): string {
  const id = empresaId !== undefined ? empresaId : empresaAtivaIdSincrono()
  if (!id) return ''
  return `${CAMPO} = "${id}"`
}

/**
 * Junta a condição da empresa com a condição própria da consulta.
 *
 * O `&&` combinado é o que mantém as regras que já existiam (técnico vê só as
 * dele, vendedor vê as dele): o recorte de empresa SOMA, nunca substitui.
 */
export function comEmpresa(extra?: string, empresaId?: string): string {
  const emp = filtroEmpresa(empresaId)
  if (!emp) return extra || ''
  if (!extra) return emp
  return `(${emp}) && (${extra})`
}

/**
 * Filtra uma lista JÁ BAIXADA.
 *
 * Serve para rotas de hook (`/consertos/lista`, `/producao/ops`,
 * `/crm/negociacoes`) que devolvem o resultado pronto e não aceitam filtro por
 * parâmetro. Aqui o recorte é da tela, e eu declaro isso no serviço: quem
 * precisa da garantia no servidor é a regra da coleção, não esta função.
 *
 * Registro SEM empresa não entra — foi por isso que os órfãos foram
 * classificados antes de ligar qualquer filtro.
 */
export function filtrarPorEmpresa<T extends { empresa_id?: string }>(
  itens: T[],
  empresaId?: string,
): T[] {
  const id = empresaId !== undefined ? empresaId : empresaAtivaIdSincrono()
  if (!id) return itens
  return itens.filter((i) => i.empresa_id === id)
}
