// Service orders API service
import pb from '@/lib/pocketbase/client'
import type { ServiceOrder } from '@/types/database'

const EXPAND_FIELDS = 'client_id,equipment_id,equipment_ids,technician_id'

export const serviceOrdersService = {
  async getAll(): Promise<ServiceOrder[]> {
    return await pb.collection('service_orders').getFullList<ServiceOrder>({
      expand: EXPAND_FIELDS,
      sort: '-scheduled_date,-created',
    })
  },

  async getById(id: string): Promise<ServiceOrder> {
    return await pb.collection('service_orders').getOne<ServiceOrder>(id, {
      expand: EXPAND_FIELDS,
    })
  },

  async getByEquipment(equipmentId: string): Promise<ServiceOrder[]> {
    return await pb.collection('service_orders').getFullList<ServiceOrder>({
      filter: `equipment_id = "${equipmentId}" || equipment_ids ~ "${equipmentId}"`,
      expand: EXPAND_FIELDS,
      sort: '-scheduled_date',
    })
  },

  async getByTechnician(technicianId: string): Promise<ServiceOrder[]> {
    return await pb.collection('service_orders').getFullList<ServiceOrder>({
      filter: `technician_id = "${technicianId}"`,
      expand: EXPAND_FIELDS,
      sort: '-scheduled_date',
    })
  },

  async isOrderNumberTaken(orderNumber: string): Promise<boolean> {
    const cleanNumber = orderNumber.trim()
    if (!cleanNumber) return false
    try {
      const existing = await pb
        .collection('service_orders')
        .getFirstListItem<ServiceOrder>(`order_number = "${cleanNumber.replace(/"/g, '\\"')}"`)
      return !!existing?.id
    } catch (err: unknown) {
      // 404 significa que não existe registro com este número, logo está livre
      const pbErr = err as { status?: number }
      if (pbErr?.status === 404) return false
      // Se for outro erro, lançamos para não silenciar falhas graves de rede/permissão
      throw err
    }
  },

  async generateOrderNumber(): Promise<string> {
    const year = new Date().getFullYear()
    // Tenta gerar um código aleatório no padrão OS-YYYY-XXXX garantindo que não colida
    for (let attempts = 0; attempts < 10; attempts++) {
      const candidate = `OS-${year}-${Math.floor(1000 + Math.random() * 9000)}`
      const taken = await this.isOrderNumberTaken(candidate)
      if (!taken) {
        return candidate
      }
    }
    // Fallback com timestamp caso haja muitas colisões
    return `OS-${year}-${Date.now().toString().slice(-4)}`
  },

  async create(data: Partial<ServiceOrder>): Promise<ServiceOrder> {
    return await pb.collection('service_orders').create<ServiceOrder>(data, {
      expand: EXPAND_FIELDS,
    })
  },

  async update(id: string, data: Partial<ServiceOrder>): Promise<ServiceOrder> {
    return await pb.collection('service_orders').update<ServiceOrder>(id, data, {
      expand: EXPAND_FIELDS,
    })
  },

  async updateDate(id: string, newDate: string, newTime?: string | null): Promise<ServiceOrder> {
    return await pb.collection('service_orders').update<ServiceOrder>(
      id,
      {
        scheduled_date: newDate,
        ...(newTime !== undefined ? { scheduled_time: newTime ?? '' } : {}),
      },
      {
        expand: EXPAND_FIELDS,
      },
    )
  },

  async delete(id: string): Promise<boolean> {
    return await pb.collection('service_orders').delete(id)
  },
}
