import { FileText, Printer, Receipt as ReceiptIcon } from 'lucide-react'
import { DatePicker } from './DatePicker'
import { printNode } from './Print'
import { Ticket } from './Ticket'
import { printPaidTicketOnIosBrRawPrinter } from '../lib/rawPrinterIos'
import { Empty, ErrorBox, Loading } from './ui'
import { useSettings } from '../lib/settings'
import { orderPlace, timeHM, todayISO } from '../lib/util'
import { METHOD_LABEL, type PaidGroup, type Receipt, type RestaurantSettings } from '../lib/types'
import type { usePaidGroups } from '../hooks/usePaidGroups'

/** Imprime el ticket de consumo de un cobro (con el N.º de boleta si ya se emitió). */
export function printTicketOf(settings: RestaurantSettings, g: PaidGroup, r: Receipt | null | undefined) {
  if (printPaidTicketOnIosBrRawPrinter(settings, g, r)) return
  printNode(<Ticket settings={settings} orders={g.orders} kind="consumo" payment={{ method: g.method, reference: g.reference, paid_at: g.paid_at }} boletaRef={r?.sunat_ref ?? null} />)
}

export const placeOf = (g: PaidGroup) => [...new Set(g.orders.map((o) => orderPlace(o)))].join(' / ')

/** Cobros de una fecha: ticket y boleta de cada uno. Es lo que antes era la pantalla «Comprobantes», ahora dentro de Caja. */
export function PaidPanel({ date, setDate, paid, highlight, onBoleta }: {
  date: string; setDate: (d: string) => void; paid: ReturnType<typeof usePaidGroups>; highlight?: string | null; onBoleta: (groupId: string) => void
}) {
  const { settings, fmt } = useSettings()
  return (
    <div>
      <div className="px-4 pb-3 pt-1">
        <label className="label" htmlFor="paid-date">Fecha de cobro</label>
        <DatePicker id="paid-date" value={date} max={todayISO()} onChange={(v) => setDate(v || todayISO())} />
      </div>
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
                      <div className="text-xs text-slate-600">{timeHM(g.paid_at)} · {METHOD_LABEL[g.method]} · {g.orders.map((o) => `#${o.order_number}`).join(', ')}</div>
                    </div>
                    <div className="shrink-0 font-semibold">{fmt(g.total)}</div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {r ? <span className={`badge ${r.status === 'issued' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-900'}`}>{r.status === 'issued' ? `Boleta ${r.sunat_ref}` : 'Boleta preparada (falta emitir)'}</span>
                       : <span className="badge bg-slate-100 text-slate-700">Sin boleta</span>}
                    <span className="ml-auto flex gap-2">
                      <button className="btn btn-secondary btn-sm" onClick={() => printTicketOf(settings, g, r)}><Printer size={14} /> Ticket</button>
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
