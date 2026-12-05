import { APP_NAME, PHYSIX_LOGO, TICKET_LOGO } from './brand'
import { buildPreBill, dateTimeIn } from './prebill'
import { METHOD_LABEL, type Order, type PaidGroup, type Receipt, type RestaurantSettings } from './types'
import { money, orderPlace, phonePretty, uuid } from './util'
import { cachedRaster, loadRaster } from './thermalImage'

const CHANNEL = { internal: 'Caja/Salón', qr: 'QR' } as const
// Marcas de línea que se traducen a comandos ESC/POS al armar el trabajo.
const LOGO_TOP = '@@LOGO_TOP@@'       // logo del local (imagen)
const LOGO_BOTTOM = '@@LOGO_BOTTOM@@' // logo PHYSIX (imagen)
const BIG = '@@BIG@@'                 // línea en negrita y doble altura
const LOGOS = { [LOGO_TOP]: TICKET_LOGO, [LOGO_BOTTOM]: PHYSIX_LOGO } as const
// Con margen de seguridad: el texto ocupa 63 mm centrados en el rollo de 80 mm, así nada toca el borde
// aunque la impresora tenga menos ancho útil que los 72 mm teóricos. Si sobra papel a los lados, sube
// PAPER_COLS (máx. 48) y ajusta PRINT_DOTS = PAPER_COLS × 12 y LEFT_DOTS = (576 - PRINT_DOTS) / 2.
const PAPER_COLS = 42 // Fuente A (12 puntos por carácter)
const PRINT_DOTS = PAPER_COLS * 12 // 504 puntos = 63 mm de ancho de impresión
const LEFT_DOTS = Math.floor((576 - PRINT_DOTS) / 2) // 36 puntos = 4,5 mm: centra el bloque en 72 mm

export function isIosDevice(): boolean {
  if (typeof navigator === 'undefined') return false
  const ua = navigator.userAgent || ''
  const isAppleMobile = /iPad|iPhone|iPod/.test(ua)
  const isIpadOs13Plus = navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1
  return isAppleMobile || isIpadOs13Plus
}

function toBase64Bytes(bytes: Uint8Array): string {
  let binary = ''
  // Evita el límite de argumentos de String.fromCharCode(...bytes) en tickets largos.
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i])
  return btoa(binary)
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

function buildEscPosPayload(ticketText: string): Uint8Array {
  const encoder = new TextEncoder()
  // Se fija todo lo que cambia el tamaño del texto, para que no dependa de cómo venga configurada la
  // impresora: letra Font A normal (12x24 puntos = 48 columnas en 72 mm), sin negrita, sin subrayado,
  // sin espacio extra entre letras y con el área de impresión completa (576 puntos = 72 mm) desde el borde.
  const parts: Uint8Array[] = [new Uint8Array([
    0x1b, 0x40,                         // ESC @ - inicializar
    0x1b, 0x4d, 0x00,                   // ESC M 0 - Font A (la B es más chica: 64 columnas)
    0x1d, 0x21, 0x00,                   // GS ! 0 - tamaño normal (1x ancho, 1x alto)
    0x1b, 0x45, 0x00,                   // ESC E 0 - sin negrita
    0x1b, 0x2d, 0x00,                   // ESC - 0 - sin subrayado
    0x1b, 0x20, 0x00,                   // ESC SP 0 - sin espacio extra entre caracteres
    0x1d, 0x4c, LEFT_DOTS & 0xff, LEFT_DOTS >> 8, // GS L - margen izquierdo (centra el texto)
    0x1d, 0x57, PRINT_DOTS & 0xff, PRINT_DOTS >> 8, // GS W - ancho del área de impresión
    0x1b, 0x33, 0x1a,                   // ESC 3 26 - interlineado compacto (con 0, las líneas en blanco no avanzan)
    0x1b, 0x61, 0x00,                   // ESC a 0 - alineación izquierda
  ])]
  for (const line of ticketText.replace(/\r\n/g, '\n').split('\n')) {
    if (line === LOGO_TOP || line === LOGO_BOTTOM) {
      const raster = cachedRaster(LOGOS[line].src)
      if (raster) parts.push(raster)
    } else if (line.startsWith(BIG)) {
      parts.push(
        new Uint8Array([0x1b, 0x45, 0x01, 0x1d, 0x21, 0x01]), // negrita + doble altura
        encoder.encode(`${toPrinterText(line.slice(BIG.length))}\n`),
        new Uint8Array([0x1d, 0x21, 0x00, 0x1b, 0x45, 0x00]),
      )
    } else parts.push(encoder.encode(`${toPrinterText(line)}\n`))
  }
  // GS V 66 n: avanza hasta la cuchilla (más 3 mm) y corta, para no cortar sobre el pie.
  parts.push(new Uint8Array([0x1d, 0x56, 0x42, 0x18]))
  const payload = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let offset = 0
  for (const part of parts) { payload.set(part, offset); offset += part.length }
  return payload
}

const loadLogos = () => Promise.all(Object.values(LOGOS).map((l) => loadRaster(l.src, l.widthMm)))
const logosReady = () => Object.values(LOGOS).every((l) => cachedRaster(l.src))
// Se preparan por adelantado: así iOS abre BR RawPrinter dentro del mismo toque del botón.
if (isIosDevice()) void loadLogos().catch(() => undefined)

function openRawPrinter(job: object) {
  const encoded = toBase64Url(JSON.stringify(job))
  window.location.href = `thermalprinter://print?v=1&job=${encoded}`
}

function sendTicket(ticketText: string, copies: number) {
  openRawPrinter({
    jobId: uuid(),
    printerId: 'default',
    copies: Math.min(20, Math.max(1, Math.floor(copies))),
    format: 'escpos',
    dataBase64: toBase64Bytes(buildEscPosPayload(ticketText)),
  })
}

/** Envía el texto con sus logos. Devuelve false si hubo que imprimir sin alguna imagen. */
async function sendWithLogos(ticketText: string, copies: number): Promise<boolean> {
  let complete = true
  if (!logosReady()) {
    try { await loadLogos() } catch (e) { console.warn('No se pudo cargar un logo del ticket', e); complete = false }
  }
  sendTicket(ticketText, copies)
  return complete
}

function toBase64(text: string): string {
  const utf8 = new TextEncoder().encode(text)
  let binary = ''
  for (let i = 0; i < utf8.length; i += 1) binary += String.fromCharCode(utf8[i])
  return btoa(binary)
}

function toBase64Url(text: string): string {
  return toBase64(text)
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '')
}

function wrapText(text: string, width: number): string[] {
  const indent = /^ */.exec(text)?.[0] ?? '' // se conserva la sangría de notas y columnas
  const clean = text.replace(/\s+/g, ' ').trim()
  if (!clean) return []
  const words = clean.split(' ')
  width -= indent.length
  const lines: string[] = []
  let line = ''
  for (const w of words) {
    if (!line) {
      line = w.length > width ? w.slice(0, width) : w
    } else if (line.length + 1 + w.length <= width) {
      line += ' ' + w
    } else {
      lines.push(line)
      line = w.length > width ? w.slice(0, width) : w
    }
  }
  if (line) lines.push(line)
  return lines.map((l) => indent + l)
}

function centerLine(text: string, width = PAPER_COLS): string[] {
  return wrapText(text, width).map((l) => {
    const pad = Math.max(0, Math.floor((width - l.length) / 2))
    return ' '.repeat(pad) + l
  })
}

function leftRightLine(left: string, right: string, width = PAPER_COLS): string[] {
  const r = right.trim()
  const maxLeft = Math.max(8, width - r.length - 1)
  const wrapped = wrapText(left, maxLeft)
  if (!wrapped.length) return [' '.repeat(Math.max(0, width - r.length)) + r]
  return wrapped.map((part, idx) => {
    if (idx === wrapped.length - 1) {
      const spaces = Math.max(1, width - part.length - r.length)
      return `${part}${' '.repeat(spaces)}${r}`
    }
    return part
  })
}

export function formatPaidTicketForThermal80mm(
  s: RestaurantSettings,
  g: PaidGroup,
  r: Receipt | null | undefined,
): string {
  const fmt = (n: number) => money(n, s.currency_symbol)
  const tz = s.timezone || 'America/Lima'
  const when = (iso: string) =>
    new Date(iso).toLocaleString('es-PE', {
      timeZone: tz,
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    })

  const sorted = g.orders.slice().sort((a, b) => a.order_number - b.order_number)
  const sum = (k: 'subtotal' | 'discount_total' | 'tax_amount' | 'total') =>
    sorted.reduce((t, o) => t + Number(o[k]), 0)
  const total = sum('total')
  const discount = sum('discount_total')
  const tax = sum('tax_amount')
  const tables = [...new Set(sorted.map((o) => orderPlace(o)))].join(' / ')
  const pct = Math.round(Number(s.tax_rate) * 10000) / 100

  const divider = '-'.repeat(PAPER_COLS)
  const lines: string[] = []

  lines.push(LOGO_TOP)
  lines.push(...centerLine((s.name || APP_NAME).toUpperCase()))
  if (s.legal_name && s.legal_name !== s.name) lines.push(...centerLine(s.legal_name))
  if (s.ruc) lines.push(...centerLine(`RUC ${s.ruc}`))
  if (s.address) lines.push(...centerLine(s.address))
  if (s.phone) lines.push(...centerLine(`Tel. ${s.phone}`))
  lines.push(divider)

  lines.push(...centerLine('TICKET DE CONSUMO'))
  lines.push(...centerLine(when(g.paid_at)))
  lines.push(...wrapText(tables, PAPER_COLS))
  lines.push(divider)

  for (const o of sorted) {
    const kindLabel = o.order_kind === 'delivery' ? 'Delivery' : CHANNEL[o.channel]
    lines.push(...wrapText(`Pedido #${o.order_number} · ${when(o.created_at).slice(-5)} · ${kindLabel}`, PAPER_COLS))
    if (o.order_kind === 'delivery') {
      if (o.delivery_name) {
        const tel = o.delivery_phone ? ` · Tel. ${phonePretty(o.delivery_phone)}` : ''
        lines.push(...wrapText(`  ${o.delivery_name}${tel}`, PAPER_COLS))
      }
      if (o.delivery_address) lines.push(...wrapText(`  ${o.delivery_address}`, PAPER_COLS))
      if (o.delivery_reference) lines.push(...wrapText(`  Ref.: ${o.delivery_reference}`, PAPER_COLS))
      if (o.driver_name) lines.push(...wrapText(`  Repartidor: ${o.driver_name}`, PAPER_COLS))
    }

    const items = o.order_items.slice().sort((a, b) => a.line_no - b.line_no)
    for (const it of items) {
      lines.push(...leftRightLine(`${it.quantity} x ${it.product_name}`, fmt(it.line_total)))
      if (it.notes) lines.push(...wrapText(`  * ${it.notes}`, PAPER_COLS))
      if (it.unit_price < it.list_price) {
        lines.push(...wrapText(`  (precio lista ${fmt(it.list_price)}, promocion)`, PAPER_COLS))
      }
    }

    if (o.order_kind === 'delivery' && Number(o.delivery_fee) > 0) {
      lines.push(...leftRightLine('Envio (delivery)', fmt(Number(o.delivery_fee))))
    }
    if (o.customer_note) lines.push(...wrapText(`  Nota: ${o.customer_note}`, PAPER_COLS))
  }

  lines.push(divider)
  lines.push(...leftRightLine('Subtotal', fmt(sum('subtotal'))))
  if (discount > 0) lines.push(...leftRightLine('Descuentos', `- ${fmt(discount)}`))
  if (pct > 0) {
    lines.push(...leftRightLine(s.prices_include_tax ? `Incluye IGV/IVA ${pct}%` : `IGV/IVA ${pct}%`, fmt(tax)))
  }
  lines.push(...leftRightLine('TOTAL', fmt(total)))
  lines.push(divider)

  lines.push(...wrapText(`Pagado con: ${METHOD_LABEL[g.method]}`, PAPER_COLS))
  if (g.reference) lines.push(...wrapText(`Ref.: ${g.reference}`, PAPER_COLS))
  if (r?.sunat_ref) lines.push(...wrapText(`Boleta electronica: ${r.sunat_ref}`, PAPER_COLS))
  lines.push(divider)

  lines.push(...centerLine('Comprobante'))
  if (s.receipt_footer) lines.push(...centerLine(s.receipt_footer))
  lines.push(...centerLine('Gracias por su visita!'))
  lines.push(divider)
  lines.push(LOGO_BOTTOM)
  lines.push(...centerLine('Necesitas un sistema personalizado'))
  lines.push(...centerLine('para tu negocio?'))
  lines.push(...centerLine('Contactanos: 930 561 385'))
  return lines.join('\n')
}

export function formatPreBillForThermal80mm(s: RestaurantSettings, orders: Order[], issuedAt: Date): string {
  const b = buildPreBill(orders)
  const fmt = (n: number) => money(n, s.currency_symbol)
  const pct = Math.round(Number(s.tax_rate) * 10000) / 100
  const divider = '-'.repeat(PAPER_COLS)
  const strong = '='.repeat(PAPER_COLS)
  const lines: string[] = [LOGO_TOP]
  const big = (items: string[]) => lines.push(...items.map((l) => BIG + l))

  lines.push(...centerLine((s.name || APP_NAME).toUpperCase()))
  lines.push(strong)
  big(centerLine('*** PRE-CUENTA ***'))
  lines.push(...centerLine('NO ES COMPROBANTE DE PAGO'))
  lines.push(strong)
  big(centerLine(b.place))
  lines.push(...centerLine(dateTimeIn(s.timezone, issuedAt)))
  lines.push(...centerLine(`Pedidos ${b.orderNumbers}`))
  for (const o of b.deliveries) {
    const tel = o.delivery_phone ? ` - Tel. ${phonePretty(o.delivery_phone)}` : ''
    lines.push(...wrapText(`${o.delivery_name ?? ''}${tel}`, PAPER_COLS))
    lines.push(...wrapText(o.delivery_address ?? '', PAPER_COLS))
    if (o.delivery_reference) lines.push(...wrapText(`Ref.: ${o.delivery_reference}`, PAPER_COLS))
    if (o.delivery_change_for) lines.push(...wrapText(`Paga con ${fmt(Number(o.delivery_change_for))} - vuelto ${fmt(Math.max(0, Number(o.delivery_change_for) - Number(o.total)))}`, PAPER_COLS))
  }
  lines.push(divider)
  lines.push(...leftRightLine('CANT. DESCRIPCION', 'IMPORTE'))
  lines.push(divider)
  const row = (qty: number, name: string, amount: number) => lines.push(...leftRightLine(`${String(qty).padStart(3)}   ${name}`, fmt(amount)))
  for (const l of b.lines) {
    row(l.quantity, l.name, l.amount)
    if (l.quantity > 1) lines.push(`      ${fmt(l.unitPrice)} c/u`)
    if (l.notes) lines.push(...wrapText(l.notes, PAPER_COLS - 8).map((n) => `      * ${n}`))
  }
  if (b.deliveryFee > 0) row(1, 'Envio (delivery)', b.deliveryFee)
  lines.push(divider)
  lines.push(...leftRightLine('Subtotal', fmt(b.subtotal)))
  if (b.discount > 0) lines.push(...leftRightLine('Descuentos', `- ${fmt(b.discount)}`))
  if (pct > 0) lines.push(...leftRightLine(s.prices_include_tax ? `Incluye IGV ${pct}%` : `IGV ${pct}%`, fmt(b.tax)))
  lines.push(strong)
  big(leftRightLine('TOTAL A PAGAR', fmt(b.total)))
  lines.push(strong)
  lines.push('', `Nombre: ${'_'.repeat(PAPER_COLS - 8)}`, '', `DNI:    ${'_'.repeat(PAPER_COLS - 8)}`, '')
  lines.push(...centerLine('Revise su consumo y solicite su comprobante'))
  lines.push(...centerLine('al pagar en caja.'))
  lines.push(divider)
  lines.push(LOGO_BOTTOM)
  lines.push(...centerLine('Necesitas un sistema personalizado'))
  lines.push(...centerLine('para tu negocio?'))
  lines.push(...centerLine('Contactanos: 930 561 385'))

  return lines.join('\n')
}

/** Pre-cuenta en la impresora térmica. Llamar solo en iOS/iPadOS. Devuelve false si salió sin logos. */
export function printPreBillOnBrRawPrinter(settings: RestaurantSettings, orders: Order[], issuedAt: Date, copies = 1): Promise<boolean> {
  return sendWithLogos(formatPreBillForThermal80mm(settings, orders, issuedAt), copies)
}

export function printPaidTicketOnIosBrRawPrinter(
  settings: RestaurantSettings,
  group: PaidGroup,
  receipt: Receipt | null | undefined,
  copies = 1,
): boolean {
  if (!isIosDevice()) return false
  void sendWithLogos(formatPaidTicketForThermal80mm(settings, group, receipt), copies)
  return true
}

/** Envía un QR como comando nativo ESC/POS (modelo 2) a la impresora predeterminada de BR RawPrinter. */
export function printQrOnBrRawPrinter(value: string, title = '', copies = 1): boolean {
  if (!value || !isIosDevice()) return false
  const data = new TextEncoder().encode(value)
  if (data.length > 700) throw new Error('El enlace del QR es demasiado largo para imprimirlo')
  const storeLen = data.length + 3
  const store = [0x1d, 0x28, 0x6b, storeLen & 0xff, (storeLen >> 8) & 0xff, 0x31, 0x50, 0x30, ...data]
  const bytes = new Uint8Array([
    0x1b, 0x40,                         // Inicializar
    0x1b, 0x61, 0x01,                   // Centrar
    // Título (p. ej. MESA 5) en negrita y tamaño doble, para no confundir los QR
    ...(title ? [0x1d, 0x21, 0x11, 0x1b, 0x45, 0x01, ...new TextEncoder().encode(`${toPrinterText(title)}\n`), 0x1b, 0x45, 0x00, 0x1d, 0x21, 0x00, 0x0a] : []),
    0x1d, 0x28, 0x6b, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00, // QR modelo 2
    0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x43, 0x06,       // Tamaño módulo
    0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x45, 0x31,       // Corrección M
    ...store,
    0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x51, 0x30,       // Imprimir QR
    0x0a, 0x0a,
    0x1d, 0x56, 0x42, 0x18,             // Avanzar hasta la cuchilla y cortar
  ])
  let binary = ''
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i])
  const job = { jobId: uuid(), printerId: 'default', copies: Math.min(20, Math.max(1, Math.floor(copies))), format: 'escpos', dataBase64: btoa(binary) }
  const json = new TextEncoder().encode(JSON.stringify(job))
  let raw = ''
  for (let i = 0; i < json.length; i++) raw += String.fromCharCode(json[i])
  const encoded = btoa(raw).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
  window.location.href = `thermalprinter://print?v=1&job=${encoded}`
  return true
}
