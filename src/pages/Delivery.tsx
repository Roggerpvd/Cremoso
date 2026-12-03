import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Check, MapPin, MessageCircle, Phone, Wallet } from 'lucide-react'
import { ErrorBox, Loading } from '../components/ui'
import { useToast } from '../components/Toast'
import { useAuth } from '../auth/AuthProvider'
import type { useOrders } from '../hooks/useOrders'
import { useNow } from '../hooks/useNow'
import { useSettings } from '../lib/settings'
import { errorMessage } from '../lib/errors'
import { elapsedLabel, minutesSince, phonePretty, timeHM } from '../lib/util'
import type { Order, OrderStatus } from '../lib/types'

type ColKey = 'pending' | 'preparing' | 'ready'

const COLS: { key: ColKey; title: string; dot: string; empty: string }[] = [
  { key: 'pending', title: 'Pendientes', dot: 'bg-amber-500', empty: 'Sin pedidos pendientes' },
  { key: 'preparing', title: 'En preparación', dot: 'bg-sky-500', empty: 'No hay pedidos preparándose' },
  { key: 'ready', title: 'Listos para salir', dot: 'bg-emerald-500', empty: 'Nada listo todavía' },
]

export function DeliveryBoard({ ord }: { ord: ReturnType<typeof useOrders> }) {
  const { can } = useAuth()
  const { fmt, settings } = useSettings()
  const toast = useToast()
  const { orders, loading, error, reload, changeStatus } = ord
  const now = useNow(20000)

  const [busy, setBusy] = useState<Set<string>>(new Set())

  const mine = useMemo(
    () => orders.filter((o) => o.order_kind === 'delivery'),
    [orders],
  )

  const cols = useMemo(() => {
    const result: Record<ColKey, Order[]> = {
      pending: [],
      preparing: [],
      ready: [],
    }

    for (const order of mine) {
      if (
        order.status === 'pending' ||
        order.status === 'preparing' ||
        (order.status === 'ready' && !order.dispatched_at)
      ) {
        result[order.status as ColKey].push(order)
      }
    }

    return result
  }, [mine])

  // La preparación utiliza el permiso de cocina.
  const canPrepare = can('orders.kitchen')

  async function run(
    order: Order,
    status: OrderStatus,
    successMessage: string,
  ) {
    setBusy((current) => new Set(current).add(order.id))

    try {
      await changeStatus(order.id, status)
      toast(successMessage)
      await reload()
    } catch (error) {
      toast(errorMessage(error), 'error')
    } finally {
      setBusy((current) => {
        const next = new Set(current)
        next.delete(order.id)
        return next
      })
    }
  }

  return (
    <div className="p-3 sm:p-5">
      {!settings.delivery_enabled && (
        <p className="mb-3 border-l-2 border-red-700 bg-red-50 px-3 py-2 text-sm text-red-800">
          El delivery está desactivado en Ajustes: no se aceptan pedidos nuevos,
          pero los que ya están en curso se pueden terminar.
        </p>
      )}

      {loading ? (
        <Loading />
      ) : error ? (
        <ErrorBox text={error} onRetry={reload} />
      ) : (
        <div className="grid gap-4 md:grid-cols-3">
          {COLS.map((column) => (
            <section
              key={column.key}
              className="flex min-h-[30vh] flex-col"
              aria-label={column.title}
            >
              <h2 className="col-title flex items-center justify-between gap-2 border-b-2 border-slate-900 px-1 pb-2.5 pt-1 text-slate-900">
                <span className="flex items-center gap-2.5">
                  <span
                    className={`inline-flex h-3 w-3 shrink-0 rounded-full ${
                      cols[column.key].length
                        ? column.dot
                        : 'bg-slate-300'
                    }`}
                    aria-hidden
                  />
                  {column.title}
                </span>

                <span className="text-base font-semibold tabular-nums text-slate-600">
                  {cols[column.key].length}
                </span>
              </h2>

              <div className="stagger flex-1 space-y-3 overflow-y-auto pt-4">
                {cols[column.key].length === 0 && (
                  <p className="py-8 text-center text-slate-500">
                    {column.empty}
                  </p>
                )}

                {cols[column.key].map((order) => {
                  const paid = order.payment_status === 'paid'
                  const late = minutesSince(order.created_at, now) >= 45

                  const change = order.delivery_change_for
                    ? Math.max(
                        0,
                        Number(order.delivery_change_for) -
                          Number(order.total),
                      )
                    : 0

                  const maps =
                    `https://www.google.com/maps/search/?api=1&query=` +
                    encodeURIComponent(order.delivery_address ?? '')

                  const phone = (order.delivery_phone ?? '').replace(/\D/g, '')

                  const validPhone = phone.length >= 9

                  const waPhone = phone.startsWith('51')
                    ? phone
                    : `51${phone}`

                  const wa =
                    `https://wa.me/${waPhone}?text=` +
                    encodeURIComponent(
                      `Hola ${order.delivery_name ?? ''}, te contactamos por tu pedido #${order.order_number}.`,
                    )

                  return (
                    <article
                      key={order.id}
                      className={`enter rounded-lg border border-slate-200 bg-white p-3.5 ${
                        late ? 'ring-2 ring-red-400' : ''
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-xl font-extrabold leading-tight">
                            #{order.order_number} · {order.delivery_name}
                          </div>

                          <div className="text-xs text-slate-600">
                            {timeHM(order.created_at)} · hace{' '}
                            {elapsedLabel(order.created_at, now)}
                          </div>
                        </div>

                        <div className="text-right">
                          <div className="text-lg font-bold">
                            {fmt(Number(order.total))}
                          </div>

                          {paid ? (
                            <span className="badge bg-emerald-100 text-emerald-800">
                              Pagado
                            </span>
                          ) : (
                            <span className="badge bg-amber-100 text-amber-900">
                              Por cobrar
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="mt-2 space-y-1 text-sm">
                        <a
                          className="flex items-start gap-2 font-medium text-brand-700 underline-offset-2 hover:underline"
                          href={maps}
                          target="_blank"
                          rel="noreferrer"
                        >
                          <MapPin size={16} className="mt-0.5 shrink-0" />

                          <span>
                            {order.delivery_address}

                            {order.delivery_reference && (
                              <span className="block font-normal text-slate-700">
                                Ref.: {order.delivery_reference}
                              </span>
                            )}
                          </span>
                        </a>

                        <div className="grid grid-cols-2 gap-2 pt-1">
                          {validPhone ? (
                            <a
                              className="btn btn-secondary btn-sm !px-2"
                              href={`tel:${order.delivery_phone}`}
                            >
                              <Phone size={14} />
                              {phonePretty(order.delivery_phone)}
                            </a>
                          ) : (
                            <span className="btn btn-secondary btn-sm !px-2 opacity-50">
                              Sin teléfono
                            </span>
                          )}

                          {validPhone ? (
                            <a
                              className="btn btn-secondary btn-sm !px-2"
                              href={wa}
                              target="_blank"
                              rel="noreferrer"
                            >
                              <MessageCircle size={14} />
                              WhatsApp
                            </a>
                          ) : (
                            <span className="btn btn-secondary btn-sm !px-2 opacity-50">
                              WhatsApp
                            </span>
                          )}
                        </div>
                      </div>

                      <ul className="mt-2.5 border-t border-slate-100 pt-2 text-sm text-slate-800">
                        {order.order_items
                          .slice()
                          .sort((a, b) => a.line_no - b.line_no)
                          .map((item) => (
                            <li key={item.id}>
                              {item.quantity}× {item.product_name}

                              {item.notes && (
                                <span className="text-amber-800">
                                  {' '}
                                  ({item.notes})
                                </span>
                              )}
                            </li>
                          ))}

                        {Number(order.delivery_fee) > 0 && (
                          <li className="text-slate-600">
                            Envío {fmt(Number(order.delivery_fee))}
                          </li>
                        )}
                      </ul>

                      {order.customer_note && (
                        <p className="mt-1.5 rounded-lg bg-amber-50 px-2 py-1 text-xs text-amber-900">
                          {order.customer_note}
                        </p>
                      )}

                      {!paid && order.delivery_change_for && (
                        <p className="mt-1.5 text-sm font-medium text-slate-800">
                          Paga con {fmt(Number(order.delivery_change_for))} ·
                          lleva vuelto {fmt(change)}
                        </p>
                      )}

                      <div className="mt-3 space-y-2">
                        {canPrepare && column.key === 'pending' && (
                          <button
                            className="btn btn-primary w-full"
                            disabled={busy.has(order.id)}
                            onClick={() =>
                              run(
                                order,
                                'preparing',
                                `Delivery #${order.order_number}: preparación iniciada`,
                              )
                            }
                          >
                            Iniciar preparación
                          </button>
                        )}

                        {canPrepare && column.key === 'preparing' && (
                          <button
                            className="btn btn-primary w-full"
                            disabled={busy.has(order.id)}
                            onClick={() =>
                              run(
                                order,
                                'ready',
                                `Delivery #${order.order_number} listo para salir`,
                              )
                            }
                          >
                            <Check size={16} />
                            Marcar como listo
                          </button>
                        )}

                        {column.key === 'ready' && (
                          <p className="text-center text-sm font-medium text-emerald-800">
                            Listo para salir · continúa en Caja
                          </p>
                        )}

                        {!paid && can('payments.register') && (
                          <Link
                            className="btn btn-secondary w-full"
                            to="/caja?tab=cuentas"
                          >
                            <Wallet size={16} />
                            Cobrar en Caja
                          </Link>
                        )}
                      </div>
                    </article>
                  )
                })}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  )
}