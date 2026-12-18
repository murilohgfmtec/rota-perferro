import pb from '@/lib/pocketbase/client'
import { filtroEmpresa } from '@/lib/filtroEmpresa'
import type { StockItem } from '@/types/database'

/**
 * ESTOQUE POR EMPRESA (dono, 18/12/2026): "aplique o filtro em todas as telas".
 *
 * Estoque é o mais sensível dos filtros: peça contada na Perferro não existe na
 * GF. Mostrar as duas juntas faria a pessoa achar que tem peça que não tem.
 */
export const stockService = {
  async getAll(empresaId?: string): Promise<StockItem[]> {
    const filtro = filtroEmpresa(empresaId)
    return await pb.collection('stock_items').getFullList<StockItem>({
      ...(filtro ? { filter: filtro } : {}),
      expand: 'catalog_item_id,technician_id',
      sort: 'stock_type',
    })
  },

  /**
   * Estoque de um técnico — dentro da empresa ativa.
   *
   * O técnico pode ter peça nas duas empresas; sem o recorte, o saldo dele
   * apareceria somado e o desconto na OS sairia do lugar errado.
   */
  async getByTechnician(technicianId: string, empresaId?: string): Promise<StockItem[]> {
    const base = `technician_id = "${technicianId}"`
    const emp = filtroEmpresa(empresaId)
    return await pb.collection('stock_items').getFullList<StockItem>({
      filter: emp ? `(${emp}) && (${base})` : base,
      expand: 'catalog_item_id',
    })
  },

  async getById(id: string): Promise<StockItem> {
    return await pb.collection('stock_items').getOne<StockItem>(id, {
      expand: 'catalog_item_id,technician_id',
    })
  },

  async create(data: Partial<StockItem>): Promise<StockItem> {
    return await pb.collection('stock_items').create<StockItem>(data)
  },

  async update(id: string, data: Partial<StockItem>): Promise<StockItem> {
    return await pb.collection('stock_items').update<StockItem>(id, data)
  },

  async delete(id: string): Promise<boolean> {
    return await pb.collection('stock_items').delete(id)
  },
}
