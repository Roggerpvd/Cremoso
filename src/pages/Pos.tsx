                    </label>

                    <input
                      id={`driver-${order.id}`}
                      className="input"
                      maxLength={60}
                      placeholder="Ej. Juan Pérez"
                      value={
                        drivers[order.id] ??
                        order.driver_name ??
                        ''
                      }
                      onChange={(event) =>
                        setDrivers((current) => ({
                          ...current,
                          [order.id]: event.target.value,
                        }))
                      }
                    />
                  </div>

                  {can('orders.delivery') && (
                    <button
                      className="btn btn-primary w-full"
                      disabled={busy.has(order.id)}
                      onClick={() => void act(order, 'dispatch')}
                    >
                      <Truck size={16} />

                      {busy.has(order.id)
                        ? 'Guardando…'
                        : 'Marcar como enviado'}
                    </button>
                  )}
                </div>
              ) : (
                <div className="mt-2 space-y-2">
                  <p className="text-sm font-medium text-sky-900">
                    En camino
                    {order.driver_name
                      ? ` con ${order.driver_name}`
                      : ''}

                    {' · salió '}

                    {new Date(
                      order.dispatched_at!,
                    ).toLocaleTimeString('es-PE', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </p>

                  {can('orders.delivery') && (
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        className="btn btn-secondary btn-sm"
                        disabled={busy.has(order.id)}
                        onClick={() => void act(order, 'undo')}
                      >
                        Anular salida
                      </button>

                      <button
                        className="btn btn-primary btn-sm"
                        disabled={busy.has(order.id)}
                        onClick={() => void act(order, 'deliver')}
                      >
                        <Check size={15} />
                        Entregado
                      </button>
                    </div>
                  )}
                </div>
              )}
            </article>
          )
        })}
      </div>
    </section>
  )
}


/* ------------------------------------------------------------------ */
/** Pedidos hechos por el cliente desde el QR: no llegan a cocina hasta que Caja los acepta. */
function AwaitingPanel({ orders, reload }: { orders: Order[]; reload: () => void }) {
  const { fmt } = useSettings()
  const toast = useToast()
  const [busy, setBusy] = useState<Set<string>>(new Set())
  async function act(o: Order, kind: 'ok' | 'no') {
    if (kind === 'no' && !window.confirm(`¿Rechazar el pedido #${o.order_number} de ${tableLabel(o.tables)}? No llegará a cocina.`)) return
    setBusy((b) => new Set(b).add(o.id))
    try {
      if (kind === 'ok') await api.confirmQrOrder(o.id); else await api.rejectQrOrder(o.id)
      toast(kind === 'ok' ? `Pedido #${o.order_number} enviado a cocina` : `Pedido #${o.order_number} rechazado`)
      reload()
    } catch (e) { toast(errorMessage(e), 'error') }
    finally { setBusy((b) => { const n = new Set(b); n.delete(o.id); return n }) }
  }
  return (
    <section className="border-b border-amber-300 bg-amber-50 p-4" aria-label="Pedidos del QR por confirmar">
      <h2 className="flex items-center gap-2 text-base font-semibold">
        <span className="relative flex h-2.5 w-2.5"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-amber-400 opacity-60" /><span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-amber-500" /></span>
        Por confirmar ({orders.length})
      </h2>
      <p className="text-xs text-slate-600">Pedidos hechos desde el celular de un cliente. Confirma solo si hay alguien en esa mesa: recién ahí llegan a cocina.</p>
      <ul className="stagger mt-3 grid gap-3">
        {orders.map((o) => (
          <li key={o.id} className="rounded-lg border border-slate-200/80 bg-panel p-3">
            <div className="flex items-start justify-between gap-2">
              <div><div className="font-bold">#{o.order_number} · {tableLabel(o.tables)}</div><div className="text-xs text-slate-600">{new Date(o.created_at).toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' })}</div></div>
              <div className="font-semibold">{fmt(o.total)}</div>
            </div>
            <ul className="mt-2 text-sm text-slate-600">
              {o.order_items.slice().sort((a, b) => a.line_no - b.line_no).map((it) => <li key={it.id}>{it.quantity}× {it.product_name}{it.notes && <span className="text-amber-700"> ({it.notes})</span>}</li>)}
            </ul>
            {o.customer_note && <p className="mt-1 rounded bg-amber-50 px-2 py-1 text-xs text-amber-900">{o.customer_note}</p>}
            <div className="mt-3 flex gap-2">
              <button className="btn btn-primary btn-sm flex-1" disabled={busy.has(o.id)} onClick={() => act(o, 'ok')}>Aceptar</button>
              <button className="btn btn-secondary btn-sm" disabled={busy.has(o.id)} onClick={() => act(o, 'no')}>Rechazar</button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}
