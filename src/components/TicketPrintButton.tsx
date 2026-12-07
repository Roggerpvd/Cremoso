import { useEffect, useMemo, useState } from 'react'
import { Printer } from 'lucide-react'
import { isIosDevice, logosReady, preloadLogos, thermalUrl } from '../lib/rawPrinterIos'
import { buildTicketDoc } from '../lib/receiptDoc'
import type { PaidGroup, Receipt, RestaurantSettings } from '../lib/types'
import { Ticket } from './Ticket'
import { printNode } from './Print'
import { useToast } from './Toast'

/** Botón único para imprimir tickets. En iOS prepara los logos antes del toque
 *  y abre BR RawPrinter de forma síncrona desde el enlace, como exige Safari.
 */
export function TicketPrintButton({ settings, group, receipt, className, label = 'Ticket' }: {
  settings: RestaurantSettings
  group: PaidGroup
  receipt?: Receipt | null
  className: string
  label?: string
}) {
  const ios = isIosDevice()
  const toast = useToast()
  const [ready, setReady] = useState(() => !ios || logosReady())
  const payment = useMemo(() => ({
    method: group.method,
    reference: group.reference,
    paid_at: group.paid_at,
  }), [group.method, group.reference, group.paid_at])
  const lines = useMemo(
    () => buildTicketDoc(settings, group.orders, payment, receipt?.sunat_ref ?? null),
    [settings, group.orders, payment, receipt?.sunat_ref],
  )
  const href = useMemo(() => (ios && ready ? thermalUrl(lines).url : '#'), [ios, ready, lines])

  useEffect(() => {
    if (!ios || ready) return
    let alive = true
    preloadLogos()
      .then(() => { if (alive) setReady(true) })
      .catch((error) => {
        console.error('No se pudieron preparar los logos del ticket', error)
        if (alive) toast('No se pudieron cargar los logos. Verifica las imágenes de /images/brand/ y vuelve a intentar.', 'error')
      })
    return () => { alive = false }
  }, [ios, ready, toast])

  if (!ios) {
    return (
      <button type="button" className={className} onClick={() => printNode(
        <Ticket settings={settings} orders={group.orders} payment={payment} boletaRef={receipt?.sunat_ref ?? null} />,
      )}>
        <Printer size={16} /> {label}
      </button>
    )
  }

  return (
    <a
      className={`${className}${ready ? '' : ' pointer-events-none opacity-60'}`}
      href={href}
      aria-disabled={!ready}
      onClick={(event) => {
        if (!ready) {
          event.preventDefault()
          toast('Preparando los logos del ticket. Espera unos segundos y vuelve a tocar.', 'info')
          return
        }
        // Crear un jobId nuevo en el mismo toque del usuario: iOS permite abrir BR RawPrinter.
        const next = thermalUrl(lines)
        event.currentTarget.href = next.url
        if (!next.complete) toast('El ticket se envió sin todos los logos. Verifica las imágenes de /images/brand/.', 'error')
      }}
    >
      <Printer size={16} /> {label}
    </a>
  )
}
