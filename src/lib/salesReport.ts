import { METHOD_LABEL, type SalesReport } from './types'
import type { Cell, Sheet } from './xlsx'

/** Lo que vendió una categoría de la carta (Bebidas, Postres…) y los productos que la forman. */
export interface CategoryGroup {
  id: string
  name: string
  quantity: number
  total: number
  products: { name: string; quantity: number; total: number }[]
}

const n = (v: unknown) => Number(v) || 0
const round2 = (v: number) => Math.round(v * 100) / 100

/** ¿El servidor ya devuelve el desglose por categoría? (si no, falta aplicar la migración 20261209000000) */
export const hasCategories = (d: SalesReport) => Array.isArray(d.by_category) && Array.isArray(d.by_product) && Array.isArray(d.by_category_day)

/** Categorías en el orden de la carta, cada una con sus productos (el más vendido primero). */
export function categoryGroups(d: SalesReport): CategoryGroup[] {
  const groups = new Map<string, CategoryGroup>()
  for (const c of d.by_category ?? []) {
    groups.set(c.category_id, { id: c.category_id, name: c.category, quantity: n(c.quantity), total: n(c.total), products: [] })
  }
  for (const p of d.by_product ?? []) {
    let g = groups.get(p.category_id)
    if (!g) { g = { id: p.category_id, name: 'Sin categoría', quantity: 0, total: 0, products: [] }; groups.set(p.category_id, g) }
    g.products.push({ name: p.name, quantity: n(p.quantity), total: n(p.total) })
  }
  const list = [...groups.values()]
  for (const g of list) g.products.sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, 'es'))
  return list
}

/** Totales que cuadran con la venta: productos + «otros» (envío de delivery, ajustes de total e impuesto no incluido). */
export function reportTotals(d: SalesReport, groups: CategoryGroup[] = categoryGroups(d)) {
  const units = groups.reduce((t, g) => t + g.quantity, 0)
  const items = round2(groups.reduce((t, g) => t + g.total, 0))
  const total = n(d.summary.total)
  const other = round2(total - items)
  return { units, items, total, other }
}

export const pct = (part: number, whole: number) => (whole > 0 ? part / whole : 0)

/** dd/mm/aaaa a partir de aaaa-mm-dd */
export const dmy = (iso: string) => iso.split('-').reverse().join('/')

/** Hojas del Excel: una tabla por tema, una columna por dato. Siempre con TODAS las categorías (los filtros se hacen en Excel). */
export function buildReportSheets(d: SalesReport, from: string, to: string): Sheet[] {
  const groups = categoryGroups(d)
  const t = reportTotals(d, groups)
  const nameOf = new Map(groups.map((g) => [g.id, g.name]))
  const money = (v: number): Cell => ({ v, k: 'money' })
  const int = (v: number): Cell => ({ v, k: 'int' })

  const sheets: Sheet[] = [{
    name: 'Resumen', filter: false,
    cols: [{ title: 'Concepto', width: 34 }, { title: 'Valor', width: 18, kind: 'money' }],
    rows: [
      ['Desde', { v: dmy(from), k: 'text' }],
      ['Hasta', { v: dmy(to), k: 'text' }],
      ['Pedidos pagados', int(n(d.summary.orders))],
      ['Cancelados', int(n(d.cancelled))],
      ...(hasCategories(d) ? [['Unidades vendidas', int(t.units)] as Cell[]] : []),
      ['Ticket promedio', money(n(d.summary.avg_ticket))],
      ['Descuentos', money(n(d.summary.discounts))],
      ['Impuesto incluido', money(n(d.summary.tax))],
      ...(hasCategories(d) ? [['Ventas de productos', money(t.items)] as Cell[], ['Envío, ajustes y otros', money(t.other)] as Cell[]] : []),
      [{ v: 'VENTAS TOTALES', b: true }, { v: n(d.summary.total), k: 'money', b: true }],
    ],
  }]

  if (hasCategories(d)) {
    sheets.push({
      name: 'Por categoría',
      cols: [{ title: 'Categoría', width: 26 }, { title: 'Unidades', kind: 'int' }, { title: 'Total', kind: 'money' }, { title: '% de ventas', kind: 'pct' }],
      rows: [
        ...groups.map((g): Cell[] => [g.name, g.quantity, g.total, pct(g.total, t.items)]),
        [{ v: 'TOTAL', b: true }, { v: t.units, k: 'int', b: true }, { v: t.items, k: 'money', b: true }, { v: t.items > 0 ? 1 : 0, k: 'pct', b: true }],
      ],
    })
    sheets.push({
      name: 'Productos',
      cols: [{ title: 'Categoría', width: 26 }, { title: 'Producto', width: 44 }, { title: 'Unidades', kind: 'int' }, { title: 'Total', kind: 'money' }],
      rows: groups.flatMap((g) => g.products.map((p): Cell[] => [g.name, p.name, p.quantity, p.total])),
    })
  }

  sheets.push({
    name: 'Por día',
    cols: [{ title: 'Fecha', width: 14 }, { title: 'Pedidos', kind: 'int' }, { title: 'Total', kind: 'money' }],
    rows: d.by_day.map((r): Cell[] => [dmy(r.date), n(r.orders), n(r.total)]),
  })

  if (hasCategories(d)) {
    sheets.push({
      name: 'Categoría por día',
      cols: [{ title: 'Fecha', width: 14 }, { title: 'Categoría', width: 26 }, { title: 'Unidades', kind: 'int' }, { title: 'Total', kind: 'money' }],
      rows: (d.by_category_day ?? []).map((r): Cell[] => [dmy(r.date), nameOf.get(r.category_id) ?? 'Sin categoría', n(r.quantity), n(r.total)]),
    })
  }

  sheets.push({
    name: 'Método de pago',
    cols: [{ title: 'Método', width: 22 }, { title: 'Pagos', kind: 'int' }, { title: 'Total', kind: 'money' }],
    rows: d.by_method.map((m): Cell[] => [METHOD_LABEL[m.method] ?? m.method, n(m.payments), n(m.total)]),
  })
  sheets.push({
    name: 'Canal',
    cols: [{ title: 'Canal', width: 24 }, { title: 'Pedidos', kind: 'int' }, { title: 'Total', kind: 'money' }],
    rows: d.by_channel.map((c): Cell[] => [c.channel === 'qr' ? 'Código QR' : 'Interno (personal)', n(c.orders), n(c.total)]),
  })
  return sheets
}
