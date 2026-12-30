import pb from '@/lib/pocketbase/client'
import { empresaAtivaId } from '@/lib/empresaAtiva'
import type { StockItem, StockType } from '@/types/database'

/**
 * ESTOQUE COMPARTILHADO PELAS TRÊS EMPRESAS (dono, 18/12/2026).
 *
 * PEDIDO: "faça então que os clientes, equipamentos, catálogo de preços,
 * estoque e equipe técnica seja o mesmo para as três, com filtro apenas por
 * serviço e negociações".
 *
 * ANTES: a lista de estoque filtrava por empresa. O efeito era o oposto do que
 * o dono queria — a GF Matriz abria a tela de estoque VAZIA, e o técnico que
 * atende nas três via a peça desaparecer ao trocar de CNPJ, mesmo com a peça
 * no carro dele.
 *
 * AGORA: o estoque é um só. O que separa um item do outro não é o CNPJ da
 * empresa, é o DONO do estoque (`stock_type`: almoxarifado x veículo) e o
 * técnico. Uma peça no carro do Adriano é a mesma peça, atenda ele pela
 * Perferro ou pela GF.
 *
 * `empresaId` continua nas assinaturas para não quebrar as telas que já passam
 * o parâmetro; ele é IGNORADO de propósito.
 */
export const stockService = {
  async getAll(_empresaId?: string): Promise<StockItem[]> {
    return await pb.collection('stock_items').getFullList<StockItem>({
      expand: 'catalog_item_id,technician_id',
      sort: 'stock_type',
    })
  },

  /**
   * Estoque de um técnico — o saldo dele, inteiro.
   *
   * O técnico atende as três empresas com o mesmo carro; separar o saldo por
   * CNPJ fazia o desconto da peça sair de um estoque que não é o que ele tem na
   * mão.
   */
  async getByTechnician(
    technicianId: string,
    _empresaId?: string,
    signal?: AbortSignal,
  ): Promise<StockItem[]> {
    return await pb.collection('stock_items').getFullList<StockItem>({
      filter: `technician_id = "${technicianId}"`,
      expand: 'catalog_item_id',
      signal,
    })
  },

  async getById(id: string): Promise<StockItem> {
    return await pb.collection('stock_items').getOne<StockItem>(id, {
      expand: 'catalog_item_id,technician_id',
    })
  },

  /** O saldo é único por peça e destino, compartilhado entre empresas. */
  async findEntry(
    catalogItemId: string,
    stockType: StockType,
    technicianId?: string,
  ): Promise<StockItem | null> {
    if (stockType === 'technician' && !technicianId) return null

    const filter =
      stockType === 'technician'
        ? pb.filter(
            'catalog_item_id = {:item} && stock_type = {:type} && technician_id = {:tech}',
            {
              item: catalogItemId,
              type: stockType,
              tech: technicianId,
            },
          )
        : pb.filter('catalog_item_id = {:item} && stock_type = {:type}', {
            item: catalogItemId,
            type: stockType,
          })
    const { items } = await pb.collection('stock_items').getList<StockItem>(1, 1, {
      filter,
      skipTotal: true,
      requestKey: null,
    })
    return items[0] ?? null
  },

  /**
   * Cria já com a empresa ativa.
   *
   * A empresa continua gravada no item como ORIGEM (de onde a peça foi
   * comprada), mas ela não esconde mais o item de ninguém. Gravar a origem
   * ajuda na conferência e custa nada.
   */
  async create(data: Partial<StockItem>): Promise<StockItem> {
    let empresaId = data.empresa_id || ''
    if (!empresaId) {
      empresaId = await empresaAtivaId()
    }
    const payload = empresaId ? { ...data, empresa_id: empresaId } : data
    return await pb.collection('stock_items').create<StockItem>(payload)
  },

  async update(id: string, data: Partial<StockItem>): Promise<StockItem> {
    return await pb.collection('stock_items').update<StockItem>(id, data)
  },

  async delete(id: string): Promise<boolean> {
    return await pb.collection('stock_items').delete(id)
  },
}
