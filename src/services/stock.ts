import pb from '@/lib/pocketbase/client'
import type { StockItem } from '@/types/database'

export const stockService = {
  async getAll(): Promise<StockItem[]> {
    return await pb.collection('stock_items').getFullList<StockItem>({
      expand: 'catalog_item_id,technician_id',
      sort: '-created',
    })
  },

  async getByTechnician(technicianId: string): Promise<StockItem[]> {
    return await pb.collection('stock_items').getFullList<StockItem>({
      filter: `technician_id = "${technicianId}"`,
      expand: 'catalog_item_id',
      sort: 'catalog_item_id.name',
    })
  },

  async getTeamStock(): Promise<StockItem[]> {
    return await pb.collection('stock_items').getFullList<StockItem>({
      filter: 'stock_type = "team"',
      expand: 'catalog_item_id',
      sort: 'catalog_item_id.name',
    })
  },

  async create(data: Partial<StockItem>): Promise<StockItem> {
    return await pb.collection('stock_items').create<StockItem>(data, {
      expand: 'catalog_item_id,technician_id',
    })
  },

  async update(id: string, data: Partial<StockItem>): Promise<StockItem> {
    return await pb.collection('stock_items').update<StockItem>(id, data, {
      expand: 'catalog_item_id,technician_id',
    })
  },

  async deductTechnicianStock(
    technicianId: string,
    catalogItemId: string,
    quantityToDeduct: number,
  ): Promise<boolean> {
    try {
      const records = await pb.collection('stock_items').getFullList<StockItem>({
        filter: `technician_id = "${technicianId}" && catalog_item_id = "${catalogItemId}"`,
      })
      if (records.length > 0) {
        const item = records[0]
        const newQty = Math.max(0, (item.quantity || 0) - quantityToDeduct)
        await pb.collection('stock_items').update(item.id, { quantity: newQty })
        return true
      }
      return false
    } catch (e) {
      console.error('Erro ao baixar estoque do técnico:', e)
      return false
    }
  },

  async delete(id: string): Promise<boolean> {
    return await pb.collection('stock_items').delete(id)
  },
}
