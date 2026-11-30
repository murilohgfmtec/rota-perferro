import pb from '@/lib/pocketbase/client'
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
   * Envia imagens novas para o item (soma às existentes).
   * Devolve o registro atualizado, com os nomes reais que o PocketBase gravou.
   */
  async adicionarFotos(id: string, arquivos: File[]): Promise<CatalogItem> {
    if (!arquivos.length) throw new Error('Nenhum arquivo para enviar.')
    const form = new FormData()
    arquivos.forEach((f) => form.append('fotos', f))
    return await pb.collection('catalog_items').update<CatalogItem>(id, form)
  },

  /** Remove UMA imagem do item pelo nome do arquivo. */
  async removerFoto(id: string, arquivo: string): Promise<CatalogItem> {
    const form = new FormData()
    // O "-" na frente é como o PocketBase entende "apague este arquivo".
    form.append('fotos', `-${arquivo}`)
    return await pb.collection('catalog_items').update<CatalogItem>(id, form)
  },

  async getAll(): Promise<CatalogItem[]> {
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
