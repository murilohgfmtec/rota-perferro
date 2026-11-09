import pb from '@/lib/pocketbase/client'
import type { CatalogItem } from '@/types/database'

export const catalogService = {
  async getAll(): Promise<CatalogItem[]> {
    return await pb.collection('catalog_items').getFullList<CatalogItem>({
      sort: 'name',
    })
  },

  async getParts(): Promise<CatalogItem[]> {
    return await pb.collection('catalog_items').getFullList<CatalogItem>({
      filter: 'type = "part" || type = "product"',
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
}
