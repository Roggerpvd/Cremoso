/**
 * Impresión térmica en iPad/iPhone con BR RawPrinter (guía «Integración con sistemas POS», v1):
 *   thermalprinter://print?v=1&job=<Base64URL del JSON { jobId, printerId, copies, format, dataBase64 }>
 * iOS solo abre otra app si el enlace se abre DENTRO del mismo toque del usuario. Por eso los logos se convierten
 * antes (preloadLogos) y todo lo demás aquí es síncrono: ver components/ThermalPrintLink.tsx.
 */
import { PHYSIX_LOGO, TICKET_LOGO } from './brand'
import { PAPER_COLS, type Line, type LogoKey } from './receiptDoc'
import { uuid } from './util'
import { cachedRaster, loadRaster } from './thermalImage'

const LOGOS = { shop: TICKET_LOGO, physix: PHYSIX_LOGO } as const

export function isIosDevice(): boolean {
  if (typeof navigator === 'undefined') return false
  const ua = navigator.userAgent || ''
  const isAppleMobile = /iPad|iPhone|iPod/.test(ua)
  const isIpadOs13Plus = navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1
  return isAppleMobile || isIpadOs13Plus
}

/** Las térmicas no interpretan UTF-8: se envía ASCII para que tildes y signos no salgan como símbolos raros. */
function toPrinterText(text: string): string {
  return text
    .replace(/[·•]/g, '-')
    .replace(/×/g, 'x')
    .replace(/[¡¿]/g, '')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/[^\x20-\x7e]/g, '?')
}

/** La impresora imprime con la tabla PC437 (así salieron los símbolos raros cuando se enviaba UTF-8).
 *  Se envían los bytes de esa tabla para que tildes, ñ, ¡ y ¿ salgan bien. Si en tu impresora salen mal, pon false: va sin tildes. */
const ACCENTS = true
const CP437: Record<string, number> = {
  á: 0xa0, é: 0x82, í: 0xa1, ó: 0xa2, ú: 0xa3, ñ: 0xa4, Ñ: 0xa5, ü: 0x81, Ü: 0x9a, É: 0x90, '¿': 0xa8, '¡': 0xad, '·': 0xfa, '•': 0xf9, '°': 0xf8, ª: 0xa6, º: 0xa7,
}
/** Un byte por carácter (misma longitud que el texto, para que la negrita parcial siga alineada). */
function cp437(text: string): Uint8Array {
  const out = new Uint8Array(text.length)
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]
    const c = text.charCodeAt(i)
    if (ACCENTS && CP437[ch] !== undefined) out[i] = CP437[ch]
    else if (c >= 0x20 && c <= 0x7e) out[i] = c
    else if (ch === '×') out[i] = 0x78
    else {
      const base = ch.normalize('NFKD').replace(/\p{M}/gu, '').replace(/[·•]/g, '-')
      const b = base.charCodeAt(0)
      out[i] = base.length === 1 && b >= 0x20 && b <= 0x7e ? b : ch === '¡' || ch === '¿' ? 0x20 : 0x3f
    }
  }
  return out
}

const LINE = 30      // 30 puntos = 3,75 mm por línea normal (letra de 24 puntos + 6 de aire)
const LINE_BIG = 58  // línea de doble alto: 48 puntos de letra + 10 de aire
const ESC = 0x1b
const GS = 0x1d
const ascii = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff)

/**
 * ESC/POS del recibo. Todo va con alineación centrada del propio printer: las líneas «a la izquierda» se rellenan
 * hasta el ancho completo del bloque (42 columnas = 63 mm), así el bloque queda centrado en el rollo de 80 mm
 * sin depender de comandos de margen (GS L / GS W) que algunas impresoras ignoran.
 */
export function buildEscPos(lines: Line[], opts: { logos?: boolean } = {}): { bytes: Uint8Array; complete: boolean } {
  const withLogos = opts.logos !== false
  let complete = true
  const parts: Uint8Array[] = [Uint8Array.of(
    ESC, 0x40,          // inicializar
    ESC, 0x4d, 0x00,    // Font A (12x24)
    GS, 0x21, 0x00,     // tamaño normal
    ESC, 0x45, 0x00,    // sin negrita
    ESC, 0x2d, 0x00,    // sin subrayado
    ESC, 0x20, 0x00,    // sin espacio extra entre letras
    0x1c, 0x2e,         // FS .: sin modo de caracteres chinos (los bytes > 127 no se agrupan de a dos)
    ESC, 0x52, 0x00,    // juego internacional: USA
    ESC, 0x74, 0x00,    // tabla de caracteres PC437
    ESC, 0x33, LINE,    // interlineado con aire entre líneas
    ESC, 0x61, 0x01,    // centrado
  )]
  const normal = Uint8Array.of(GS, 0x21, 0x00, ESC, 0x45, 0x00)
  for (const l of lines) {
    if (l.k === 'logo') {
      if (!withLogos) { complete = false; continue }
      const raster = cachedRaster(LOGOS[l.which as LogoKey].src)
      if (raster) parts.push(raster, Uint8Array.of(ESC, 0x61, 0x01)); else complete = false
      continue
    }
    if (l.k === 'gap') { parts.push(ascii('\n')); continue }
    const width = l.style === 'huge' ? Math.floor(PAPER_COLS / 2) : PAPER_COLS
    let text = l.text
    if (l.align === 'l') text = text.padEnd(width, ' ')
    if (l.style === 'huge') parts.push(Uint8Array.of(ESC, 0x33, LINE_BIG, GS, 0x21, 0x11, ESC, 0x45, 0x01))
    else if (l.style === 'big') parts.push(Uint8Array.of(ESC, 0x33, LINE_BIG, GS, 0x21, 0x01, ESC, 0x45, 0x01))
    else if (l.style === 'b') parts.push(Uint8Array.of(ESC, 0x45, 0x01))
    if (l.style === 'n' && l.bold) {
      const [a, b] = l.bold
      parts.push(
        cp437(text.slice(0, a)), Uint8Array.of(ESC, 0x45, 0x01),
        cp437(text.slice(a, b)), Uint8Array.of(ESC, 0x45, 0x00),
        cp437(text.slice(b)),
      )
    } else parts.push(cp437(text))
    parts.push(ascii('\n'), normal)
    if (l.style === 'huge' || l.style === 'big') parts.push(Uint8Array.of(ESC, 0x33, LINE))
  }
  // Avanza hasta la cuchilla y corta
  parts.push(Uint8Array.of(ESC, 0x61, 0x00, GS, 0x56, 0x42, 0x18))
  const bytes = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let o = 0
  for (const p of parts) { bytes.set(p, o); o += p.length }
  return { bytes, complete }
}

function toBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binary)
}
const toBase64Url = (b64: string) => b64.replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')

/** Límite de la guía para datos dentro del enlace: 64 KiB. Se deja margen. */
const MAX_INLINE_BYTES = 60 * 1024

/** Enlace thermalprinter:// con un jobId NUEVO (así un segundo toque imprime otra vez; BR RawPrinter rechaza
 *  contenido distinto con el mismo jobId). */
function jobUrl(bytes: Uint8Array, copies: number): string {
  const job = {
    jobId: uuid(),
    printerId: 'default',
    copies: Math.min(20, Math.max(1, Math.floor(copies) || 1)),
    format: 'escpos',
    dataBase64: toBase64(bytes),
  }
  const json = toBase64(new TextEncoder().encode(JSON.stringify(job)))
  return `thermalprinter://print?v=1&job=${toBase64Url(json)}`
}

/** Enlace del recibo. `complete` es false si salió sin algún logo (no se pudo leer la imagen o el recibo era demasiado grande). */
export function thermalUrl(lines: Line[], copies = 1): { url: string; complete: boolean } {
  let { bytes, complete } = buildEscPos(lines)
  if (bytes.length > MAX_INLINE_BYTES) { // recibo larguísimo: se sacrifican los logos antes que pasarse del límite
    ({ bytes } = buildEscPos(lines, { logos: false }))
    complete = false
  }
  if (bytes.length > MAX_INLINE_BYTES) throw new Error('El recibo es demasiado largo para enviarlo a BR RawPrinter. Imprímelo por partes.')
  return { url: jobUrl(bytes, copies), complete }
}

const logoList = Object.values(LOGOS)
export const logosReady = () => logoList.every((l) => cachedRaster(l.src))

/** Convierte los logos a imagen de impresora por adelantado. NUNCA rechaza: devuelve las rutas que no se pudieron leer
 *  (lista vacía = todo bien). Quien llama decide: el recibo se puede imprimir igual, sin ese logo. */
export async function preloadLogos(): Promise<string[]> {
  const failed: string[] = []
  await Promise.all(logoList.map(async (l) => {
    if (cachedRaster(l.src)) return
    try { await loadRaster(l.src, l.widthMm) } catch (e) { console.warn('No se pudo preparar un logo del recibo', e); failed.push(l.src) }
  }))
  return failed
}
if (typeof window !== 'undefined' && isIosDevice()) void preloadLogos()

/** Abre BR RawPrinter con un enlace real (<a>). Debe llamarse dentro del toque del usuario (iOS no deja abrirlo después). */
export function openThermalUrl(url: string) {
  const a = document.createElement('a')
  a.href = url
  a.rel = 'noopener'
  a.style.display = 'none'
  document.body.appendChild(a)
  a.click()
  window.setTimeout(() => a.remove(), 1500)
}

/** Envía un QR como comando nativo ESC/POS (modelo 2) a la impresora predeterminada de BR RawPrinter. */
export function printQrOnBrRawPrinter(value: string, title = '', copies = 1): boolean {
  if (!value || !isIosDevice()) return false
  const data = new TextEncoder().encode(value)
  if (data.length > 700) throw new Error('El enlace del QR es demasiado largo para imprimirlo')
  const storeLen = data.length + 3
  const store = [0x1d, 0x28, 0x6b, storeLen & 0xff, (storeLen >> 8) & 0xff, 0x31, 0x50, 0x30, ...data]
  const bytes = new Uint8Array([
    0x1b, 0x40,
    0x1b, 0x61, 0x01,
    ...(title ? [0x1d, 0x21, 0x11, 0x1b, 0x45, 0x01, ...ascii(`${toPrinterText(title)}\n`), 0x1b, 0x45, 0x00, 0x1d, 0x21, 0x00, 0x0a] : []),
    0x1d, 0x28, 0x6b, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00,
    0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x43, 0x06,
    0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x45, 0x31,
    ...store,
    0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x51, 0x30,
    0x0a, 0x0a,
    0x1d, 0x56, 0x42, 0x18,
  ])
  openThermalUrl(jobUrl(bytes, copies))
  return true
}
