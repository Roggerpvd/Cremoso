import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { Calculator, Pencil, Printer } from 'lucide-react'
import { isIosDevice, logosReady, preloadLogos, thermalUrl } from '../lib/rawPrinterIos'
import { buildPreBillDoc } from '../lib/receiptDoc'
import type { Order, RestaurantSettings } from '../lib/types'
import { PreBill, ReceiptView } from './Ticket'
import { PaperSelect, printNode } from './Print'
import { useToast } from './Toast'
import { Modal } from './ui'

/**
 * Vista previa de la pre-cuenta. Se puede editar cada pedido antes de imprimir.
 * iPad/iPhone: «Imprimir pre-cuenta» es un enlace real a BR RawPrinter (iOS solo lo abre dentro del toque).
 * PC/Android: abre el diálogo de impresión del navegador (rollo de 80 mm).
 */
export function PreBillModal({ settings, orders, onClose, onEdit, onAdjustTotal }: {
  settings: RestaurantSettings; orders: Order[]; onClose: () => void; onEdit?: (o: Order) => void; onAdjustTotal?: () => void
}) {
  const toast = useToast()
  const [issuedAt] = useState(() => new Date())
  const ios = isIosDevice()
  const lines = useMemo(() => buildPreBillDoc(settings, orders, issuedAt), [settings, orders, issuedAt])
  const [ready, setReady] = useState(() => !ios || logosReady())

  // Los logos se convierten a imagen de impresora antes del toque, para que el envío sea inmediato.
  useEffect(() => {
    if (ready) return
    let alive = true
    preloadLogos().catch((e) => console.warn('No se pudo cargar un logo del recibo', e)).finally(() => { if (alive) setReady(true) })
    return () => { alive = false }
  }, [ready])

  const href = useMemo(() => (ios && ready ? thermalUrl(lines).url : '#'), [ios, ready, lines])

  // Portal a <body>: la columna de cuentas es «sticky» y recortaría el diálogo.
  return createPortal(
    <Modal title="Vista previa de la pre-cuenta" onClose={onClose} wide
      footer={<>
        {!ios && <PaperSelect className="mr-auto" />}
        <button className="btn btn-secondary" onClick={onClose}>Cerrar</button>
        {ios && <button className="btn btn-secondary" onClick={() => printNode(<PreBill settings={settings} orders={orders} issuedAt={issuedAt} />)}>AirPrint</button>}
        {ios
          ? <a className={`btn btn-primary ${ready ? '' : 'pointer-events-none opacity-60'}`} href={href}
              onClick={(e) => {
                if (!ready) { e.preventDefault(); return }
                // jobId nuevo en cada toque: así se puede reimprimir la misma pre-cuenta.
                const next = thermalUrl(lines)
                e.currentTarget.href = next.url
                if (!next.complete) toast('Se envió sin logos: no se pudieron leer las imágenes de /images/brand/', 'error')
              }}>
              <Printer size={16} /> {ready ? 'Imprimir pre-cuenta' : 'Preparando…'}
            </a>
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
