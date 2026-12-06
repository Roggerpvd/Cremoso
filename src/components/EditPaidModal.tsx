import { useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { Modal } from './ui'
import { useToast } from './Toast'
import { api } from '../lib/api'
import { errorMessage } from '../lib/errors'
import { useSettings } from '../lib/settings'
import { orderPlace } from '../lib/util'
import type { Order, PaidGroup } from '../lib/types'

const r2 = (n: number) => Math.round(n * 100) / 100
const pad = (n: number) => String(n).padStart(2, '0')
/** ISO → valor de <input type="datetime-local"> en la hora del equipo. */
const toLocalInput = (iso: string) => { const d = new Date(iso); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}` }

interface Draft { name: string; phone: string; address: string; reference: string; note: string }
const draftOf = (o: Order): Draft => ({ name: o.delivery_name ?? '', phone: o.delivery_phone ?? '', address: o.delivery_address ?? '', reference: o.delivery_reference ?? '', note: o.customer_note ?? '' })

/**
 * Edita un cobro ya registrado sin retornarlo a «Por cobrar»: fecha y hora, total,
 * y datos del cliente (delivery) y nota de cada pedido. Para cambiar productos usa «Retornar para editar».
 */
export function EditPaidModal({ group, onClose, onSaved }: { group: PaidGroup; onClose: () => void; onSaved: () => void | Promise<void> }) {
  const toast = useToast()
  const { fmt, settings } = useSettings()
  const orders = useMemo(() => group.orders.slice().sort((a, b) => a.order_number - b.order_number), [group])
  const [when, setWhen] = useState(() => toLocalInput(group.paid_at))
  const [total, setTotal] = useState(() => r2(group.total).toFixed(2))
  const [drafts, setDrafts] = useState<Record<string, Draft>>(() => Object.fromEntries(orders.map((o) => [o.id, draftOf(o)])))
  const [busy, setBusy] = useState(false)

  const dateChanged = when !== toLocalInput(group.paid_at)
  const nextTotal = total.trim() === '' ? NaN : Number(total)
  const totalValid = Number.isFinite(nextTotal) && nextTotal >= 0 && nextTotal <= 1_000_000
  const totalChanged = totalValid && r2(nextTotal) !== r2(group.total)
  const changedOrders = orders.filter((o) => JSON.stringify(drafts[o.id]) !== JSON.stringify(draftOf(o)))
  const nothing = !dateChanged && !totalChanged && !changedOrders.length
  const set = (id: string, patch: Partial<Draft>) => setDrafts((d) => ({ ...d, [id]: { ...d[id], ...patch } }))

  async function save() {
    if (!totalValid) return toast('Escribe un total válido (0 o más)', 'error')
    if (dateChanged && !when) return toast('Escribe la fecha y hora del cobro', 'error')
    setBusy(true)
    let touched = false
    try {
      // 1) datos del cliente y notas (siempre permitido) · 2) fecha · 3) total (descarta una boleta solo preparada)
      for (const o of changedOrders) {
        const d = drafts[o.id]
        await api.updateOrderCustomer(o.id, { name: d.name, phone: d.phone, address: d.address, reference: d.reference, note: d.note })
        touched = true
      }
      if (dateChanged) { await api.updatePaidDate(group.group_id, new Date(when).toISOString()); touched = true }
      if (totalChanged) { await api.adjustOrdersTotal(orders.map((o) => o.id), r2(nextTotal)); touched = true }
      toast(dateChanged ? `Cobro actualizado · movido al ${new Date(when).toLocaleDateString('es-PE')}` : 'Cobro actualizado')
      await onSaved()
      onClose()
    } catch (e) {
      toast(errorMessage(e), 'error')
      if (touched) await onSaved()   // algo sí se guardó: se refresca la lista
    } finally { setBusy(false) }
  }

  return createPortal(
    <Modal title="Editar cobro" onClose={onClose} wide
      footer={<>
        <button className="btn btn-secondary" onClick={onClose}>Cancelar</button>
        <button className="btn btn-primary" disabled={busy || nothing || !totalValid} onClick={save}>Guardar cambios</button>
      </>}>
      <div className="space-y-4">
        <div className="text-sm text-slate-600">{[...new Set(orders.map((o) => orderPlace(o)))].join(' / ')} · pedidos {orders.map((o) => `#${o.order_number}`).join(', ')}</div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="ep-when">Fecha y hora del cobro</label>
            <input id="ep-when" className="input" type="datetime-local" value={when} max={toLocalInput(new Date().toISOString())} onChange={(e) => setWhen(e.target.value)} />
            {dateChanged && <p className="mt-1 text-xs text-slate-600">Si cambia el día, el pedido pasa a esa fecha en los reportes y recibe un número libre de ese día.</p>}
          </div>
          <div>
            <label className="label" htmlFor="ep-total">Total ({settings.currency_symbol})</label>
            <input id="ep-total" className="input" inputMode="decimal" value={total} onChange={(e) => setTotal(e.target.value.replace(',', '.'))} />
            {totalChanged && <p className="mt-1 text-xs text-slate-600">Antes {fmt(group.total)}. Una boleta solo preparada se descartará.</p>}
          </div>
        </div>

        {orders.map((o) => {
          const d = drafts[o.id]
          const delivery = o.order_kind === 'delivery'
          return (
            <fieldset key={o.id} className="space-y-2 rounded-md border border-slate-200 p-3">
              <legend className="px-1 text-sm font-semibold">Pedido #{o.order_number}{delivery ? ' · Delivery' : ''}</legend>
              {delivery && (
                <div className="grid gap-2 sm:grid-cols-2">
                  <div><label className="label" htmlFor={`ep-n-${o.id}`}>Cliente</label><input id={`ep-n-${o.id}`} className="input" maxLength={80} value={d.name} onChange={(e) => set(o.id, { name: e.target.value })} /></div>
                  <div><label className="label" htmlFor={`ep-p-${o.id}`}>Teléfono / WhatsApp</label><input id={`ep-p-${o.id}`} className="input" inputMode="tel" maxLength={20} value={d.phone} onChange={(e) => set(o.id, { phone: e.target.value })} /></div>
                  <div><label className="label" htmlFor={`ep-a-${o.id}`}>Dirección</label><input id={`ep-a-${o.id}`} className="input" maxLength={200} value={d.address} onChange={(e) => set(o.id, { address: e.target.value })} /></div>
                  <div><label className="label" htmlFor={`ep-r-${o.id}`}>Referencia</label><input id={`ep-r-${o.id}`} className="input" maxLength={200} value={d.reference} onChange={(e) => set(o.id, { reference: e.target.value })} /></div>
                </div>
              )}
              <div><label className="label" htmlFor={`ep-t-${o.id}`}>Nota del pedido</label><input id={`ep-t-${o.id}`} className="input" maxLength={300} value={d.note} onChange={(e) => set(o.id, { note: e.target.value })} /></div>
            </fieldset>
          )
        })}
        <p className="text-xs text-slate-600">Para cambiar los productos usa «Retornar para editar». El método de pago se cambia con su propio botón.</p>
      </div>
    </Modal>,
    document.body,
  )
}
