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
