import { APP_NAME } from './brand'
import { METHOD_LABEL, type PaidGroup, type Receipt, type RestaurantSettings } from './types'
import { money, orderPlace, phonePretty, uuid } from './util'
import { physixLogoEscPos } from './physixLogo'

const CHANNEL = { internal: 'Caja/Salón', qr: 'QR' } as const
const LOGO_MARKER = '@@LOGO@@' // se reemplaza por el logo (imagen raster) al armar el payload ESC/POS
const PAPER_COLS = 48 // Fuente A: 48 caracteres aprox. en 80 mm / 72 mm imprimibles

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

function buildEscPosPayload(ticketText: string): Uint8Array {
  const encoder = new TextEncoder()
  // Elimina cualquier salto/espacio accidental antes del primer dato del comprobante.
  const cleanTicket = ticketText.replace(/\r\n/g, '\n').replace(/^\s+/, '')
  // El texto se parte en el marcador del logo: texto antes + imagen + texto después.
  const [before, after = ''] = cleanTicket.split(`${LOGO_MARKER}\n`)
  const textBefore = encoder.encode(before)
  const logo = cleanTicket.includes(LOGO_MARKER) ? physixLogoEscPos() : new Uint8Array(0)
  const textAfter = encoder.encode(after)
  // ESC @: inicializar; ESC 3 0: espaciado mínimo entre líneas para evitar
  // que una configuración de interlineado amplia añada altura innecesaria.
  // ESC a 0: alineación izquierda inicial; después se imprimen los datos sin avance previo.
  const commands = new Uint8Array([
    0x1b, 0x40,       // ESC @ - initialize printer
    0x1b, 0x33, 0x00, // ESC 3 0 - minimum line spacing
    0x1b, 0x61, 0x00, // ESC a 0 - left alignment
  ])
  // Solo avance final para separar el contenido del corte; no se añade feed al inicio.
  const feed = new Uint8Array([0x0a, 0x0a])
  const cut = new Uint8Array([0x1d, 0x56, 0x00])
  const parts = [commands, textBefore, logo, textAfter, feed, cut]
  const payload = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let offset = 0
  for (const part of parts) { payload.set(part, offset); offset += part.length }
  return payload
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
  const clean = text.replace(/\s+/g, ' ').trim()
  if (!clean) return []
  const words = clean.split(' ')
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
  return lines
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
  lines.push(LOGO_MARKER)
  lines.push(...centerLine('Necesitas un sistema personalizado'))
  lines.push(...centerLine('para tu negocio?'))
  lines.push(...centerLine('Contactanos: 930 561 385'))
  lines.push('', '', '', '')

  return lines.join('\n')
}

export function printPaidTicketOnIosBrRawPrinter(
  settings: RestaurantSettings,
  group: PaidGroup,
  receipt: Receipt | null | undefined,
  copies = 1,
): boolean {
  if (!isIosDevice()) return false

  const ticketText = formatPaidTicketForThermal80mm(settings, group, receipt)
  const escposBytes = buildEscPosPayload(ticketText)
  const job = {
    jobId: uuid(),
    printerId: 'default',
    copies: Math.min(20, Math.max(1, Math.floor(copies))),
    format: 'escpos',
    dataBase64: toBase64Bytes(escposBytes),
  }

  const encoded = toBase64Url(JSON.stringify(job))
  // Se ejecuta directamente desde el botón pulsado por el usuario en Safari/iOS.
  window.location.href = `thermalprinter://print?v=1&job=${encoded}`
  return true
}

/** Envía un QR como comando nativo ESC/POS (modelo 2) a la impresora predeterminada de BR RawPrinter. */
export function printQrOnBrRawPrinter(value: string, copies = 1): boolean {
  if (!value || typeof window === 'undefined') return false
  const data = new TextEncoder().encode(value)
  if (data.length > 700) throw new Error('El enlace del QR es demasiado largo para imprimirlo')
  const storeLen = data.length + 3
  const store = [0x1d, 0x28, 0x6b, storeLen & 0xff, (storeLen >> 8) & 0xff, 0x31, 0x50, 0x30, ...data]
  const bytes = new Uint8Array([
    0x1b, 0x40,                         // Inicializar
    0x1b, 0x61, 0x01,                   // Centrar
    0x1d, 0x28, 0x6b, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00, // QR modelo 2
    0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x43, 0x06,       // Tamaño módulo
    0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x45, 0x31,       // Corrección M
    ...store,
    0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x51, 0x30,       // Imprimir QR
    0x0a, 0x0a,
    0x1d, 0x56, 0x00,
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
