import { APP_NAME } from './brand'
import { METHOD_LABEL, type PaidGroup, type Receipt, type RestaurantSettings } from './types'
import { money, orderPlace, phonePretty, uuid } from './util'

const CHANNEL = { internal: 'Caja/Salón', qr: 'QR' } as const
const PAPER_COLS = 48 // Fuente A: 48 caracteres en 80 mm (576 puntos / 12 puntos por carácter)

export function isIosDevice(): boolean {
  if (typeof navigator === 'undefined') return false
  const ua = navigator.userAgent || ''
  const isAppleMobile = /iPad|iPhone|iPod/.test(ua)
  const isIpadOs13Plus = navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1
  return isAppleMobile || isIpadOs13Plus
}

function toBase64Bytes(bytes: Uint8Array): string {
  let binary = ''
  // Procesar en bloques para evitar exceder el límite de argumentos de btoa.
  const chunkSize = 0x8000
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, Math.min(i + chunkSize, bytes.length))
    binary += String.fromCharCode(...chunk)
  }
  return btoa(binary)
}

function toEscPosBytes(text: string): Uint8Array {
  const body = new TextEncoder().encode(text.replace(/\r?\n/g, '\r\n'))
  // Inicializa ESC/POS, selecciona fuente A y alineación izquierda.
  // Al final alimenta el papel y ejecuta el corte total (ADV-8011N dispone de cortador).
  const header = [0x1b, 0x40, 0x1b, 0x4d, 0x00, 0x1b, 0x61, 0x00, 0x1b, 0x32]
  const footer = [0x0a, 0x0a, 0x0a, 0x1d, 0x56, 0x00]
  const bytes = new Uint8Array(header.length + body.length + footer.length)
  bytes.set(header, 0)
  bytes.set(body, header.length)
  bytes.set(footer, header.length + body.length)
  return bytes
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
  const job = {
    jobId: uuid(),
    printerId: 'default',
    copies,
    format: 'escpos',
    dataBase64: toBase64Bytes(toEscPosBytes(ticketText)),
  }

  const encoded = toBase64Url(JSON.stringify(job))
  window.location.href = `thermalprinter://print?v=1&job=${encoded}`
  return true
}
