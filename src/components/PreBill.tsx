import { APP_NAME } from '../lib/brand'
import { buildPreBill, dateTimeIn } from '../lib/prebill'
import type { Order, RestaurantSettings } from '../lib/types'
import { money, phonePretty } from '../lib/util'
import { PhysixFooter, TicketLogo } from './TicketBrand'

/** Pre-cuenta: lo que el cliente revisa ANTES de pagar. Formato distinto al del ticket final. */
export function PreBill({ settings: s, orders, issuedAt }: { settings: RestaurantSettings; orders: Order[]; issuedAt: Date }) {
  const b = buildPreBill(orders)
  const fmt = (n: number) => money(n, s.currency_symbol)
  const pct = Math.round(Number(s.tax_rate) * 10000) / 100
  return (
    <div className="ticket prebill">
      <TicketLogo />
      <h1>{s.name || APP_NAME}</h1>
      <div className="prebill-title">PRE-CUENTA</div>
      <div className="c"><b>NO ES COMPROBANTE DE PAGO</b></div>
      <hr />
      <div className="big c">{b.place}</div>
      <div className="c">{dateTimeIn(s.timezone, issuedAt)} · Pedidos {b.orderNumbers}</div>
      {b.deliveries.map((o) => (
        <div key={o.id} className="note">
          <div><b>{o.delivery_name}</b>{o.delivery_phone ? ` · Tel. ${phonePretty(o.delivery_phone)}` : ''}</div>
          <div>{o.delivery_address}</div>
          {o.delivery_reference && <div>Ref.: {o.delivery_reference}</div>}
          {o.delivery_change_for ? <div>Paga con {fmt(Number(o.delivery_change_for))} · vuelto {fmt(Math.max(0, Number(o.delivery_change_for) - Number(o.total)))}</div> : null}
        </div>
      ))}
      <hr />
      <table className="tbl-fixed items">
        <thead><tr><th className="qty">Cant.</th><th>Descripción</th><th className="r amt">Importe</th></tr></thead>
        <tbody>
          {b.lines.map((l, i) => (
            <tr key={i}>
              <td className="qty">{l.quantity}</td>
              <td>
                {l.name}
                {l.quantity > 1 && <div className="sub">{fmt(l.unitPrice)} c/u</div>}
                {l.notes && <div className="sub">• {l.notes}</div>}
              </td>
              <td className="r nw">{fmt(l.amount)}</td>
            </tr>
          ))}
          {b.deliveryFee > 0 && <tr><td className="qty">1</td><td>Envío (delivery)</td><td className="r nw">{fmt(b.deliveryFee)}</td></tr>}
        </tbody>
      </table>
      <hr />
      <table><tbody>
        <tr><td>Subtotal</td><td className="r">{fmt(b.subtotal)}</td></tr>
        {b.discount > 0 && <tr><td>Descuentos</td><td className="r">- {fmt(b.discount)}</td></tr>}
        {b.adjustment !== 0 && <tr><td>{b.adjustment < 0 ? 'Descuento adicional' : 'Ajuste'}</td><td className="r">{b.adjustment < 0 ? '- ' : '+ '}{fmt(Math.abs(b.adjustment))}</td></tr>}
        {pct > 0 && <tr><td>{s.prices_include_tax ? `Incluye IGV ${pct}%` : `IGV ${pct}%`}</td><td className="r">{fmt(b.tax)}</td></tr>}
      </tbody></table>
      <div className="prebill-total"><span>TOTAL A PAGAR</span><span>{fmt(b.total)}</span></div>
      <div className="fill">Nombre: <span /></div>
      <div className="fill">DNI: <span /></div>
      <div className="c" style={{ marginTop: 8 }}>Revise su consumo y solicite su comprobante al pagar en caja.</div>
      <hr />
      <PhysixFooter />
    </div>
  )
}
