import { useState } from 'react'
import { createPortal } from 'react-dom'
import { RotateCcw } from 'lucide-react'
import { Modal } from './ui'
import { useToast } from './Toast'
import { api } from '../lib/api'
import { errorMessage } from '../lib/errors'
import { useSettings } from '../lib/settings'
import type { Order } from '../lib/types'

const r2 = (n: number) => Math.round(n * 100) / 100

/**
 * Cambia el total de una pre-cuenta (pedidos por cobrar) o de un ticket (todos los pedidos de un cobro).
 * Sirve para dar un descuento, redondear o corregir un monto. El ajuste se muestra en el ticket.
 */
export function AdjustTotalModal({ orders, onClose, onSaved }: { orders: Order[]; onClose: () => void; onSaved: () => void | Promise<void> }) {
  const toast = useToast()
  const { fmt, settings } = useSettings()
  const current = r2(orders.reduce((t, o) => t + Number(o.total), 0))
  const original = r2(orders.reduce((t, o) => t + Number(o.total) - Number(o.total_adjustment ?? 0), 0))
  const paid = orders.every((o) => o.payment_status === 'paid')
  const [value, setValue] = useState(current.toFixed(2))
  const [busy, setBusy] = useState(false)
  const next = value.trim() === '' ? NaN : Number(value)
  const valid = Number.isFinite(next) && next >= 0 && next <= 1_000_000
  const diff = valid ? r2(next - original) : 0
  const unchanged = valid && r2(next) === current

  async function save() {
    if (!valid || unchanged) return
    setBusy(true)
    try {
      await api.adjustOrdersTotal(orders.map((o) => o.id), r2(next))
      toast(`Total actualizado: ${fmt(r2(next))}`)
      await onSaved()
      onClose()
    } catch (e) { toast(errorMessage(e), 'error') }
    finally { setBusy(false) }
  }

  // Portal a <body>: la columna de cuentas es «sticky» y recortaba el diálogo.
  return createPortal(
    <Modal title={paid ? 'Editar total del ticket' : 'Editar total de la pre-cuenta'} onClose={onClose}
      footer={<>
        <button className="btn btn-secondary" onClick={onClose}>Cancelar</button>
        <button className="btn btn-primary" disabled={busy || !valid || unchanged} onClick={save}>Guardar total</button>
      </>}>
      <div className="space-y-3">
        <div className="text-sm text-slate-600">Pedidos {orders.slice().sort((a, b) => a.order_number - b.order_number).map((o) => `#${o.order_number}`).join(', ')}</div>
        <div className="grid grid-cols-2 gap-2 text-sm">
          <div className="rounded-md bg-slate-100 px-3 py-2">Total actual<div className="text-lg font-bold">{fmt(current)}</div></div>
          <div className="rounded-md bg-slate-100 px-3 py-2">Total con los productos<div className="text-lg font-bold">{fmt(original)}</div></div>
        </div>
        <div>
          <label className="label" htmlFor="adj-total">Nuevo total ({settings.currency_symbol})</label>
          <div className="flex gap-2">
            <input id="adj-total" className="input" inputMode="decimal" autoFocus value={value}
              onChange={(e) => setValue(e.target.value.replace(',', '.'))}
              onKeyDown={(e) => { if (e.key === 'Enter') void save() }} />
            <button type="button" className="btn btn-secondary" disabled={r2(original) === r2(Number(value))} onClick={() => setValue(original.toFixed(2))} title="Volver al total calculado con los productos"><RotateCcw size={15} /> Original</button>
          </div>
          {!valid && <p className="mt-1 text-xs text-red-700">Escribe un monto válido (0 o más).</p>}
          {valid && diff !== 0 && <p className="mt-1 text-xs text-slate-600">{diff < 0 ? 'Descuento' : 'Aumento'} de {fmt(Math.abs(diff))} sobre el total con los productos. Saldrá como línea «{diff < 0 ? 'Descuento adicional' : 'Ajuste'}» en el recibo.</p>}
        </div>
        {paid && <p className="rounded bg-amber-50 p-2 text-xs text-amber-900">Es un cobro ya registrado: el monto cobrado y los reportes se actualizan. Una boleta solo preparada (sin emitir) se descarta y debe prepararse otra con el nuevo total. Con la boleta ya emitida en SUNAT no se puede cambiar.</p>}
        {!paid && <p className="text-xs text-slate-600">Si luego cambias los productos del pedido, el ajuste se mantiene.</p>}
      </div>
    </Modal>,
    document.body,
  )
}
