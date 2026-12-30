import pb from '@/lib/pocketbase/client'
import type { ServiceReport } from '@/types/database'

export interface SaveReportOptions {
  signal?: AbortSignal
  movimentarEstoque?: boolean
  /** Novos arquivos para adicionar ao campo 'photos' (multi-file) */
  newPhotos?: File[]
  /** Nomes de arquivos existentes no PocketBase que o usuário deseja remover ('photos-') */
  deletedPhotos?: string[]
  /** Novos arquivos para fotos de preparação */
  newPreparationPhotos?: File[]
  /** Fotos de preparação a remover */
  deletedPreparationPhotos?: string[]
}

/**
 * Indica se o payload carrega arquivos (fotos de execução e/ou fotos de preparação).
 * IMPORTANTE: quando houver QUALQUER arquivo, o create/update precisa ir via
 * FormData — JSON puro descarta arquivos silenciosamente no PocketBase.
 */
function hasAnyFiles(options?: SaveReportOptions): boolean {
  return (
    (!!options?.newPhotos && options.newPhotos.length > 0) ||
    (!!options?.newPreparationPhotos && options.newPreparationPhotos.length > 0) ||
    (!!options?.deletedPhotos && options.deletedPhotos.length > 0) ||
    (!!options?.deletedPreparationPhotos && options.deletedPreparationPhotos.length > 0)
  )
}

export const serviceReportsService = {
  async getAll(): Promise<ServiceReport[]> {
    return await pb.collection('service_reports').getFullList<ServiceReport>({
      expand: 'service_order_id,technician_id',
      sort: '-created',
    })
  },

  async getByServiceOrder(serviceOrderId: string, signal?: AbortSignal): Promise<ServiceReport | null> {
    try {
      return await pb
        .collection('service_reports')
        .getFirstListItem<ServiceReport>(`service_order_id = "${serviceOrderId}"`, {
          expand: 'service_order_id,technician_id',
          signal,
        })
    } catch (erro) {
      if (signal && (erro as { status?: number })?.status !== 404) throw erro
      return null
    }
  },

  async delete(id: string): Promise<boolean> {
    return await pb.collection('service_reports').delete(id, {
      query: { movimentar_estoque: '1' },
    })
  },

  async create(data: Partial<ServiceReport>, options?: SaveReportOptions): Promise<ServiceReport> {
    const request = {
      signal: options?.signal,
      ...(options?.movimentarEstoque ? { query: { movimentar_estoque: '1' } } : {}),
    }
    if (!hasAnyFiles(options)) {
      return await pb.collection('service_reports').create<ServiceReport>(data, request)
    }

    const formData = new FormData()

    // Campos simples e JSON
    Object.entries(data).forEach(([key, val]) => {
      if (val === undefined || val === null || key === 'photos' || key === 'preparation_photos')
        return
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
    options?.newPreparationPhotos?.forEach((file) => {
      formData.append('preparation_photos', file)
    })

    return await pb.collection('service_reports').create<ServiceReport>(formData, request)
  },

  async update(
    id: string,
    data: Partial<ServiceReport>,
    options?: SaveReportOptions,
  ): Promise<ServiceReport> {
    const request = {
      signal: options?.signal,
      ...(options?.movimentarEstoque ? { query: { movimentar_estoque: '1' } } : {}),
    }
    if (!hasAnyFiles(options)) {
      return await pb.collection('service_reports').update<ServiceReport>(id, data, request)
    }

    const formData = new FormData()

    Object.entries(data).forEach(([key, val]) => {
      if (val === undefined || val === null || key === 'photos' || key === 'preparation_photos')
        return
      if (typeof val === 'object') {
        formData.append(key, JSON.stringify(val))
      } else {
        formData.append(key, String(val))
      }
    })

    // PocketBase convention: em um UPDATE, enviar arquivos pela chave simples
    // ('photos') SUBSTITUI toda a lista — apagando as fotos já salvas dos
    // demais equipamentos. A chave 'photos+' ANEXA preservando as existentes.
    options?.newPhotos?.forEach((file) => {
      formData.append('photos+', file)
    })

    // 'photos-' remove apenas os arquivos existentes nomeados
    options?.deletedPhotos?.forEach((filename) => {
      formData.append('photos-', filename)
    })

    // Fotos de preparação: mesmo tratamento (anexar com '+' para preservar)
    options?.newPreparationPhotos?.forEach((file) => {
      formData.append('preparation_photos+', file)
    })
    options?.deletedPreparationPhotos?.forEach((filename) => {
      formData.append('preparation_photos-', filename)
    })

    return await pb.collection('service_reports').update<ServiceReport>(id, formData, request)
  },

  getFileUrl(
    report: ServiceReport | { id: string; collectionId?: string; collectionName?: string },
    filename: string,
  ): string {
    if (!report || !filename) return ''
    return pb.files.getURL(report, filename)
  },
}
