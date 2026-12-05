import { useState } from 'react'
import { createPortal } from 'react-dom'
import { Printer } from 'lucide-react'
import { isIosDevice, printPreBillOnBrRawPrinter } from '../lib/rawPrinterIos'
import type { Order, RestaurantSettings } from '../lib/types'
import { PreBill } from './PreBill'
import { printNode } from './Print'
import { useToast } from './Toast'
import { Modal } from './ui'

/** Vista previa de la pre-cuenta, con impresión térmica (BR RawPrinter en iPad/iPhone) o del navegador. */
export function PreBillModal({ settings, orders, onClose }: { settings: RestaurantSettings; orders: Order[]; onClose: () => void }) {
  const toast = useToast()
  const [issuedAt] = useState(() => new Date())
  const ios = isIosDevice()
  const bill = <PreBill settings={settings} orders={orders} issuedAt={issuedAt} />

  async function printThermal() {
    const withLogos = await printPreBillOnBrRawPrinter(settings, orders, issuedAt)
    if (!withLogos) toast('Se envió sin logos: no se pudieron leer las imágenes de /images/brand/', 'error')
  }

  // Portal a <body>: la columna de cuentas es «sticky» y recortaría el diálogo.
  return createPortal(
    <Modal title="Vista previa de la pre-cuenta" onClose={onClose}
      footer={<>
        <button className="btn btn-secondary" onClick={onClose}>Cerrar</button>
        {ios && <button className="btn btn-secondary" onClick={() => printNode(bill)}>AirPrint</button>}
        <button className="btn btn-primary" onClick={() => (ios ? void printThermal() : printNode(bill))}><Printer size={16} /> Imprimir pre-cuenta</button>
      </>}>
      <div className="ticket-preview">{bill}</div>
    </Modal>,
    document.body,
  )
}
