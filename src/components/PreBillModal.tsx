import { useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { Calculator, Pencil, Printer } from 'lucide-react'
import { isIosDevice } from '../lib/rawPrinterIos'
import { buildPreBillDoc } from '../lib/receiptDoc'
import type { Order, RestaurantSettings } from '../lib/types'
import { PreBill, ReceiptView } from './Ticket'
import { PaperSelect, printNode } from './Print'
import { ThermalPrintLink } from './ThermalPrintLink'
import { Modal } from './ui'

/**
 * Vista previa de la pre-cuenta. Se puede editar cada pedido antes de imprimir.
 * iPad/iPhone: «Imprimir pre-cuenta» es un enlace real a BR RawPrinter (iOS solo lo abre dentro del toque), con los dos logos.
 * PC/Android: abre el diálogo de impresión del navegador (rollo de 80 mm).
 */
export function PreBillModal({ settings, orders, onClose, onEdit, onAdjustTotal }: {
  settings: RestaurantSettings; orders: Order[]; onClose: () => void; onEdit?: (o: Order) => void; onAdjustTotal?: () => void
}) {
  const [issuedAt] = useState(() => new Date())
  const ios = isIosDevice()
  const lines = useMemo(() => buildPreBillDoc(settings, orders, issuedAt), [settings, orders, issuedAt])

  // Portal a <body>: la columna de cuentas es «sticky» y recortaría el diálogo.
  return createPortal(
    <Modal title="Vista previa de la pre-cuenta" onClose={onClose} wide
      footer={<>
        {!ios && <PaperSelect className="mr-auto" />}
        <button className="btn btn-secondary" onClick={onClose}>Cerrar</button>
        {ios && <button className="btn btn-secondary" onClick={() => printNode(<PreBill settings={settings} orders={orders} issuedAt={issuedAt} />)}>AirPrint</button>}
        {ios
          ? <ThermalPrintLink className="btn btn-primary" build={() => lines}><Printer size={16} /> Imprimir pre-cuenta</ThermalPrintLink>
          : <button className="btn btn-primary" onClick={() => printNode(<PreBill settings={settings} orders={orders} issuedAt={issuedAt} />)}><Printer size={16} /> Imprimir pre-cuenta</button>}
      </>}>
      {(onEdit || onAdjustTotal) && (
        <div className="mb-3 flex flex-wrap gap-2">
          {onEdit && orders.map((o) => (
            <button key={o.id} className="btn btn-ghost btn-sm" onClick={() => { onClose(); onEdit(o) }}><Pencil size={13} /> Editar pedido #{o.order_number}</button>
          ))}
          {onAdjustTotal && <button className="btn btn-ghost btn-sm" onClick={onAdjustTotal}><Calculator size={13} /> Editar total</button>}
        </div>
      )}
      {ios && <p className="mb-3 text-xs text-slate-600">Se abrirá BR RawPrinter y enviará el recibo a la impresora predeterminada (ADV-801 1N). Si no se abre, instala BR RawPrinter y vuelve a tocar.</p>}
      <div className="ticket-preview"><ReceiptView lines={lines} /></div>
    </Modal>,
    document.body,
  )
}
