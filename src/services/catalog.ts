import pb from '@/lib/pocketbase/client'
import type { CatalogItem } from '@/types/database'

export const catalogService = {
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
