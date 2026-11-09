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
