import pb from '@/lib/pocketbase/client'
import { filtroEmpresa } from '@/lib/filtroEmpresa'
import type { CatalogItem } from '@/types/database'

/**
 * IMAGEM DO ITEM DE CATÁLOGO — pedido do dono em 27/11/2026.
 *
 * O campo `fotos` sempre existiu na coleção (até 6 imagens, JPG/PNG/WebP,
 * 5 MB cada) e a foto já saía no orçamento. O que faltava era o formulário
 * deixar enviar e remover. Estas três funções são a ponte:
 *   - `urlDaFoto`: monta a URL pública da imagem para a miniatura;
 *   - `adicionarFotos`: envia arquivos novos, somando aos que já existem;
 *   - `removerFoto`: tira UMA imagem pelo nome do arquivo.
 *
 * Detalhe que costuma quebrar: no PocketBase, remover arquivo se faz enviando
 * o nome do arquivo com o prefixo "-" no campo. Mandar um array só com os que
 * ficam NÃO apaga os que sobraram no registro antigo — por isso o remove.
 */
export const catalogService = {
  /** URL da foto do item. `thumb` usa a miniatura do PocketBase (bem mais leve). */
  urlDaFoto(item: CatalogItem, arquivo: string): string {
    if (!item?.id || !arquivo) return ''
    const colecao = item.collectionId || pb.collection('catalog_items').collectionIdOrName
    return pb.files.getURL({ id: item.id, collectionId: colecao }, arquivo)
  },

  /**
   * Envia imagens novas PRESERVANDO as que já existem.
   *
   * TESTADO EM 27/11/2026: mandar só os arquivos novos num FormData SUBSTITUI o
   * campo inteiro — a foto antiga sumia ao adicionar a segunda. Para manter, é
   * preciso reenviar o NOME de cada arquivo que fica, junto com os novos.
   */
  async adicionarFotos(id: string, arquivos: File[]): Promise<CatalogItem> {
    if (!arquivos.length) throw new Error('Nenhum arquivo para enviar.')
    const atual = await pb.collection('catalog_items').getOne<CatalogItem>(id)

    const form = new FormData()
    ;(atual.fotos || []).forEach((nome) => form.append('fotos', nome))
    arquivos.forEach((f) => form.append('fotos', f))

    return await pb.collection('catalog_items').update<CatalogItem>(id, form)
  },

  /**
   * Remove UMA imagem do item pelo nome do arquivo.
   *
   * O prefixo "-" que a documentação sugere NÃO funcionou nesta versão do
   * PocketBase ("Failed to update record"). O que funciona, testado na API, é
   * mandar a LISTA FINAL só com os nomes que ficam: lista vazia apaga todas,
   * lista com um nome mantém aquele.
   */
  async removerFoto(id: string, arquivo: string): Promise<CatalogItem> {
    const atual = await pb.collection('catalog_items').getOne<CatalogItem>(id)
    const restantes = (atual.fotos || []).filter((f) => f !== arquivo)
    return await pb
      .collection('catalog_items')
      .update<CatalogItem>(id, { fotos: restantes } as Partial<CatalogItem>)
  },

  /**
   * CATÁLOGO É COMPARTILHADO PELAS TRÊS EMPRESAS (dono, 18/12/2026).
   *
   * PEDIDO: "faça então que os clientes, equipamentos, catálogo de preços,
   * estoque e equipe técnica seja o mesmo para as três, com filtro apenas por
   * serviço e negociações".
   *
   * O catálogo é a tabela de preços: o CP1400 custa o mesmo nos três CNPJs.
   * Filtrar por empresa abria o orçamento da GF com a lista VAZIA, e o vendedor
   * teria de recadastrar o mesmo produto três vezes — que é justamente o que
   * faz preço divergente entre filiais.
   *
   * `empresaId` continua na assinatura para não quebrar as telas que já passam
   * o parâmetro; ele é IGNORADO de propósito.
   */
  async getAll(_empresaId?: string): Promise<CatalogItem[]> {
    return await pb.collection('catalog_items').getFullList<CatalogItem>({
      sort: 'name',
    })
  },

  /** Somente itens ativos (usado em seletores de estoque e orçamento) */
  async getActive(): Promise<CatalogItem[]> {
    return await pb.collection('catalog_items').getFullList<CatalogItem>({
      filter: 'active = true',
      sort: 'name',
    })
  },

  /** Peças e produtos ativos (nunca serviços) */
  async getParts(): Promise<CatalogItem[]> {
    return await pb.collection('catalog_items').getFullList<CatalogItem>({
      filter: '(type = "part" || type = "product") && active = true',
      sort: 'name',
    })
  },
  async create(data: Partial<CatalogItem>): Promise<CatalogItem> {
    return await pb.collection('catalog_items').create<CatalogItem>(data)
  },

  async update(id: string, data: Partial<CatalogItem>): Promise<CatalogItem> {
    return await pb.collection('catalog_items').update<CatalogItem>(id, data)
  },

  async delete(id: string): Promise<boolean> {
    return await pb.collection('catalog_items').delete(id)
  },

  /** Desativa/reativa um item sem apagar o histórico */
  async setActive(id: string, active: boolean): Promise<CatalogItem> {
    return await pb
      .collection('catalog_items')
      .update<CatalogItem>(id, { active } as Partial<CatalogItem>)
  },

  /**
   * Verifica se o item está em uso antes de excluir.
   * Retorna a quantidade de vínculos em estoque e em relatórios de serviço.
   * A exclusão em cascata do PocketBase apagaria o estoque e corromperia os
   * relatórios históricos (items_used é JSON), por isso bloqueamos.
   */
  async getUsage(id: string): Promise<{ stock: number; reports: number; total: number }> {
    const [stockRes, reportRes] = await Promise.all([
      pb.collection('stock_items').getList(1, 1, {
        filter: `catalog_item_id = "${id}"`,
        fields: 'id',
      }),
      pb.collection('service_reports').getList(1, 1, {
        filter: `items_used ~ "${id}" || equipment_sections ~ "${id}"`,
        fields: 'id',
      }),
    ])
    const stock = stockRes.totalItems || 0
    const reports = reportRes.totalItems || 0
    return { stock, reports, total: stock + reports }
  },
}
