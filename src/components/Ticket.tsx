import { useMemo } from 'react'
import { PHYSIX_LOGO, TICKET_LOGO } from '../lib/brand'
import { buildPreBillDoc, buildTicketDoc, type Line, type TicketPayment } from '../lib/receiptDoc'
import type { Order, RestaurantSettings } from '../lib/types'

export type { TicketPayment }

const LOGOS = { shop: TICKET_LOGO, physix: PHYSIX_LOGO } as const

/** Dibuja las líneas del recibo tal como saldrán en el rollo de 80 mm (mismo corte de líneas que la térmica). */
export function ReceiptView({ lines, className = '' }: { lines: Line[]; className?: string }) {
  return (
    <div className={`ticket receipt ${className}`}>
      {lines.map((l, i) => {
        if (l.k === 'logo') {
          const logo = LOGOS[l.which]
          return <img key={i} className="rc-logo" src={logo.src} alt="" style={{ width: `${logo.widthMm}mm` }} />
        }
        if (l.k === 'gap') return <div key={i} className="rl rl-gap" />
        const [a, b] = l.bold ?? [0, 0]
        const inner = b > a
          ? <>{l.text.slice(0, a)}<b>{l.text.slice(a, b)}</b>{l.text.slice(b)}</>
          : l.text
        return <div key={i} className={`rl rl-${l.style}${l.align === 'c' ? ' rl-c' : ''}`}><span>{inner}</span></div>
      })}
    </div>
  )
}

/** Ticket final de un cobro. */
export function Ticket({ settings, orders, payment, boletaRef }: {
  settings: RestaurantSettings; orders: Order[]; payment?: TicketPayment | null; boletaRef?: string | null
}) {
  const lines = useMemo(() => buildTicketDoc(settings, orders, payment, boletaRef), [settings, orders, payment, boletaRef])
  return <ReceiptView lines={lines} />
}

/** Pre-cuenta: mismo formato que el ticket, para revisar antes de pagar. */
export function PreBill({ settings, orders, issuedAt }: { settings: RestaurantSettings; orders: Order[]; issuedAt: Date }) {
  const lines = useMemo(() => buildPreBillDoc(settings, orders, issuedAt), [settings, orders, issuedAt])
  return <ReceiptView lines={lines} />
}
