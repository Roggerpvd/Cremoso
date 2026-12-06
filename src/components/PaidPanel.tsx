import { useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, FileText, Pencil, Printer, Receipt as ReceiptIcon, Trash2, Undo2, Wallet } from 'lucide-react'
import { DatePicker } from './DatePicker'
import { EditPaidModal } from './EditPaidModal'
import { PaperSelect, printNode } from './Print'
import { Ticket } from './Ticket'
import { useToast } from './Toast'
import { printPaidTicketOnIosBrRawPrinter } from '../lib/rawPrinterIos'
import { Empty, ErrorBox, Loading, Modal } from './ui'
import { api } from '../lib/api'
import { errorMessage } from '../lib/errors'
import { useSettings } from '../lib/settings'
import { useAuth } from '../auth/AuthProvider'
import { orderPlace, timeHM, todayISO } from '../lib/util'
import { METHOD_LABEL, type PaidGroup, type PaymentMethod, type Receipt, type RestaurantSettings } from '../lib/types'
import type { usePaidGroups } from '../hooks/usePaidGroups'

/** Imprime el ticket de consumo de un cobro (con el N.º de boleta si ya se emitió). */
export function printTicketOf(settings: RestaurantSettings, g: PaidGroup, r: Receipt | null | undefined) {
  if (printPaidTicketOnIosBrRawPrinter(settings, g, r)) return
  printNode(<Ticket settings={settings} orders={g.orders} payment={{ method: g.method, reference: g.reference, paid_at: g.paid_at }} boletaRef={r?.sunat_ref ?? null} />)
}

export const placeOf = (g: PaidGroup) => [...new Set(g.orders.map((o) => orderPlace(o)))].join(' / ')

/** Cambia cómo se pagó una cuenta ya cobrada (el monto y los pedidos no cambian). */
export function PaymentMethodModal({ group, onClose, onSaved }: { group: PaidGroup; onClose: () => void; onSaved: () => void }) {
  const toast = useToast()
  const { fmt } = useSettings()
  const [method, setMethod] = useState<PaymentMethod>(group.method)
  const [reference, setReference] = useState(group.reference ?? '')
  const [busy, setBusy] = useState(false)
  const changed = method !== group.method || (method !== 'cash' && reference.trim() !== (group.reference ?? ''))

  async function save() {
    setBusy(true)
    try {
      await api.updatePaymentMethod(group.group_id, method, method === 'cash' ? undefined : reference.trim() || undefined)
      toast(`Método de pago actualizado: ${METHOD_LABEL[method]}`)
      onSaved()
      onClose()
    } catch (e) { toast(errorMessage(e), 'error') }
    finally { setBusy(false) }
  }

  // Portal a <body>: la columna de cuentas es «sticky» y recortaba el diálogo (quedaba tapado por la carta).
  return createPortal(
    <Modal title="Editar método de pago" onClose={onClose}
      footer={<>
        <button className="btn btn-secondary" onClick={onClose}>Cancelar</button>
        <button className="btn btn-primary" disabled={busy || !changed} onClick={save}>Guardar</button>
      </>}>
      <div className="space-y-3">
        <div>
          <div className="text-lg font-bold">{fmt(group.total)}</div>
          <div className="text-sm text-slate-600">{placeOf(group)} · pedidos {group.orders.map((o) => `#${o.order_number}`).join(', ')}</div>
          <div className="mt-2 rounded-md bg-slate-100 px-3 py-2 text-sm">El cliente pagó con: <b>{METHOD_LABEL[group.method]}</b>{group.reference ? <span className="text-slate-600"> · ref. {group.reference}</span> : null}</div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {(Object.keys(METHOD_LABEL) as PaymentMethod[]).map((m) => (
            <button key={m} type="button" onClick={() => setMethod(m)} aria-pressed={method === m}
              className={`chip !px-3 !py-1.5 text-sm ${method === m ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-300 bg-white'}`}>{method === m && <Check size={14} />}{METHOD_LABEL[m]}</button>
          ))}
        </div>
        {method !== 'cash' && (
          <div>
            <label className="label" htmlFor="pm-ref">Referencia / N.º de operación (opcional)</label>
            <input id="pm-ref" className="input" value={reference} onChange={(e) => setReference(e.target.value)} maxLength={100} />
          </div>
        )}
        <p className="text-xs text-slate-600">El ticket impreso desde ahora mostrará el nuevo método. Los reportes se actualizan solos.</p>
      </div>
    </Modal>,
    document.body,
  )
}

/** Cobros de una fecha: ticket, método de pago, boleta y retorno a «Por cobrar» para modificarlos. */
export function PaidPanel({ date, setDate, paid, highlight, onBoleta, onReopened }: {
  date: string; setDate: (d: string) => void; paid: ReturnType<typeof usePaidGroups>; highlight?: string | null
  onBoleta: (groupId: string) => void; onReopened: () => void
}) {
  const { settings, fmt } = useSettings()
  const { can } = useAuth()
  const toast = useToast()
  const [methodFor, setMethodFor] = useState<string | null>(null)
  const [editFor, setEditFor] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const methodGroup = paid.groups.find((g) => g.group_id === methodFor) ?? null
  const editGroup = paid.groups.find((g) => g.group_id === editFor) ?? null

  async function reopen(g: PaidGroup, r: Receipt | undefined) {
    if (r?.status === 'issued') return toast('Esta cuenta ya tiene una boleta emitida en SUNAT: no se puede retornar. Anula o corrige la boleta en SUNAT primero.', 'error')
    const nums = g.orders.map((o) => `#${o.order_number}`).join(', ')
    const extra = r ? '\nLa boleta preparada (sin emitir) se descartará.' : ''
    if (!window.confirm(`¿Retornar ${placeOf(g)} (pedidos ${nums}) a «Por cobrar» para modificarlo?\nEl cobro actual se anula y se podrá cobrar de nuevo.${extra}`)) return
    setBusy(g.group_id)
    try {
      await api.reopenPaidGroup(g.group_id)
      toast(`Pedidos ${nums} devueltos a «Por cobrar». Edítalos y vuelve a cobrar.`)
      onReopened()
    } catch (e) { toast(errorMessage(e), 'error') }
    finally { setBusy(null) }
  }

  /** Elimina el cobro: se anula el pago y sus pedidos se eliminan (queda el registro; no cuenta en los reportes). */
  async function remove(g: PaidGroup, r: Receipt | undefined) {
    if (r?.status === 'issued') return toast('Esta cuenta ya tiene una boleta emitida en SUNAT: no se puede eliminar. Anula o corrige la boleta en SUNAT primero.', 'error')
    const nums = g.orders.map((o) => `#${o.order_number}`).join(', ')
    const extra = r ? '\nLa boleta preparada (sin emitir) se descartará.' : ''
    if (!window.confirm(`¿Eliminar el cobro de ${placeOf(g)} (pedidos ${nums}, ${fmt(g.total)}, ${METHOD_LABEL[g.method]})?\nSe anula el pago y se eliminan sus pedidos: la venta dejará de contarse en los reportes. Esta acción no se puede deshacer.${extra}`)) return
    setBusy(g.group_id)
    try {
      await api.deletePaidGroup(g.group_id, g.orders.map((o) => o.id))
      toast(`Cobro eliminado (pedidos ${nums})`, 'info')
      paid.reload()
    } catch (e) { toast(errorMessage(e), 'error') }
    finally { setBusy(null) }
  }

  return (
    <div>
      <div className="px-4 pb-3 pt-1">
        <label className="label" htmlFor="paid-date">Fecha de cobro</label>
        <DatePicker id="paid-date" value={date} max={todayISO()} onChange={(v) => setDate(v || todayISO())} />
        <PaperSelect className="mt-2" />
      </div>
      {editGroup && <EditPaidModal key={editGroup.group_id} group={editGroup} onClose={() => setEditFor(null)} onSaved={paid.reload} />}
      {methodGroup && <PaymentMethodModal group={methodGroup} onClose={() => setMethodFor(null)} onSaved={paid.reload} />}
      {paid.loading ? <Loading /> : paid.error ? <div className="p-4"><ErrorBox text={paid.error} onRetry={paid.reload} /></div>
        : !paid.groups.length ? <Empty text="No hay cobros en esa fecha." />
        : (
          <ul className="stagger divide-y divide-slate-200 border-t border-slate-200">
            {paid.groups.map((g) => {
              const r = paid.receipts.get(g.group_id)
              return (
                <li key={g.group_id} className={`space-y-2 px-4 py-3 ${highlight === g.group_id ? 'bg-brand-50' : ''}`}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="truncate font-semibold">{placeOf(g)}</div>
                      <div className="text-xs text-slate-600">{timeHM(g.paid_at)} · {METHOD_LABEL[g.method]}{g.reference ? ` (${g.reference})` : ''} · {g.orders.map((o) => `#${o.order_number}`).join(', ')}</div>
                    </div>
                    <div className="shrink-0 font-semibold">{fmt(g.total)}</div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {r ? <span className={`badge ${r.status === 'issued' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-900'}`}>{r.status === 'issued' ? `Boleta ${r.sunat_ref}` : 'Boleta preparada (falta emitir)'}</span>
                       : <span className="badge bg-slate-100 text-slate-700">Sin boleta</span>}
                    <span className="ml-auto flex flex-wrap justify-end gap-2">
                      <button className="btn btn-secondary btn-sm" onClick={() => printTicketOf(settings, g, r)}><Printer size={14} /> Ticket</button>
                      {can('payments.register') && can('orders.edit') && <button className="btn btn-secondary btn-sm" onClick={() => setEditFor(g.group_id)}><Pencil size={14} /> Editar cobro</button>}
                      {can('payments.register') && <button className="btn btn-secondary btn-sm" onClick={() => setMethodFor(g.group_id)}><Wallet size={14} /> Método de pago</button>}
                      {can('payments.register') && can('orders.edit') && (
                        <button className="btn btn-secondary btn-sm" disabled={busy === g.group_id} onClick={() => reopen(g, r)}><Undo2 size={14} /> Retornar para editar</button>
                      )}
                      {can('payments.register') && can('orders.cancel') && (
                        <button className="btn btn-ghost btn-sm text-red-700" disabled={busy === g.group_id} onClick={() => remove(g, r)}><Trash2 size={14} /> Eliminar</button>
                      )}
                      <button className="btn btn-primary btn-sm" onClick={() => onBoleta(g.group_id)}>{r ? <FileText size={14} /> : <ReceiptIcon size={14} />} Boleta</button>
                    </span>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
    </div>
  )
}

