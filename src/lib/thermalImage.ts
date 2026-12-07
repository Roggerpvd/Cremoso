/** Convierte una imagen de public/ en comandos ESC/POS (mapa de bits GS v 0).
 *  El bitmap ocupa todo el ancho imprimible y el logo se dibuja centrado dentro de él.
 *  Así no dependemos de que el firmware centre correctamente los gráficos raster.
 */
const DOTS_PER_MM = 8 // impresoras térmicas de 203 dpi
const PRINTABLE_WIDTH_DOTS = 576 // 72 mm a 203 dpi en rollo de 80 mm
const BAND_H = 24 // se envía por franjas para no saturar el búfer de impresoras Bluetooth

const cache = new Map<string, Uint8Array>()

export const cachedRaster = (src: string) => cache.get(src)

export async function loadRaster(src: string, widthMm: number): Promise<Uint8Array> {
  const hit = cache.get(src)
  if (hit) return hit
  const img = new Image()
  img.src = src
  await img.decode()

  // El lienzo tiene el ancho imprimible completo. El logo ocupa el ancho configurado
  // y se coloca matemáticamente en el centro, independientemente de ESC a del firmware.
  const logoWidth = Math.min(PRINTABLE_WIDTH_DOTS, Math.max(8, Math.round((widthMm * DOTS_PER_MM) / 8) * 8))
  const height = Math.max(1, Math.round((img.naturalHeight * logoWidth) / img.naturalWidth))
  const canvas = document.createElement('canvas')
  canvas.width = PRINTABLE_WIDTH_DOTS
  canvas.height = height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('El navegador no permite procesar la imagen')
  ctx.fillStyle = '#fff' // la transparencia se imprime como papel, no como negro
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(img, Math.round((PRINTABLE_WIDTH_DOTS - logoWidth) / 2), 0, logoWidth, height)
  const px = ctx.getImageData(0, 0, canvas.width, canvas.height).data

  const bytesPerRow = canvas.width / 8
  const out: number[] = [0x1b, 0x61, 0x00] // el bitmap ya lleva el centrado dentro de sus píxeles
  for (let top = 0; top < height; top += BAND_H) {
    const rows = Math.min(BAND_H, height - top)
    out.push(0x1d, 0x76, 0x30, 0x00, bytesPerRow & 0xff, bytesPerRow >> 8, rows, 0x00)
    for (let y = top; y < top + rows; y += 1) {
      for (let x = 0; x < canvas.width; x += 8) {
        let byte = 0
        for (let bit = 0; bit < 8; bit += 1) {
          const i = (y * canvas.width + x + bit) * 4
          const luma = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]
          if (luma < 160) byte |= 0x80 >> bit
        }
        out.push(byte)
      }
    }
  }
  out.push(0x1b, 0x4a, 0x10, 0x1b, 0x61, 0x01) // separación y vuelve a centrar el siguiente contenido
  const raster = new Uint8Array(out)
  cache.set(src, raster)
  return raster
}
