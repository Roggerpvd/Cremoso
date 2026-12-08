/** Convierte una imagen de public/ en comandos ESC/POS (mapa de bits GS v 0).
 *  El bitmap ocupa todo el ancho imprimible y el logo se dibuja centrado dentro de él.
 *  Así no dependemos de que el firmware centre correctamente los gráficos raster.
 */
const DOTS_PER_MM = 8 // impresoras térmicas de 203 dpi
const PRINTABLE_WIDTH_DOTS = 576 // 72 mm a 203 dpi en rollo de 80 mm
const BAND_H = 24 // se envía por franjas para no saturar el búfer de impresoras Bluetooth
const BLACK_BELOW = 160 // luminosidad (0-255) por debajo de la cual el punto se imprime negro

const cache = new Map<string, Uint8Array>()
const pending = new Map<string, Promise<Uint8Array>>()

export const cachedRaster = (src: string) => cache.get(src)

/** Carga la imagen con onload/onerror (funciona igual en todas las versiones de Safari). Si la ruta no existe, el hosting
 *  devuelve la página de inicio (HTML): el navegador no la reconoce como imagen y esto rechaza con un mensaje claro. */
function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => (img.naturalWidth > 0 && img.naturalHeight > 0 ? resolve(img) : reject(new Error(`La imagen ${src} está vacía`)))
    img.onerror = () => reject(new Error(`No se pudo leer la imagen ${src} (¿existe en public/images/brand/?)`))
    img.src = src
  })
}

const whiteCanvas = (w: number, h: number) => {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('El navegador no permite procesar la imagen')
  ctx.fillStyle = '#fff' // la transparencia se imprime como papel, no como negro
  ctx.fillRect(0, 0, w, h)
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  return { canvas, ctx }
}

/** Reduce a la mitad por pasos hasta acercarse al tamaño final: una sola reducción grande (976 px → 112 px) deja bordes
 *  dentados en Safari, y a 203 dpi cada punto cuenta. */
function scaleDown(img: HTMLImageElement, w: number, h: number): HTMLCanvasElement {
  let src: CanvasImageSource = img
  let sw = img.naturalWidth
  let sh = img.naturalHeight
  while (sw / 2 >= w && sh / 2 >= h) {
    const step = whiteCanvas(Math.ceil(sw / 2), Math.ceil(sh / 2))
    step.ctx.drawImage(src, 0, 0, step.canvas.width, step.canvas.height)
    src = step.canvas
    sw = step.canvas.width
    sh = step.canvas.height
  }
  const out = whiteCanvas(w, h)
  out.ctx.drawImage(src, 0, 0, w, h)
  return out.canvas
}

async function build(src: string, widthMm: number): Promise<Uint8Array> {
  const img = await loadImage(src)

  // El lienzo tiene el ancho imprimible completo. El logo ocupa el ancho configurado
  // y se coloca matemáticamente en el centro, independientemente de ESC a del firmware.
  const logoWidth = Math.min(PRINTABLE_WIDTH_DOTS, Math.max(8, Math.round((widthMm * DOTS_PER_MM) / 8) * 8))
  const height = Math.max(1, Math.round((img.naturalHeight * logoWidth) / img.naturalWidth))
  const logo = scaleDown(img, logoWidth, height)
  const { canvas, ctx } = whiteCanvas(PRINTABLE_WIDTH_DOTS, height)
  ctx.drawImage(logo, Math.round((PRINTABLE_WIDTH_DOTS - logoWidth) / 2), 0)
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
          if (luma < BLACK_BELOW) byte |= 0x80 >> bit
        }
        out.push(byte)
      }
    }
  }
  out.push(0x1b, 0x4a, 0x10, 0x1b, 0x61, 0x01) // separación y vuelve a centrar el siguiente contenido
  return new Uint8Array(out)
}

/** Devuelve el logo ya convertido. Varias llamadas a la vez comparten el mismo trabajo (la pantalla de Cobradas tiene
 *  un botón por cuenta y todos piden los mismos logos). Si falla, la próxima llamada vuelve a intentarlo. */
export function loadRaster(src: string, widthMm: number): Promise<Uint8Array> {
  const hit = cache.get(src)
  if (hit) return Promise.resolve(hit)
  let job = pending.get(src)
  if (!job) {
    job = build(src, widthMm)
      .then((raster) => { cache.set(src, raster); return raster })
      .finally(() => { pending.delete(src) })
    pending.set(src, job)
  }
  return job
}
