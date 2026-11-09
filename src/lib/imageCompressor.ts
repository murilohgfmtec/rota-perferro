/**
 * Utilitário de validação, conversão e compressão de imagens no cliente
 * Garante que fotos tiradas do celular (JPG/PNG/WEBP/HEIC) sejam otimizadas antes do envio
 * para o PocketBase, reduzindo o payload e evitando erros de timeout e limites de requisição.
 */

export interface ProcessedImage {
  file: File
  previewUrl: string
  originalName: string
  sizeBytes: number
  equipmentId?: string
}

export interface ImageValidationResult {
  valid: boolean
  error?: string
}

const ACCEPTED_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp', '.heic', '.heif']
const ACCEPTED_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif']

// Limite máximo para o arquivo de entrada: 25MB (para fotos de câmeras de alta resolução)
export const MAX_RAW_FILE_SIZE = 25 * 1024 * 1024

// Resolução máxima das fotos do relatório: 1920px na maior dimensão (qualidade ótima para PDF e inspeção)
export const MAX_IMAGE_DIMENSION = 1920
// Qualidade de compressão JPEG: 82% (excelente fidelidade e peso ~200-400KB)
export const COMPRESSION_QUALITY = 0.82

export function validateImageFile(file: File): ImageValidationResult {
  if (!file) {
    return { valid: false, error: 'Nenhum arquivo fornecido.' }
  }

  const name = file.name.toLowerCase()
  const hasValidExt = ACCEPTED_EXTENSIONS.some((ext) => name.endsWith(ext))
  const hasValidMime = file.type === '' || ACCEPTED_MIME_TYPES.includes(file.type.toLowerCase())

  if (!hasValidExt && !hasValidMime) {
    return {
      valid: false,
      error: `Formato de arquivo "${file.name}" não suportado. Use imagens JPG, JPEG, PNG ou WEBP.`,
    }
  }

  if (file.size > MAX_RAW_FILE_SIZE) {
    const sizeMb = (file.size / (1024 * 1024)).toFixed(1)
    return {
      valid: false,
      error: `A imagem "${file.name}" tem ${sizeMb}MB, excedendo o limite de 25MB. Escolha uma foto menor.`,
    }
  }

  return { valid: true }
}

/**
 * Redimensiona e comprime uma imagem em um canvas no cliente.
 * Retorna um File JPEG comprimido pronto para upload via FormData.
 */
export async function compressImage(file: File): Promise<ProcessedImage> {
  const isHeic =
    file.name.toLowerCase().endsWith('.heic') ||
    file.name.toLowerCase().endsWith('.heif') ||
    file.type === 'image/heic' ||
    file.type === 'image/heif'

  return new Promise((resolve, reject) => {
    const reader = new FileReader()

    reader.onerror = () => {
      reject(new Error(`Falha ao ler o arquivo "${file.name}".`))
    }

    reader.onload = (event) => {
      const dataUrl = event.target?.result as string
      if (!dataUrl) {
        reject(new Error(`Não foi possível carregar a imagem "${file.name}".`))
        return
      }

      const img = new Image()
      img.onerror = () => {
        if (isHeic) {
          reject(
            new Error(
              `O formato HEIC do seu aparelho não pôde ser convertido diretamente pelo navegador. Por favor, selecione a foto em formato JPG ou PNG nas configurações da câmera.`,
            ),
          )
        } else {
          reject(new Error(`O arquivo "${file.name}" não é uma imagem válida ou está corrompido.`))
        }
      }

      img.onload = () => {
        try {
          let { width, height } = img

          // Redimensiona mantendo proporção se exceder a dimensão máxima
          if (width > MAX_IMAGE_DIMENSION || height > MAX_IMAGE_DIMENSION) {
            if (width > height) {
              height = Math.round((height * MAX_IMAGE_DIMENSION) / width)
              width = MAX_IMAGE_DIMENSION
            } else {
              width = Math.round((width * MAX_IMAGE_DIMENSION) / height)
              height = MAX_IMAGE_DIMENSION
            }
          }

          const canvas = document.createElement('canvas')
          canvas.width = width
          canvas.height = height

          const ctx = canvas.getContext('2d')
          if (!ctx) {
            reject(new Error('Falha ao inicializar o processador de imagem.'))
            return
          }

          // Fundo branco caso haja transparência (PNG) convertida para JPEG
          ctx.fillStyle = '#FFFFFF'
          ctx.fillRect(0, 0, width, height)
          ctx.drawImage(img, 0, 0, width, height)

          canvas.toBlob(
            (blob) => {
              if (!blob) {
                reject(new Error('Erro ao gerar imagem comprimida.'))
                return
              }

              // Normaliza a extensão para .jpg
              const baseName = file.name.replace(/\.[^/.]+$/, '')
              const finalName = `${baseName}.jpg`
              const compressedFile = new File([blob], finalName, {
                type: 'image/jpeg',
                lastModified: Date.now(),
              })

              const previewUrl = URL.createObjectURL(blob)

              resolve({
                file: compressedFile,
                previewUrl,
                originalName: file.name,
                sizeBytes: blob.size,
              })
            },
            'image/jpeg',
            COMPRESSION_QUALITY,
          )
        } catch (err) {
          reject(err)
        }
      }

      img.src = dataUrl
    }

    reader.readAsDataURL(file)
  })
}
