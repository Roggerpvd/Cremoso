import type { CSSProperties } from 'react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import { CheckCircle2, Minus, Plus, ShoppingBag, StickyNote, X } from 'lucide-react'
import { Loading, Spinner } from '../../components/ui'
import { PhotoViewer, type Photo } from '../../components/PhotoViewer'
import { api } from '../../lib/api'
import { supabase } from '../../lib/supabase'
import { errorCode, errorMessage } from '../../lib/errors'
import { useProductPhotos } from '../../lib/productPhotos'
import { SugarDialog } from '../../components/SugarChoice'
import { asksSugar, joinSugar, lineKey, type Sugar } from '../../lib/sugar'
import { money, uuid } from '../../lib/util'
import type { Category, MenuProduct, OrderStatus, PublicOrder, TableInfo } from '../../lib/types'

interface StoredCart { lines: { id: string; q: number; n: string }[]; note: string; rid: string }

const CUSTOMER_STATUS: Record<OrderStatus, { text: string; cls: string }> = {
  pending: { text: 'Recibido · esperando a cocina', cls: 'bg-amber-100 text-amber-800' },
  preparing: { text: 'En preparación', cls: 'bg-sky-100 text-sky-800' },
  ready: { text: '¡Listo! Ya sale a tu mesa', cls: 'bg-emerald-100 text-emerald-800' },
  delivered: { text: 'Entregado · ¡buen provecho!', cls: 'bg-slate-200 text-slate-700' },
  cancelled: { text: 'Cancelado', cls: 'bg-red-100 text-red-700' },
}

const AWAITING = { text: 'Esperando que el personal lo confirme', cls: 'bg-amber-100 text-amber-800' }

// El token del QR vive solo en ESTA pestaña (sessionStorage): se quita de la dirección para que no quede en el historial,
// en marcadores ni en accesos directos. Para volver a pedir hay que escanear el QR de nuevo.
const ss = {
  get: (k: string) => { try { return sessionStorage.getItem(k) } catch { return null } },
  set: (k: string, v: string) => { try { sessionStorage.setItem(k, v) } catch { /* modo privado */ } },
  del: (k: string) => { try { sessionStorage.removeItem(k) } catch { /* nada */ } },
}
const SCAN_MSG = 'Escanea el código QR de tu mesa con la cámara del celular para ver la carta y pedir.'

export default function QrMenu({ readOnly = false }: { readOnly?: boolean }) {
  const { token: urlToken } = useParams()
  const photoOf = useProductPhotos()
  const [zoom, setZoom] = useState<Photo | null>(null)
  const [token] = useState(() => (readOnly ? '' : urlToken || ss.get('qr:token') || ''))
  const session = useRef<string | null>(readOnly ? null : ss.get('qr:session'))
  const [ended, setEnded] = useState(false)   // sesión vencida o cerrada: hay que escanear de nuevo
  const [info, setInfo] = useState<TableInfo | null>(null)
  const [fatal, setFatal] = useState('')
  const [cats, setCats] = useState<Category[]>([])
  const [prods, setProds] = useState<MenuProduct[]>([])
  const [loading, setLoading] = useState(true)
  const [cat, setCat] = useState('all')
  const [view, setView] = useState<'menu' | 'orders'>('menu')
  const [sheet, setSheet] = useState(false)
  const [orders, setOrders] = useState<PublicOrder[]>([])
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [justSent, setJustSent] = useState<{ n: number; awaiting: boolean } | null>(null)

  const storeKey = `cart:${token || 'carta'}`
  const [cart, setCartState] = useState<Record<string, { q: number; n: string }>>({})
  const [note, setNoteState] = useState('')
  const rid = useRef(uuid())

  // Carrito persistente (si recarga la página no pierde lo elegido)
  useEffect(() => {
    try {
      const s: StoredCart | null = JSON.parse(ss.get(storeKey) ?? 'null')
      if (s) { setCartState(Object.fromEntries(s.lines.map((l) => [l.id, { q: l.q, n: l.n }]))); setNoteState(s.note); rid.current = s.rid }
    } catch { /* ignorar */ }
  }, [storeKey])
  const persist = useCallback((c: typeof cart, n: string) => {
    try { sessionStorage.setItem(storeKey, JSON.stringify({ lines: Object.entries(c).map(([id, v]) => ({ id, q: v.q, n: v.n })), note: n, rid: rid.current } satisfies StoredCart)) } catch { /* modo privado */ }
  }, [storeKey])
  // Cualquier cambio de contenido genera una clave nueva; reintentar SIN cambios reutiliza la misma (anti-duplicados)
  const setCart = (fn: (c: typeof cart) => typeof cart) => setCartState((c) => { const n = fn(c); rid.current = uuid(); persist(n, note); return n })
  const setNote = (v: string) => { rid.current = uuid(); setNoteState(v); persist(cart, v) }

  const loadMenu = useCallback(async () => {
    const [c, p] = await Promise.all([
      supabase.from('categories').select('*').eq('is_active', true).order('sort_order').order('name'),
      supabase.from('menu_products').select('*').order('sort_order').order('name'),
    ])
    if (!c.error) setCats(c.data as Category[])
    if (!p.error) setProds((p.data as MenuProduct[]).map((x) => ({ ...x, price: Number(x.price), final_price: Number(x.final_price) })))
  }, [])

  // Sesión vencida o cerrada (por tiempo, por pago de la cuenta o porque se cambió el QR): se olvida todo y se pide escanear
  const endSession = useCallback(() => {
    ss.del('qr:token'); ss.del('qr:session'); ss.del(`cart:${token}`)
    session.current = null
    setEnded(true)
  }, [token])
  const loadOrders = useCallback(async () => {
    try { setOrders(await api.tableOrders(token, session.current)) }
    catch (e) { if (['SESSION_EXPIRED', 'SESSION_REQUIRED', 'INVALID_TABLE'].includes(errorCode(e) ?? '')) endSession() /* otros errores: se reintenta */ }
  }, [token, endSession])

  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        if (readOnly) {
          const p = await api.publicInfo()
          if (!alive) return
          setInfo({ number: 0, name: null, restaurant: p.restaurant, currency: p.currency, qr_enabled: false, session_id: null, requires_confirmation: false, delivery_enabled: p.delivery_enabled, delivery_whatsapp: p.delivery_whatsapp, delivery_fee: Number(p.delivery_fee), delivery_min_order: Number(p.delivery_min_order) })
          document.title = `${p.restaurant} · Carta`
          await loadMenu()
        } else if (!token) {
          setFatal(SCAN_MSG)
        } else {
          const t = await api.openTableSession(token, session.current)
          if (!alive) return
          session.current = t.session_id
          ss.set('qr:token', token)
          if (t.session_id) ss.set('qr:session', t.session_id); else ss.del('qr:session')
          if (urlToken) window.history.replaceState(null, '', '/m')   // el token ya no queda en la dirección
          setInfo(t)
          document.title = `${t.restaurant} · Mesa ${t.number}`
          await Promise.all([loadMenu(), loadOrders()])
        }
      } catch (e) {
        if (alive) setFatal(errorCode(e) === 'INVALID_TABLE' ? 'Este código QR no es válido o la mesa está desactivada. Pide ayuda al personal.' : errorMessage(e))
      }
      if (alive) setLoading(false)
    })()
    return () => { alive = false }
  }, [token, urlToken, readOnly, loadMenu, loadOrders])

  // Estas páginas no deben indexarse ni instalarse como app (la app instalable es solo para el personal)
  useEffect(() => {
    const m = document.createElement('meta'); m.name = 'robots'; m.content = 'noindex,nofollow'
    document.head.appendChild(m)
    return () => { m.remove() }
  }, [])

  // Estado de los pedidos: sondeo ligero cada 15 s solo con la pestaña visible (no consume conexiones Realtime)
  useEffect(() => {
    if (view !== 'orders') return
    void loadOrders()
    const t = setInterval(() => { if (!document.hidden) void loadOrders() }, 15000)
    return () => clearInterval(t)
  }, [view, loadOrders])

  const money_ = (n: number) => money(n, info?.currency ?? 'S/')
  const byId = useMemo(() => new Map(prods.map((p) => [p.id, p])), [prods])
  // Cada línea del carrito se identifica por producto + azúcar («id|Sin azúcar»)
  const lines = useMemo(() => Object.entries(cart).flatMap(([key, v]) => {
    const [id, sugar = null] = key.split('|') as [string, Sugar?]
    const p = byId.get(id)
    return p ? [{ key, p, sugar, q: v.q, n: v.n }] : []
  }), [cart, byId])
  const unasked = lines.some((l) => !l.sugar && asksSugar(cats, l.p.category_id)) // carrito guardado de antes
  const [asking, setAsking] = useState<MenuProduct | null>(null)
  const count = lines.reduce((s, l) => s + l.q, 0)
  const total = lines.reduce((s, l) => s + l.q * l.p.final_price, 0)
  const bad = lines.filter((l) => !l.p.is_available)
  // Carta pública (/menu): si el local configuró su WhatsApp, el cliente arma el pedido y lo envía por WhatsApp (no entra al sistema hasta que Caja lo registre)
  const viaWa = readOnly && !!info?.delivery_enabled && !!info?.delivery_whatsapp
  const [wa, setWa] = useState({ name: '', address: '', reference: '' })
  const canOrder = viaWa || (!readOnly && !ended && (info?.qr_enabled ?? false))
  const shown = prods.filter((p) => cat === 'all' || p.category_id === cat)

  const setQty = (id: string, d: number) => setCart((c) => {
    const cur = c[id]?.q ?? 0
    const nq = Math.max(0, Math.min(99, cur + d))
    const n = { ...c }
    if (nq === 0) delete n[id]; else n[id] = { q: nq, n: c[id]?.n ?? '' }
    return n
  })
  const setLineNote = (id: string, v: string) => setCart((c) => (c[id] ? { ...c, [id]: { ...c[id], n: v.slice(0, 185) } } : c))

  function sendWhatsApp() {
    if (!info || !lines.length || bad.length || unasked) return
    const name = wa.name.trim(), address = wa.address.trim()
    if (name.length < 2) return setError('Escribe tu nombre.')
    if (address.length < 5) return setError('Escribe la dirección de entrega.')
    const min = Number(info.delivery_min_order ?? 0)
    if (min > 0 && total < min) return setError(`El pedido mínimo para delivery es ${money_(min)}.`)
    const fee = Number(info.delivery_fee ?? 0)
    const text = [
      `Hola ${info.restaurant}, quiero hacer un pedido a domicilio:`, '',
      ...lines.map((l) => `• ${l.q}× ${l.p.name}${joinSugar(l.sugar, l.n) ? ` (${joinSugar(l.sugar, l.n)})` : ''} — ${money_(l.q * l.p.final_price)}`), '',
      `Consumo: ${money_(total)}`,
      ...(fee > 0 ? [`Envío (referencial): ${money_(fee)}`, `Total aprox.: ${money_(total + fee)}`] : []),
      '', `Nombre: ${name}`, `Dirección: ${address}`,
      ...(wa.reference.trim() ? [`Referencia: ${wa.reference.trim()}`] : []),
      ...(note.trim() ? [`Nota: ${note.trim()}`] : []),
    ].join('\n')
    window.open(`https://wa.me/${info.delivery_whatsapp}?text=${encodeURIComponent(text)}`, '_blank', 'noopener')
    setError('')
  }

  async function send() {
    if (!lines.length || bad.length || unasked) return
    setSending(true); setError('')
    try {
      const r = await api.createQrOrder(token, session.current, lines.map((l) => ({ product_id: l.p.id, quantity: l.q, notes: joinSugar(l.sugar, l.n) || undefined })), rid.current, note.trim() || undefined)
      setCartState({}); setNoteState(''); rid.current = uuid()
      ss.del(storeKey)
      setSheet(false); setJustSent({ n: r.order_number, awaiting: r.awaiting_confirmation }); setView('orders'); void loadOrders()
    } catch (e) {
      if (errorCode(e) === 'PRODUCT_UNAVAILABLE') void loadMenu()
      if (['SESSION_EXPIRED', 'SESSION_REQUIRED'].includes(errorCode(e) ?? '')) { setSheet(false); endSession(); return }
      setError(errorMessage(e)) // el carrito se conserva; reintentar es seguro
    } finally { setSending(false) }
  }

  if (loading) return <Loading />
  if (ended) return (
    <div className="relative flex min-h-screen flex-col items-center justify-center gap-4 p-6 text-center text-slate-600">
      <p className="max-w-sm">Tu sesión terminó (por tiempo o porque se pagó la cuenta). Escanea de nuevo el código QR de tu mesa para seguir pidiendo.</p>
      <a href="/menu" className="btn btn-secondary">Ver solo la carta</a>
    </div>
  )
  if (fatal || !info) return (
    <div className="relative flex min-h-screen flex-col items-center justify-center gap-4 p-6 text-center text-slate-600">
      <p className="max-w-sm">{fatal || 'No se pudo cargar la carta.'}</p>
      {!readOnly && <a href="/menu" className="btn btn-secondary">Ver solo la carta</a>}
    </div>
  )

  const myTotal = orders.filter((o) => o.status !== 'cancelled').reduce((s, o) => s + o.total, 0)

  return (
    <div className="mx-auto min-h-screen max-w-2xl bg-paper pb-28">
      <header className="holiday-menu-header">
        <div className="holiday-lights" aria-hidden="true">
          {Array.from({ length: 13 }, (_, i) => <span key={i} className={`holiday-bulb bulb-${i % 5}`} />)}
        </div>
        {/* Portada: nombre del local, árbol navideño y número de mesa */}
        <div className="relative overflow-hidden px-5 pb-7 pt-11">
          <img
            src="/images/brand/logonormal.jpg"
            alt=""
            aria-hidden="true"
            className="pointer-events-none absolute -right-8 -top-8 w-36 opacity-100 sm:-right-6 sm:-top-6 sm:w-48"
          />
          <div className="relative pr-14 sm:pr-0">
            <div className="reveal flex items-center gap-2.5 text-slate-700" style={{ '--d': '0ms' } as CSSProperties}>
              <svg className="holiday-tree" viewBox="0 0 28 36" aria-label="Árbol de Navidad" role="img">
                <path d="M14 2 6.5 13h4L4 22h7l-4 8h14l-7-8h7l-6.5-9h4L14 2Z" fill="#1f7a50" />
                <path d="M12 30h4v5h-4z" fill="#8b5a36" />
                <path d="m14 1 1.1 2.1 2.3.3-1.7 1.6.4 2.3L14 6.2l-2.1 1.1.4-2.3-1.7-1.6 2.3-.3L14 1Z" fill="#d6a84b" />
                <circle cx="10" cy="16" r="1.15" fill="#f5d36a" /><circle cx="17" cy="21" r="1.15" fill="#e9f1df" />
                <circle cx="13" cy="26" r="1.15" fill="#d86b62" />
              </svg>
              <span className="text-xs font-semibold uppercase tracking-[0.2em]">{readOnly ? 'La carta' : `Mesa ${info.number}`}</span>
            </div>
            <h1 className="reveal mt-5 max-w-[14ch] break-words text-[2.6rem] font-bold leading-[1] tracking-[-0.035em] text-slate-900 sm:text-[3.3rem]" style={{ '--d': '80ms' } as CSSProperties}>{info.restaurant}</h1>
            <p className="reveal mt-4 max-w-[21rem] text-slate-600" style={{ '--d': '160ms' } as CSSProperties}>
              {readOnly ? 'La carta de la casa.' : 'Elige lo que quieras, pídelo desde tu mesa y sigue tu pedido aquí.'}
            </p>
          </div>
        </div>

        <nav className="sticky top-0 z-20 border-y border-slate-200 bg-paper" aria-label="Carta">
          {!readOnly && (
            <div className="flex px-2">
              {([['menu', 'Carta'], ['orders', `Mis pedidos${orders.length ? ` (${orders.length})` : ''}`]] as const).map(([k, l]) => (
                <button key={k} onClick={() => setView(k)} aria-current={view === k ? 'page' : undefined}
                  className={`-mb-px border-b-2 px-4 py-3 text-sm font-semibold transition-colors ${view === k ? 'border-brand-600 text-slate-900' : 'border-transparent text-slate-600 hover:text-slate-900'}`}>{l}</button>
              ))}
            </div>
          )}
          {view === 'menu' && (
            <div className={`flex gap-5 overflow-x-auto px-5 ${readOnly ? '' : 'border-t border-slate-200'}`}>
              {[{ id: 'all', name: 'Todo' }, ...cats].map((c) => (
                <button key={c.id} onClick={() => setCat(c.id as typeof cat)}
                  className={`-mb-px shrink-0 border-b-2 py-3 text-sm font-medium transition-colors ${cat === c.id ? 'border-brand-600 text-slate-900' : 'border-transparent text-slate-600 hover:text-slate-900'}`}>{c.name}</button>
              ))}
            </div>
          )}
        </nav>
      </header>

      {view === 'menu' ? (
        <main>
          {!canOrder && <p className="m-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{readOnly ? 'Esta es la carta para ver. Para pedir, escanea el código QR de tu mesa o pídelo al personal.' : 'Los pedidos desde el celular están desactivados por ahora. Puedes ver la carta y pedirlo al personal.'}</p>}
          {shown.length === 0 && <p className="p-10 text-center text-sm text-slate-500">No hay productos en esta categoría.</p>}
          <ul className="stagger divide-y divide-slate-200 px-5">
            {shown.map((p) => {
              const img = photoOf(p.name, p.image_path).src
              const withSugar = asksSugar(cats, p.category_id)
              const qty = lines.reduce((s, l) => (l.p.id === p.id ? s + l.q : s), 0)
              return (
                <li key={p.id} className={`flex gap-4 py-5 ${p.is_available ? '' : 'grayscale'}`}>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline gap-2">
                      <h3 className={`text-[1.2rem] font-semibold leading-tight tracking-[-0.01em] ${p.is_available ? '' : 'line-through decoration-slate-400'}`}>{p.name}</h3>
                      <span aria-hidden="true" className="mb-1.5 min-w-4 flex-1 border-b border-dotted border-slate-400" />
                      <span className="shrink-0 font-semibold">{money_(p.final_price)}</span>
                    </div>
                    {p.final_price < p.price && <div className="text-right text-xs text-slate-600">antes <span className="line-through">{money_(p.price)}</span></div>}
                    {p.description && <p className="mt-1 line-clamp-2 text-sm text-slate-600">{p.description}</p>}
                    {p.ingredients && <p className="mt-0.5 line-clamp-1 text-xs text-slate-600">{p.ingredients}</p>}
                    <div className="mt-3">
                      {!p.is_available ? <span className="badge border border-slate-300 text-slate-700">Agotado</span>
                        : !canOrder ? null
                        : withSugar ? <div className="flex items-center gap-2">
                            <button className="btn btn-secondary btn-sm" onClick={() => setAsking(p)}><Plus size={14} /> Agregar</button>
                            {qty > 0 && <span className="text-sm font-semibold text-brand-700">{qty} en tu pedido</span>}
                          </div>
                        : qty === 0 ? <button className="btn btn-secondary btn-sm" onClick={() => setQty(p.id, 1)}><Plus size={14} /> Agregar</button>
                        : <div className="inline-flex items-center border border-brand-600 text-brand-700" style={{ borderRadius: 6 }}>
                            <button className="px-3 py-2" onClick={() => setQty(p.id, -1)} aria-label="Quitar uno"><Minus size={16} /></button>
                            <span className="min-w-8 text-center font-bold">{qty}</span>
                            <button className="px-3 py-2" onClick={() => setQty(p.id, 1)} aria-label="Agregar uno"><Plus size={16} /></button>
                          </div>}
                    </div>
                  </div>
                  {img && (
                    <button type="button" onClick={() => setZoom({ src: img, name: p.name })} aria-label={`Ver foto de ${p.name}`} className="press shrink-0 cursor-zoom-in self-start">
                      <img src={img} alt="" loading="lazy" decoding="async" className="h-28 w-28 rounded-xl bg-white object-cover sm:h-32 sm:w-32" />
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
        </main>
      ) : (
        <main className="space-y-3 px-5 py-6">
          {justSent && (
            <div className="flex items-start gap-3 rounded-md border border-emerald-200 bg-emerald-50 p-4 text-emerald-800">
              <CheckCircle2 className="mt-0.5 shrink-0" />
              <div><div className="font-bold">{justSent.awaiting ? `¡Pedido #${justSent.n} enviado!` : `¡Pedido #${justSent.n} enviado a cocina!`}</div><div className="text-sm">{justSent.awaiting ? 'El personal lo confirmará en unos momentos y recién entonces llegará a cocina. Para pagar, pide la cuenta al personal.' : 'Aquí puedes ver cómo avanza. Para pagar, pide la cuenta al personal.'}</div></div>
            </div>
          )}
          {orders.length === 0 ? <p className="py-10 text-center text-sm text-slate-500">Todavía no has hecho pedidos en esta mesa.</p> : orders.map((o) => (
            <div key={o.id} className="border-t border-slate-200 py-4">
              <div className="flex items-center justify-between">
                <span className="font-bold">Pedido #{o.order_number}</span>
                <span className={`badge ${o.status === 'pending' && o.is_confirmed === false ? AWAITING.cls : CUSTOMER_STATUS[o.status].cls}`}>{o.status === 'pending' && o.is_confirmed === false ? AWAITING.text : CUSTOMER_STATUS[o.status].text}</span>
              </div>
              <ul className="mt-2 text-sm text-slate-600">{o.items.map((it, i) => <li key={i}>{it.quantity}× {it.name}{it.notes && <span className="text-amber-700"> ({it.notes})</span>}</li>)}</ul>
              <div className="mt-2 text-right text-sm font-semibold">{money_(o.total)}</div>
            </div>
          ))}
          {orders.length > 0 && <div className="flex justify-between border-t-2 border-slate-900 pt-4 font-bold"><span className="text-lg font-bold">Total de la mesa</span><span>{money_(myTotal)}</span></div>}
          <button className="btn btn-secondary w-full" onClick={() => { setJustSent(null); setView('menu') }}>Seguir pidiendo</button>
        </main>
      )}

      {asking && <SugarDialog name={asking.name} onClose={() => setAsking(null)} onPick={(s) => { setQty(lineKey(asking.id, s), 1); setAsking(null) }} />}

      {zoom && <PhotoViewer photo={zoom} onClose={() => setZoom(null)} />}

      {view === 'menu' && count > 0 && canOrder && (
        <div className="fixed inset-x-0 bottom-0 z-30 mx-auto max-w-2xl border-t border-slate-200 bg-paper p-3">
          <button className="btn btn-primary btn-lg w-full justify-between" onClick={() => { setError(''); setSheet(true) }}>
            <span className="flex items-center gap-2"><ShoppingBag size={20} /> Ver mi pedido ({count})</span><span>{money_(total)}</span>
          </button>
        </div>
      )}

      {sheet && (
        <div className="fixed inset-0 z-40 flex items-end bg-slate-900/50" onMouseDown={() => !sending && setSheet(false)}>
          <div className="mx-auto flex max-h-[92vh] w-full max-w-2xl flex-col rounded-t-lg bg-panel" onMouseDown={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <h2 className="text-lg font-bold">Tu pedido · Mesa {info.number}</h2>
              <button onClick={() => setSheet(false)} disabled={sending} aria-label="Cerrar"><X /></button>
            </div>
            <div className="flex-1 space-y-4 overflow-y-auto p-5">
              {lines.map((l) => (
                <div key={l.key}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1"><div className={`font-medium ${l.p.is_available ? '' : 'text-red-700'}`}>{l.p.name}{!l.p.is_available && ' — agotado, quítalo'}</div><div className="text-xs text-slate-600">{money_(l.p.final_price)} c/u</div>{l.sugar && <div className="text-sm font-semibold text-brand-700">{l.sugar}</div>}</div>
                    <div className="flex items-center gap-2 rounded-lg border border-slate-300">
                      <button className="p-1.5" onClick={() => setQty(l.key, -1)}><Minus size={16} /></button>
                      <span className="w-5 text-center font-bold">{l.q}</span>
                      <button className="p-1.5" onClick={() => setQty(l.key, 1)}><Plus size={16} /></button>
                    </div>
                    <div className="w-20 text-right font-semibold">{money_(l.q * l.p.final_price)}</div>
                  </div>
                  <div className="mt-1.5 flex items-center gap-1.5"><StickyNote size={14} className="text-slate-500" />
                    <input className="input !py-1.5 text-sm" placeholder="¿Alguna indicación? (sin cebolla, poco picante…)" value={l.n} maxLength={200} onChange={(e) => setLineNote(l.key, e.target.value)} /></div>
                </div>
              ))}
              {viaWa && (
                <div className="space-y-2.5 rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                  <div className="text-sm font-semibold">Datos para la entrega</div>
                  <input className="input" maxLength={80} placeholder="Tu nombre" aria-label="Tu nombre" value={wa.name} onChange={(e) => setWa({ ...wa, name: e.target.value })} />
                  <input className="input" maxLength={200} placeholder="Dirección (calle, número, urbanización)" aria-label="Dirección" value={wa.address} onChange={(e) => setWa({ ...wa, address: e.target.value })} />
                  <input className="input" maxLength={200} placeholder="Referencia (opcional)" aria-label="Referencia" value={wa.reference} onChange={(e) => setWa({ ...wa, reference: e.target.value })} />
                </div>
              )}
              <textarea className="input" rows={2} maxLength={300} placeholder={viaWa ? 'Comentario para el pedido (opcional)' : 'Comentario general para cocina (opcional)'} value={note} onChange={(e) => setNote(e.target.value)} />
              {unasked && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Quita las bebidas sin elección y vuelve a agregarlas eligiendo el azúcar.</p>}
              {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
            </div>
            <div className="space-y-3 border-t border-slate-200 p-5">
              <div className="flex justify-between text-lg font-bold"><span>Total</span><span>{money_(total)}</span></div>
              <button className="btn btn-primary btn-lg w-full" disabled={sending || bad.length > 0 || unasked || !lines.length} onClick={viaWa ? sendWhatsApp : send}>{sending ? <><Spinner /> Enviando…</> : viaWa ? 'Enviar pedido por WhatsApp' : 'Confirmar pedido'}</button>
              <p className="text-center text-xs text-slate-500">{viaWa ? 'Se abrirá WhatsApp con tu pedido listo para enviar. El local confirma el total, el tiempo y el pago por ese chat.' : info.requires_confirmation ? 'El personal confirma tu pedido antes de pasar a cocina. El pago se realiza con el personal.' : 'Tu pedido llegará directo a la cocina. El pago se realiza con el personal.'}</p>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
