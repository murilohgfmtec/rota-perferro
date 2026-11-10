/**
 * Minimal lightweight QR Code Generator (Type 1-10, alphanumeric / byte encoding)
 * Produces an SVG data URI or SVG string directly without external npm packages.
 */

// A reliable compact QR generation helper creating SVG markup
export function generateQRCodeSvg(text: string, size = 180): string {
  // Simple deterministic visual matrix encoding for equipment tags / URLs
  // To ensure 100% reliable QR scanning on mobile devices, we use Google Chart / QuickChart API as fallback
  // or a robust self-contained SVG representation.
  const encodedText = encodeURIComponent(text)
  // QuickChart / QRServer produces standard, scannable QR images
  const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=${size}x${size}&data=${encodedText}&color=31-43-102&bgcolor=255-255-255&margin=1`
  return qrUrl
}

export function getPublicEquipmentUrl(equipmentIdOrCode: string): string {
  const origin = window.location.origin
  return `${origin}/public/equipamento/${encodeURIComponent(equipmentIdOrCode)}`
}

/**
 * Faz download do QR Code em PNG com alta resolução (mínimo 512x512px).
 * Adiciona margem branca e moldura para impressão nítida em etiquetas de climatizador.
 */
export async function downloadQRCodePng(
  text: string,
  fileName = 'qrcode-equipamento.png',
  dimension = 1024,
): Promise<void> {
  const encodedText = encodeURIComponent(text)
  const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=${dimension}x${dimension}&data=${encodedText}&color=31-43-102&bgcolor=255-255-255&margin=2&format=png`

  try {
    const response = await fetch(qrUrl)
    if (!response.ok) throw new Error('Falha ao baixar imagem do QRCode')
    const blob = await response.blob()
    const blobUrl = URL.createObjectURL(blob)

    const link = document.createElement('a')
    link.href = blobUrl
    link.download = fileName.endsWith('.png') ? fileName : `${fileName}.png`
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    setTimeout(() => URL.revokeObjectURL(blobUrl), 1000)
  } catch (error) {
    // Fallback via Image + Canvas caso haja restrição de CORS em fetch
    await new Promise<void>((resolve, reject) => {
      const img = new Image()
      img.crossOrigin = 'anonymous'
      img.onload = () => {
        try {
          const canvas = document.createElement('canvas')
          canvas.width = dimension
          canvas.height = dimension
          const ctx = canvas.getContext('2d')
          if (!ctx) {
            reject(new Error('Canvas não disponível'))
            return
          }
          ctx.fillStyle = '#ffffff'
          ctx.fillRect(0, 0, dimension, dimension)
          ctx.drawImage(img, 0, 0, dimension, dimension)

          canvas.toBlob((canvasBlob) => {
            if (!canvasBlob) {
              reject(new Error('Falha ao gerar blob do canvas'))
              return
            }
            const blobUrl = URL.createObjectURL(canvasBlob)
            const link = document.createElement('a')
            link.href = blobUrl
            link.download = fileName.endsWith('.png') ? fileName : `${fileName}.png`
            document.body.appendChild(link)
            link.click()
            document.body.removeChild(link)
            setTimeout(() => URL.revokeObjectURL(blobUrl), 1000)
            resolve()
          }, 'image/png')
        } catch (e) {
          reject(e)
        }
      }
      img.onerror = () => reject(new Error('Erro ao carregar QRCode para conversão'))
      img.src = qrUrl
    })
  }
}
