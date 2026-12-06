import type { Order } from './types'
import { orderPlace } from './util'

export interface PreBillLine { quantity: number; name: string; notes: string | null; unitPrice: number; amount: number }

const round = (n: number) => Math.round(n * 100) / 100

/** Datos de la pre-cuenta (los usan la vista previa, la impresión del navegador y la térmica). */
export function buildPreBill(orders: Order[]) {
  const sorted = orders.slice().sort((a, b) => a.order_number - b.order_number)
  const sum = (k: 'subtotal' | 'discount_total' | 'tax_amount' | 'total') => round(sorted.reduce((t, o) => t + Number(o[k]), 0))
  // Un mismo producto pedido en varias rondas sale en una sola línea.
  const lines = new Map<string, PreBillLine>()
  for (const o of sorted) {
    for (const it of o.order_items.slice().sort((a, b) => a.line_no - b.line_no)) {
      const key = JSON.stringify([it.product_id, Number(it.unit_price), it.notes ?? ''])
      const cur = lines.get(key)
      if (cur) { cur.quantity += it.quantity; cur.amount = round(cur.amount + Number(it.line_total)) }
      else lines.set(key, { quantity: it.quantity, name: it.product_name, notes: it.notes, unitPrice: Number(it.unit_price), amount: Number(it.line_total) })
    }
  }
  return {
    place: [...new Set(sorted.map((o) => orderPlace(o)))].join(' / '),
    orderNumbers: sorted.map((o) => `#${o.order_number}`).join(', '),
    lines: [...lines.values()],
    deliveries: sorted.filter((o) => o.order_kind === 'delivery'),
    deliveryFee: round(sorted.reduce((t, o) => t + (o.order_kind === 'delivery' ? Number(o.delivery_fee) : 0), 0)),
    subtotal: sum('subtotal'),
    discount: sum('discount_total'),
    tax: sum('tax_amount'),
    adjustment: round(sorted.reduce((t, o) => t + Number(o.total_adjustment ?? 0), 0)),
    total: sum('total'),
  }
}

export const dateTimeIn = (tz: string | null | undefined, d = new Date()) =>
  d.toLocaleString('es-PE', { timeZone: tz || 'America/Lima', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })
