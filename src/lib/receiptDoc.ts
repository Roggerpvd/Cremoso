import { APP_NAME } from './brand'
import { dateTimeIn } from './prebill'
import { METHOD_LABEL, type Order, type PaymentMethod, type RestaurantSettings, type SalesReport } from './types'
import { money, orderPlace, phonePretty } from './util'
import { categoryGroups, dmy, hasCategories, pct, reportTotals } from './salesReport'

/**
 * Modelo único del recibo (ticket de consumo y pre-cuenta).
 * Ambos formatos salen de aquí, así la vista previa, la impresión del navegador y la térmica (ESC/POS)
 * muestran EXACTAMENTE lo mismo: las líneas ya vienen cortadas al ancho del papel.
 *
 * Papel: rollo térmico de 80 mm (compatible 79,5 mm). Se usan 42 columnas (Font A, 12 puntos) = 63 mm,
 * centradas dentro de los 72 mm imprimibles: queda margen parejo y nada se corta ni sale diminuto.
 */
export const PAPER_COLS = 42

export type Style = 'n' | 'b' | 'big' | 'huge' // normal · negrita · negrita doble alto · negrita doble alto y ancho
export type LogoKey = 'shop' | 'physix'
export type Line =
  | { k: 'text'; text: string; align: 'c' | 'l'; style: Style; bold?: [number, number] }
  | { k: 'logo'; which: LogoKey }
  | { k: 'gap' }

export interface TicketPayment { method: PaymentMethod; reference: string | null; paid_at: string }

/** Columnas disponibles según el estilo (el doble ancho ocupa el doble por letra). */
const colsOf = (style: Style) => (style === 'huge' ? Math.floor(PAPER_COLS / 2) : PAPER_COLS)

/** Corta por palabras al ancho dado y devuelve cada línea con su posición en el texto limpio. */
function wrap(text: string, width: number): { text: string; start: number }[] {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (!clean) return []
  const out: { text: string; start: number }[] = []
  let line = ''
  let lineStart = 0
  let pos = 0
  for (const word of clean.split(' ')) {
    const wStart = pos
    pos += word.length + 1
    let w = word
    let ws = wStart
    while (w.length > width) { // palabra más larga que la línea: se parte
      if (line) { out.push({ text: line, start: lineStart }); line = '' }
      out.push({ text: w.slice(0, width), start: ws })
      w = w.slice(width); ws += width
    }
    if (!line) { line = w; lineStart = ws }
    else if (line.length + 1 + w.length <= width) line += ` ${w}`
    else { out.push({ text: line, start: lineStart }); line = w; lineStart = ws }
  }
  if (line) out.push({ text: line, start: lineStart })
  return out
}

class Builder {
  lines: Line[] = []

  center(text: string, style: Style = 'n') {
    for (const l of wrap(text, colsOf(style))) this.lines.push({ k: 'text', text: l.text, align: 'c', style })
    return this
  }

  /** Texto a la izquierda. `bold` marca un tramo en negrita (posiciones en el texto sin la sangría). */
  left(text: string, opts: { indent?: number; bold?: [number, number] } = {}) {
    const indent = opts.indent ?? 0
    for (const l of wrap(text, PAPER_COLS - indent)) {
      let bold: [number, number] | undefined
      if (opts.bold) {
        const a = Math.max(opts.bold[0], l.start) - l.start
        const b = Math.min(opts.bold[1], l.start + l.text.length) - l.start
        if (b > a) bold = [a + indent, b + indent]
      }
      this.lines.push({ k: 'text', text: ' '.repeat(indent) + l.text, align: 'l', style: 'n', bold })
    }
    return this
  }

  /** Concepto a la izquierda e importe a la derecha, en el ancho exacto del papel. `indent` deja sangría a la izquierda. */
  row(left: string, right: string, style: Style = 'n', indent = 0) {
    const r = right.trim()
    const parts = wrap(left, Math.max(8, PAPER_COLS - r.length - 1 - indent))
    if (!parts.length) parts.push({ text: '', start: 0 })
    parts.forEach((p, i) => {
      const last = i === parts.length - 1
      const base = ' '.repeat(indent) + p.text
      const text = last ? base + ' '.repeat(Math.max(1, PAPER_COLS - base.length - r.length)) + r : base
      this.lines.push({ k: 'text', text, align: 'l', style })
    })
    return this
  }

  hr() { this.lines.push({ k: 'text', text: '-'.repeat(PAPER_COLS), align: 'l', style: 'n' }); return this }
  logo(which: LogoKey) { this.lines.push({ k: 'logo', which }); return this }
  gap() { this.lines.push({ k: 'gap' }); return this }
}

type Settings = Pick<RestaurantSettings, 'name' | 'legal_name' | 'ruc' | 'address' | 'phone' | 'currency_symbol' | 'timezone' | 'tax_rate' | 'prices_include_tax' | 'receipt_footer'>

const CHANNEL = { internal: 'Caja/Salón', qr: 'QR' } as const
const num = (v: unknown) => Number(v) || 0

/** Cabecera: nombre, datos del local y logo (como en el ticket de referencia). */
function header(b: Builder, s: Settings) {
  const name = (s.name || APP_NAME).toUpperCase()
  b.center(name, name.length <= colsOf('huge') ? 'huge' : 'big')
  if (s.legal_name && s.legal_name !== s.name) b.center(s.legal_name)
  if (s.ruc) b.center(`RUC ${s.ruc}`)
  if (s.address) b.center(s.address)
  if (s.phone) b.center(`Tel. ${s.phone}`)
  b.logo('shop').hr()
}

/** Pie PHYSIX: lo último que se imprime. */
function footer(b: Builder) {
  b.logo('physix')
  b.center('¿Necesitas un sistema personalizado')
  b.center('para tu negocio?')
  b.center('Contáctanos: 930 561 385', 'b')
}

function body(b: Builder, s: Settings, orders: Order[], paid: boolean) {
  const fmt = (n: number) => money(n, s.currency_symbol)
  const tz = s.timezone || 'America/Lima'
  const when = (iso: string) => new Date(iso).toLocaleString('es-PE', { timeZone: tz, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })
  const sorted = orders.slice().sort((x, y) => x.order_number - y.order_number)

  for (const o of sorted) {
    const kind = o.order_kind === 'delivery' ? 'Delivery' : CHANNEL[o.channel]
    const head = `Pedido #${o.order_number}`
    b.left(`${head} · ${when(o.created_at).slice(-5)} · ${kind}`, { bold: [0, head.length] })
    if (o.order_kind === 'delivery') {
      if (o.delivery_name) {
        const tel = o.delivery_phone ? ` · Tel. ${phonePretty(o.delivery_phone)}` : ''
        b.left(`${o.delivery_name}${tel}`, { indent: 2, bold: [0, o.delivery_name.length] })
      }
      if (o.delivery_address) b.left(o.delivery_address, { indent: 2 })
      if (o.delivery_reference) b.left(`Ref.: ${o.delivery_reference}`, { indent: 2 })
      if (o.driver_name) b.left(`Repartidor: ${o.driver_name}`, { indent: 2 })
      if (!paid && o.delivery_change_for) {
        b.left(`Paga con ${fmt(num(o.delivery_change_for))} · vuelto ${fmt(Math.max(0, num(o.delivery_change_for) - num(o.total)))}`, { indent: 2 })
      }
    }
    b.gap()
    for (const it of o.order_items.slice().sort((x, y) => x.line_no - y.line_no)) {
      b.row(`${it.quantity} × ${it.product_name}`, fmt(num(it.line_total)))
      if (it.notes) b.left(`* ${it.notes}`, { indent: 2 })
      if (it.unit_price < it.list_price) b.left(`(precio lista ${fmt(num(it.list_price))}, promoción)`, { indent: 2 })
    }
    if (o.order_kind === 'delivery' && num(o.delivery_fee) > 0) b.row('Envío (delivery)', fmt(num(o.delivery_fee)))
    if (o.customer_note) b.left(`Nota: ${o.customer_note}`, { indent: 2 })
    b.gap()
  }
  b.hr()

  const sum = (k: 'subtotal' | 'discount_total' | 'tax_amount' | 'total') => sorted.reduce((t, o) => t + num(o[k]), 0)
  const pct = Math.round(num(s.tax_rate) * 10000) / 100
  b.row('Subtotal', fmt(sum('subtotal')))
  if (sum('discount_total') > 0) b.row('Descuentos', `- ${fmt(sum('discount_total'))}`)
  const adj = Math.round(sorted.reduce((t, o) => t + num(o.total_adjustment), 0) * 100) / 100
  if (adj !== 0) b.row(adj < 0 ? 'Descuento adicional' : 'Ajuste', `${adj < 0 ? '- ' : '+ '}${fmt(Math.abs(adj))}`)
  if (pct > 0) b.row(s.prices_include_tax ? `Incluye IGV/IVA ${pct}%` : `IGV/IVA ${pct}%`, fmt(sum('tax_amount')))
  b.row(paid ? 'TOTAL' : 'TOTAL A PAGAR', fmt(sum('total')), 'big')
  b.hr()
  return sorted
}

/** Ticket de consumo de un cobro. */
export function buildTicketDoc(s: Settings, orders: Order[], payment: TicketPayment | null | undefined, boletaRef?: string | null): Line[] {
  const b = new Builder()
  const tz = s.timezone || 'America/Lima'
  header(b, s)
  b.center('TICKET DE CONSUMO', 'b')
  b.center(new Date(payment?.paid_at ?? Date.now()).toLocaleString('es-PE', { timeZone: tz, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }))
  b.left([...new Set(orders.map((o) => orderPlace(o)))].join(' / '))
  b.hr()
  body(b, s, orders, true)
  if (payment) {
    const label = 'Pagado con: '
    b.left(`${label}${METHOD_LABEL[payment.method]}`, { bold: [label.length, label.length + METHOD_LABEL[payment.method].length] })
    if (payment.reference) b.left(`Ref.: ${payment.reference}`)
    if (boletaRef) b.left(`Boleta electrónica: ${boletaRef}`)
    b.hr()
  } else if (boletaRef) {
    b.left(`Boleta electrónica: ${boletaRef}`).hr()
  }
  b.center('Comprobante', 'b')
  if (s.receipt_footer) b.center(s.receipt_footer)
  b.center('¡Gracias por su visita!')
  b.hr()
  footer(b)
  return b.lines
}

/** Pre-cuenta: mismo formato que el ticket, con la leyenda «no es comprobante de pago». */
export function buildPreBillDoc(s: Settings, orders: Order[], issuedAt: Date): Line[] {
  const b = new Builder()
  header(b, s)
  b.center('PRE-CUENTA', 'b')
  b.center('NO ES COMPROBANTE DE PAGO')
  b.center(dateTimeIn(s.timezone, issuedAt))
  b.left([...new Set(orders.map((o) => orderPlace(o)))].join(' / '))
  b.hr()
  body(b, s, orders, false)
  b.center('Revise su consumo y solicite', 'b')
  b.center('su comprobante al pagar en caja.', 'b')
  b.hr()
  footer(b)
  return b.lines
}

/**
 * Reporte final de ventas del período (cierre del día): resumen, ventas por categoría con el detalle de cada producto,
 * métodos de pago y canales. Mismo ancho (42 columnas) que el ticket, para la boletera de 80 mm.
 * Sin logos: es un reporte interno y así no gasta papel de más.
 */
export function buildSalesReportDoc(s: Settings, d: SalesReport, from: string, to: string, printedAt: Date, opts: { detail?: boolean } = {}): Line[] {
  const detail = opts.detail !== false
  const b = new Builder()
  const fmt = (v: number) => money(v, s.currency_symbol)
  const groups = categoryGroups(d)
  const t = reportTotals(d, groups)

  const name = (s.name || APP_NAME).toUpperCase()
  b.center(name, name.length <= colsOf('huge') ? 'huge' : 'big')
  if (s.legal_name && s.legal_name !== s.name) b.center(s.legal_name)
  if (s.ruc) b.center(`RUC ${s.ruc}`)
  b.hr()
  b.center('REPORTE FINAL DE VENTAS', 'b')
  b.center(from === to ? dmy(from) : `Del ${dmy(from)} al ${dmy(to)}`)
  b.center(`Impreso: ${dateTimeIn(s.timezone, printedAt)}`)
  b.hr()

  b.row('Pedidos pagados', String(num(d.summary.orders)))
  b.row('Pedidos cancelados', String(num(d.cancelled)))
  if (hasCategories(d)) b.row('Unidades vendidas', String(t.units))
  b.row('Ticket promedio', fmt(num(d.summary.avg_ticket)))
  if (num(d.summary.discounts) > 0) b.row('Descuentos', fmt(num(d.summary.discounts)))
  b.hr()

  if (hasCategories(d)) {
    b.center('VENTAS POR CATEGORÍA', 'b')
    b.gap()
    for (const g of groups) {
      b.row(g.name, fmt(g.total), 'b')
      b.left(`${g.quantity} u. · ${(pct(g.total, t.items) * 100).toFixed(1)}% de las ventas`, { indent: 2 })
      if (detail) for (const p of g.products) b.row(`${p.quantity} × ${p.name}`, fmt(p.total), 'n', 2)
      b.gap()
    }
    if (Math.abs(t.other) >= 0.01) b.row('Envío, ajustes y otros', fmt(t.other))
  } else {
    b.center('MÁS VENDIDOS', 'b')
    for (const p of d.top_products) b.row(`${num(p.quantity)} × ${p.name}`, fmt(num(p.total)))
  }
  b.hr()
  b.row('TOTAL VENTAS', fmt(t.total), 'big')
  b.hr()

  if (d.by_day.length > 1 && d.by_day.length <= 31) {
    b.center('VENTAS POR DÍA', 'b')
    for (const r of d.by_day) b.row(`${dmy(r.date)} · ${num(r.orders)} ped.`, fmt(num(r.total)))
    b.hr()
  }
  if (d.by_method.length) {
    b.center('POR MÉTODO DE PAGO', 'b')
    for (const m of d.by_method) b.row(`${METHOD_LABEL[m.method] ?? m.method} (${num(m.payments)})`, fmt(num(m.total)))
    b.hr()
  }
  if (d.by_channel.length) {
    b.center('POR CANAL', 'b')
    for (const c of d.by_channel) b.row(`${c.channel === 'qr' ? 'Código QR' : 'Interno (personal)'} (${num(c.orders)})`, fmt(num(c.total)))
    b.hr()
  }
  b.center('Fin del reporte')
  b.gap()
  return b.lines
}

/** Texto plano (para pruebas y para copiar). */
export const docToText = (lines: Line[]) => lines.map((l) => (l.k === 'text' ? (l.align === 'c' ? ' '.repeat(Math.max(0, Math.floor((PAPER_COLS - l.text.length) / 2))) + l.text : l.text) : l.k === 'logo' ? `[logo ${l.which}]` : '')).join('\n')
