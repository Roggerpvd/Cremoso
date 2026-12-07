import { PHYSIX_LOGO, TICKET_LOGO } from '../lib/brand'
import type { Line } from '../lib/receiptDoc'

const LOGOS = { shop: TICKET_LOGO, physix: PHYSIX_LOGO } as const

/** Renderiza las líneas del recibo para la vista previa y la impresión térmica. */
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
