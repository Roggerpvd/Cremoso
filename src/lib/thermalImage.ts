/** Convierte una imagen de public/ en comandos ESC/POS (mapa de bits GS v 0), centrada y con el ancho pedido en mm. */
const DOTS_PER_MM = 8 // impresoras térmicas de 203 dpi
const BAND_H = 24     // se envía por franjas para no saturar el búfer de impresoras Bluetooth

const cache = new Map<string, Uint8Array>()

export const cachedRaster = (src: string) => cache.get(src)

export async function loadRaster(src: string, widthMm: number): Promise<Uint8Array> {
  const hit = cache.get(src)
  if (hit) return hit
  const img = new Image()
  img.src = src
  await img.decode()
  const width = Math.round((widthMm * DOTS_PER_MM) / 8) * 8
  const height = Math.max(1, Math.round((img.naturalHeight * width) / img.naturalWidth))
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('El navegador no permite procesar la imagen')
  ctx.fillStyle = '#fff' // la transparencia se imprime como papel, no como negro
  ctx.fillRect(0, 0, width, height)
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(img, 0, 0, width, height)
  const px = ctx.getImageData(0, 0, width, height).data

  const bytesPerRow = width / 8
  const out: number[] = [0x1b, 0x61, 0x01] // ESC a 1: centrar
  for (let top = 0; top < height; top += BAND_H) {
    const rows = Math.min(BAND_H, height - top)
    out.push(0x1d, 0x76, 0x30, 0x00, bytesPerRow & 0xff, bytesPerRow >> 8, rows, 0x00)
    for (let y = top; y < top + rows; y += 1) {
      for (let x = 0; x < width; x += 8) {
        let byte = 0
        for (let bit = 0; bit < 8; bit += 1) {
          const i = (y * width + x + bit) * 4
          const luma = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]
          if (luma < 160) byte |= 0x80 >> bit
        }
        out.push(byte)
      }
    }
  }
  out.push(0x1b, 0x4a, 0x10, 0x1b, 0x61, 0x00) // separación de 2 mm y alineación izquierda
  const raster = new Uint8Array(out)
  cache.set(src, raster)
  return raster
}
