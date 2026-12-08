import { useMemo } from 'react'
import { Printer } from 'lucide-react'
import { isIosDevice } from '../lib/rawPrinterIos'
import { buildTicketDoc } from '../lib/receiptDoc'
import type { PaidGroup, Receipt, RestaurantSettings } from '../lib/types'
import { Ticket } from './Ticket'
import { printNode } from './Print'
import { ThermalPrintLink } from './ThermalPrintLink'

/** Botón único para imprimir tickets.
 *  · iPad/iPhone: abre BR RawPrinter con el ticket (ESC/POS, con los dos logos) dentro del mismo toque.
 *  · PC/Android: diálogo de impresión del navegador.
 */
export function TicketPrintButton({ settings, group, receipt, className, label = 'Ticket' }: {
  settings: RestaurantSettings
  group: PaidGroup
  receipt?: Receipt | null
  className: string
  label?: string
}) {
  const ios = isIosDevice()
  const payment = useMemo(() => ({
    method: group.method,
    reference: group.reference,
    paid_at: group.paid_at,
  }), [group.method, group.reference, group.paid_at])
  const boletaRef = receipt?.sunat_ref ?? null

  if (!ios) {
    return (
      <button type="button" className={className} onClick={() => printNode(
        <Ticket settings={settings} orders={group.orders} payment={payment} boletaRef={boletaRef} />,
      )}>
        <Printer size={16} /> {label}
      </button>
    )
  }

  return (
    <ThermalPrintLink className={className} build={() => buildTicketDoc(settings, group.orders, payment, boletaRef)}>
      <Printer size={16} /> {label}
    </ThermalPrintLink>
  )
}
