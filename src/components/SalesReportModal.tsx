import { useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { Printer } from 'lucide-react'
import { isIosDevice, thermalUrl } from '../lib/rawPrinterIos'
import { buildSalesReportDoc } from '../lib/receiptDoc'
import type { RestaurantSettings, SalesReport } from '../lib/types'
import { ReceiptView } from './Ticket'
import { PaperSelect, printNode } from './Print'
import { Modal } from './ui'

/**
 * Vista previa e impresión del reporte final de ventas en la boletera (rollo térmico de 80 mm).
 * iPad/iPhone: «Imprimir reporte» es un enlace real a BR RawPrinter (iOS solo lo abre dentro del toque).
 * PC/Android: abre el diálogo de impresión del navegador con el rollo de 80 mm.
 */
export function SalesReportModal({ settings, data, from, to, onClose }: {
  settings: RestaurantSettings; data: SalesReport; from: string; to: string; onClose: () => void
}) {
  const ios = isIosDevice()
  const [printedAt] = useState(() => new Date())
  const [detail, setDetail] = useState(true)
  const lines = useMemo(() => buildSalesReportDoc(settings, data, from, to, printedAt, { detail }), [settings, data, from, to, printedAt, detail])
  const href = useMemo(() => (ios ? thermalUrl(lines).url : '#'), [ios, lines])
  const preview = () => printNode(<ReceiptView lines={lines} />)

  return createPortal(
    <Modal title="Reporte final de ventas" onClose={onClose} wide
      footer={<>
        {!ios && <PaperSelect className="mr-auto" />}
        <button className="btn btn-secondary" onClick={onClose}>Cerrar</button>
        {ios && <button className="btn btn-secondary" onClick={preview}>AirPrint</button>}
        {ios
          ? <a className="btn btn-primary" href={href}
              onClick={(e) => { e.currentTarget.href = thermalUrl(lines).url /* jobId nuevo: permite reimprimir */ }}>
              <Printer size={16} /> Imprimir reporte
            </a>
          : <button className="btn btn-primary" onClick={preview}><Printer size={16} /> Imprimir reporte</button>}
      </>}>
      <label className="mb-3 flex items-center gap-2 text-sm">
        <input type="checkbox" checked={detail} onChange={(e) => setDetail(e.target.checked)} />
        Incluir el detalle de cada producto dentro de su categoría
      </label>
      {ios && <p className="mb-3 text-xs text-slate-600">Se abrirá BR RawPrinter y enviará el reporte a la impresora predeterminada (ADV-801 1N). Si no se abre, instala BR RawPrinter y vuelve a tocar.</p>}
      <div className="ticket-preview"><ReceiptView lines={lines} /></div>
    </Modal>,
    document.body,
  )
}
