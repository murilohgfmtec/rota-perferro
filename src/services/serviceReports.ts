import pb from '@/lib/pocketbase/client'
import type { ServiceReport } from '@/types/database'

export const serviceReportsService = {
  async getAll(): Promise<ServiceReport[]> {
    return await pb.collection('service_reports').getFullList<ServiceReport>({
      expand: 'service_order_id,technician_id',
      sort: '-created',
    })
  },

  async getByServiceOrder(serviceOrderId: string): Promise<ServiceReport | null> {
    try {
      return await pb
        .collection('service_reports')
        .getFirstListItem<ServiceReport>(`service_order_id = "${serviceOrderId}"`, {
          expand: 'service_order_id,technician_id',
        })
    } catch (_) {
      return null
    }
  },

  async create(data: Partial<ServiceReport>): Promise<ServiceReport> {
    return await pb.collection('service_reports').create<ServiceReport>(data)
  },

  async update(id: string, data: Partial<ServiceReport>): Promise<ServiceReport> {
    return await pb.collection('service_reports').update<ServiceReport>(id, data)
  },

  getFileUrl(report: ServiceReport, filename: string): string {
    return pb.files.getURL(report, filename)
  },
}
