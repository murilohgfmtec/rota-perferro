import pb from '@/lib/pocketbase/client'
import type { ServiceReport } from '@/types/database'

export interface SaveReportOptions {
  /** Novos arquivos para adicionar ao campo 'photos' (multi-file) */
  newPhotos?: File[]
  /** Nomes de arquivos existentes no PocketBase que o usuário deseja remover ('photos-') */
  deletedPhotos?: string[]
}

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

  async create(data: Partial<ServiceReport>, options?: SaveReportOptions): Promise<ServiceReport> {
    const hasFiles = options?.newPhotos && options.newPhotos.length > 0

    if (!hasFiles) {
      return await pb.collection('service_reports').create<ServiceReport>(data)
    }

    const formData = new FormData()

    // Campos simples e JSON
    Object.entries(data).forEach(([key, val]) => {
      if (val === undefined || val === null || key === 'photos') return
      if (typeof val === 'object') {
        formData.append(key, JSON.stringify(val))
      } else {
        formData.append(key, String(val))
      }
    })

    // Adiciona cada novo arquivo
    options?.newPhotos?.forEach((file) => {
      formData.append('photos', file)
    })

    return await pb.collection('service_reports').create<ServiceReport>(formData)
  },

  async update(
    id: string,
    data: Partial<ServiceReport>,
    options?: SaveReportOptions,
  ): Promise<ServiceReport> {
    const hasNewFiles = options?.newPhotos && options.newPhotos.length > 0
    const hasDeletedFiles = options?.deletedPhotos && options.deletedPhotos.length > 0

    if (!hasNewFiles && !hasDeletedFiles) {
      return await pb.collection('service_reports').update<ServiceReport>(id, data)
    }

    const formData = new FormData()

    Object.entries(data).forEach(([key, val]) => {
      if (val === undefined || val === null || key === 'photos') return
      if (typeof val === 'object') {
        formData.append(key, JSON.stringify(val))
      } else {
        formData.append(key, String(val))
      }
    })

    // Adiciona cada novo arquivo
    options?.newPhotos?.forEach((file) => {
      formData.append('photos', file)
    })

    // PocketBase convention: 'photos-' remove arquivos existentes específicos
    options?.deletedPhotos?.forEach((filename) => {
      formData.append('photos-', filename)
    })

    return await pb.collection('service_reports').update<ServiceReport>(id, formData)
  },

  getFileUrl(
    report: ServiceReport | { id: string; collectionId?: string; collectionName?: string },
    filename: string,
  ): string {
    if (!report || !filename) return ''
    return pb.files.getURL(report, filename)
  },
}
