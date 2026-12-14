import { PreBillModal } from '../components/PreBillModal'
import { AdjustTotalModal } from '../components/AdjustTotalModal'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Banknote, Bike, ChevronDown, Receipt as ReceiptIcon, CreditCard, Minus, Pencil, Plus, Search, Send, Smartphone, StickyNote, Trash2, X, Landmark, Wallet, Phone, MessageCircle, Truck, Check, Calculator, Printer } from 'lucide-react'
import { AppShell } from '../components/AppShell'
import { ChannelBadge, ConnectionPill, Empty, ErrorBox, Loading, Modal, StatusBadge } from '../components/ui'
import { BoletaModal } from '../components/BoletaModal'
import { PaperSelect } from '../components/Print'
import { PaidPanel, PaymentMethodModal, placeOf } from '../components/PaidPanel'
import { TicketPrintButton } from '../components/TicketPrintButton'
import { usePaidGroups } from '../hooks/usePaidGroups'
import { useAuth } from '../auth/AuthProvider'
import { useMenu } from '../hooks/useMenu'
import { useOrders } from '../hooks/useOrders'
import { useToast } from '../components/Toast'
import { useSettings } from '../lib/settings'
import { supabase } from '../lib/supabase'
import { api, q } from '../lib/api'
import { errorCode, errorMessage } from '../lib/errors'
import { useProductPhotos } from '../lib/productPhotos'
import { SugarDialog, SugarToggle } from '../components/SugarChoice'
import { asksSugar, joinSugar, lineKey, splitSugar, type Sugar } from '../lib/sugar'
import { beep, orderPlace, phonePretty, tableLabel, todayISO, uuid } from '../lib/util'
import { METHOD_LABEL, type CartLine, type DeliveryCustomer, type MenuProduct, type Order, type PaidGroup, type PaymentMethod, type Receipt, type TableRow } from '../lib/types'
export default function Pos() {
  const { can } = useAuth()
  const { fmt } = useSettings()
  const toast = useToast()
  const ord = useOrders({
    onAwaiting: (o) => { beep(2); toast(`Pedido #${o.order_number} del QR por confirmar · ${tableLabel(o.tables)}`, 'info') },
  })
  const qs = new URLSearchParams(window.location.search)
  const [editing, setEditing] = useState<Order | null>(null)
  // Pantallas pequeñas: se alterna entre «Pedido» y «Cuentas». Desde 1280 px las cuentas van siempre a la izquierda.
  const [mobile, setMobile] = useState<'pedido' | 'cuentas'>(() => (qs.get('vista') || qs.get('tab') || !can('orders.create') ? 'cuentas' : 'pedido'))
  const [side, setSide] = useState<'abiertas' | 'cobradas'>(qs.get('vista') === 'cobradas' && can('payments.register') ? 'cobradas' : 'abiertas')
  const [date, setDate] = useState(todayISO())
  const paid = usePaidGroups(date)
  const [boletaFor, setBoletaFor] = useState<string | null>(null)
  const [dialog, setDialog] = useState<string | null>(null)       // cobro recién registrado
  const [pending, setPending] = useState<string | null>(null)
  const [methodFor, setMethodFor] = useState<string | null>(null)
  const unpaid = ord.orders.filter((o) => o.payment_status === 'unpaid')

  // Tras cobrar: se recarga la lista de hoy y se abre el diálogo con las opciones de ticket y boleta
  useEffect(() => {
    if (pending && paid.groups.some((g) => g.group_id === pending)) { setDialog(pending); setPending(null) }
  }, [pending, paid.groups])
  const reloadPaid = paid.reload
  const onPaid = useCallback((groupId: string) => {
    setPending(groupId)
    if (date === todayISO()) void reloadPaid(); else setDate(todayISO())
  }, [date, reloadPaid])

  const dialogGroup = paid.groups.find((g) => g.group_id === dialog) ?? null
  const boletaGroup = paid.groups.find((g) => g.group_id === boletaFor) ?? null
  const methodGroup = paid.groups.find((g) => g.group_id === methodFor) ?? null
  // Tras «Retornar para editar»: los pedidos vuelven a Por cobrar, listos para editarse.
  const onReopened = useCallback(() => { setSide('abiertas'); setMobile('cuentas'); setDialog(null); void ord.reload(); void paid.reload() }, [ord, paid])
  const tab = (on: boolean) => `-mb-px border-b-2 px-4 py-3 text-sm font-semibold transition-colors ${on ? 'border-brand-600 text-slate-900' : 'border-transparent text-slate-600 hover:text-slate-900'}`

  return (
    <AppShell right={<ConnectionPill conn={ord.conn} />}>
      <div className="xl:grid xl:grid-cols-[390px_minmax(0,1fr)]">
        <div className="flex gap-2 border-b border-slate-200 p-3 xl:hidden">
          {can('orders.create') && <button className={`chip ${mobile === 'pedido' ? 'chip-on' : ''}`} onClick={() => setMobile('pedido')}>{editing ? `Editando #${editing.order_number}` : 'Nuevo pedido'}</button>}
          <button className={`chip ${mobile === 'cuentas' ? 'chip-on' : ''}`} onClick={() => setMobile('cuentas')}>
            Cuentas {unpaid.length + ord.awaiting.length > 0 && <span className="rounded-sm bg-black/15 px-1.5 text-xs">{unpaid.length + ord.awaiting.length}</span>}
          </button>
        </div>

        {/* IZQUIERDA: todas las cuentas (por cobrar y ya cobradas) */}
        <aside aria-label="Cuentas" className={`${mobile === 'cuentas' ? 'block' : 'hidden'} border-slate-200 xl:sticky xl:top-[57px] xl:block xl:h-[calc(100vh-57px)] xl:overflow-y-auto xl:border-r`}>
          {/* Delivery permanece visible tanto en Por cobrar como en Cobradas. */}
          <DeliveryManagement orders={ord.orders} reload={ord.reload} />

          <div className="sticky top-0 z-10 flex border-b border-slate-200 bg-paper px-2">
            <button className={tab(side === 'abiertas')} onClick={() => setSide('abiertas')} aria-pressed={side === 'abiertas'}>
              Por cobrar {unpaid.length > 0 && <span className="ml-1 rounded-sm bg-slate-200 px-1.5 text-xs">{unpaid.length}</span>}
            </button>
            {can('payments.register') && <button className={tab(side === 'cobradas')} onClick={() => setSide('cobradas')} aria-pressed={side === 'cobradas'}>Cobradas</button>}
          </div>
          {side === 'abiertas' ? (
            <>
              {can('orders.create') && ord.awaiting.length > 0 && <AwaitingPanel orders={ord.awaiting} reload={ord.reload} />}
              {ord.loading ? <Loading /> : ord.error ? <div className="p-4"><ErrorBox text={ord.error} onRetry={ord.reload} /></div>
                : <Accounts orders={unpaid} reload={ord.reload} onEdit={(o) => { setEditing(o); setMobile('pedido') }} onPaid={onPaid} />}
            </>
          ) : <PaidPanel date={date} setDate={setDate} paid={paid} highlight={dialog} onBoleta={setBoletaFor} onReopened={onReopened} />}
        </aside>

        {/* DERECHA: tomar pedidos */}
        <section className={`${mobile === 'pedido' ? 'block' : 'hidden'} p-3 sm:p-5 xl:block`}>
          {can('orders.create')
            ? <NewOrder orders={ord.orders} editing={editing} onDone={() => { setEditing(null); void ord.reload() }} onCancelEdit={() => setEditing(null)} />
            : <Empty text="Tu puesto no toma pedidos. Las cuentas están a la izquierda." />}
        </section>
      </div>

      {/* Después de «Cobrar»: ticket, boleta y cobros por fecha */}
      {dialogGroup && (
        <Modal title="Cobro registrado" onClose={() => setDialog(null)}
          footer={<button className="btn btn-secondary" onClick={() => setDialog(null)}>Listo</button>}>
          <div className="space-y-4">
            <div>
              <div className="text-2xl font-bold">{fmt(dialogGroup.total)}</div>
              <div className="text-sm text-slate-600">{placeOf(dialogGroup)} · {METHOD_LABEL[dialogGroup.method]} · pedidos {dialogGroup.orders.map((o) => `#${o.order_number}`).join(', ')}</div>
            </div>
            <PaperSelect />
            <div className="grid gap-2 sm:grid-cols-2">
              <PrintTicketButton group={dialogGroup} receipt={paid.receipts.get(dialogGroup.group_id)} />
              {can('payments.register') && <button className="btn btn-secondary btn-lg" onClick={() => setMethodFor(dialogGroup.group_id)}>Editar método de pago</button>}
              <button className="btn btn-primary btn-lg" onClick={() => { setBoletaFor(dialogGroup.group_id); setDialog(null) }}>
                <ReceiptIcon size={18} /> {paid.receipts.get(dialogGroup.group_id) ? 'Ver boleta' : 'Preparar boleta'}
              </button>
            </div>
            <button className="link-u text-sm font-semibold text-brand-700" onClick={() => { setSide('cobradas'); setMobile('cuentas'); setDialog(null) }}>Ver los cobros de otra fecha</button>
          </div>
        </Modal>
      )}
      {methodGroup && <PaymentMethodModal group={methodGroup} onClose={() => setMethodFor(null)} onSaved={paid.reload} />}
      {boletaGroup && <BoletaModal key={`${boletaGroup.group_id}:${paid.receipts.get(boletaGroup.group_id)?.status ?? 'none'}`} group={boletaGroup} receipt={paid.receipts.get(boletaGroup.group_id) ?? null} onClose={() => setBoletaFor(null)} onChanged={paid.reload} />}
    </AppShell>
  )
}

function PrintTicketButton({ group, receipt }: { group: PaidGroup; receipt: Receipt | undefined }) {
  const { settings } = useSettings()
  return <TicketPrintButton settings={settings} group={group} receipt={receipt} className="btn btn-secondary btn-lg" label="Imprimir ticket" />
}

/* ------------------------------------------------------------------ */
/** Clientes de delivery ya registrados que coinciden con lo que se escribe (celular desde 3 dígitos o nombre desde 2 letras). */
function useCustomerSearch(query: string, enabled: boolean) {
  const [list, setList] = useState<DeliveryCustomer[]>([])
  useEffect(() => {
    const t = query.trim()
    const ok = enabled && (t.replace(/\D/g, '').length >= 3 || (/\p{L}/u.test(t) && t.length >= 2))
    if (!ok) { setList([]); return }
    let alive = true
    const id = window.setTimeout(() => {
      api.findDeliveryCustomers(t).then((r) => { if (alive) setList(r) }).catch(() => { if (alive) setList([]) })
    }, 250)
    return () => { alive = false; window.clearTimeout(id) }
  }, [query, enabled])
  return list
}

const phoneDigits = (p: string) => { const d = p.replace(/\D/g, ''); return d.length === 11 && d.startsWith('51') ? d.slice(2) : d }

function CustomerSuggestions({ list, onPick }: { list: DeliveryCustomer[]; onPick: (c: DeliveryCustomer) => void }) {
  if (!list.length) return null
  return (
    <ul className="absolute left-0 right-0 z-20 mt-1 max-h-56 divide-y divide-slate-100 overflow-y-auto rounded-md border border-slate-300 bg-white shadow-lg" role="listbox" aria-label="Clientes registrados">
      {list.map((c) => (
        <li key={c.phone}>
          {/* onMouseDown (no onClick): se elige antes de que el campo pierda el foco y cierre la lista */}
          <button type="button" className="block w-full px-3 py-2 text-left text-sm hover:bg-slate-50" onMouseDown={(e) => { e.preventDefault(); onPick(c) }}>
            <span className="flex items-center justify-between gap-2"><b className="min-w-0 truncate">{c.name}</b><span className="shrink-0 text-xs text-slate-600">{phonePretty(c.phone)}</span></span>
            <span className="block truncate text-xs text-slate-600">{c.address}{c.reference ? ` · ${c.reference}` : ''}</span>
            <span className="block text-xs text-brand-700">{c.orders_count} pedido{c.orders_count === 1 ? '' : 's'} · último {new Date(c.last_order_at).toLocaleDateString('es-PE')}</span>
          </button>
        </li>
      ))}
    </ul>
  )
}

function NewOrder({ orders, editing, onDone, onCancelEdit }: {
  orders: Order[]; editing: Order | null; onDone: () => void; onCancelEdit: () => void
}) {
  const { fmt, settings } = useSettings()
  const toast = useToast()
  const menu = useMenu(true)
  const photoOf = useProductPhotos()
  const [tables, setTables] = useState<TableRow[]>([])
  const [tableId, setTableId] = useState<string>('')
  const [noTable, setNoTable] = useState(false) // pedido sin mesa (para llevar / mostrador)
  const [delivery, setDelivery] = useState(false) // pedido a domicilio
  const emptyDlv = { name: '', phone: '', address: '', reference: '', fee: '', changeFor: '' }
  const [dlv, setDlv] = useState(emptyDlv)
  const [editingDeliveryFee, setEditingDeliveryFee] = useState('')
  const [editDlv, setEditDlv] = useState({ name: '', phone: '', address: '', reference: '' }) // datos del cliente al editar un delivery
  const [suggestFor, setSuggestFor] = useState<'name' | 'phone' | null>(null)
  const suggestions = useCustomerSearch(suggestFor === 'phone' ? dlv.phone : suggestFor === 'name' ? dlv.name : '', delivery && !editing && suggestFor !== null)
  const pickCustomer = (c: DeliveryCustomer) => { setDlv((d) => ({ ...d, name: c.name, phone: c.phone, address: c.address, reference: c.reference ?? '' })); setSuggestFor(null) }
  // Celular completo y con un único cliente que lo tiene: se completan sus datos solos (si aún no escribieron la dirección).
  useEffect(() => {
    if (suggestFor !== 'phone' || suggestions.length !== 1) return
    const c = suggestions[0]
    if (phoneDigits(dlv.phone) === c.phone && dlv.address.trim() === '') pickCustomer(c)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [suggestions])
  const feeNum = dlv.fee.trim() === '' ? Number(settings.delivery_fee_default) || 0 : Number(dlv.fee)
  const [lines, setLines] = useState<CartLine[]>([])
  const [note, setNote] = useState('')
  const [cat, setCat] = useState<string>('all')
  const [search, setSearch] = useState('')
  const [busy, setBusy] = useState(false)
  const requestId = useRef(uuid())

  useEffect(() => {
    q<TableRow[]>(supabase.from('tables').select('*').eq('is_active', true).order('number')).then(setTables).catch((e) => toast(errorMessage(e), 'error'))
  }, [toast])

  // Al editar un pedido, precargar sus líneas
  const loadedEdit = useRef<string | null>(null)
  useEffect(() => {
    if (!editing) { loadedEdit.current = null; return }
    if (loadedEdit.current === editing.id) {
      // La carta cambió (o terminó de cargar) mientras se edita: se refrescan los datos de los productos
      // sin perder los que ya se agregaron o quitaron.
      setLines((ls) => ls.map((l) => { const p = menu.products.find((x) => x.id === l.product.id); return p ? { ...l, product: p } : l }))
      return
    }
    loadedEdit.current = editing.id
    setTableId(editing.table_id ?? '')
    setNoTable(!editing.table_id && editing.order_kind !== 'delivery')
    setDelivery(editing.order_kind === 'delivery')
    setEditingDeliveryFee(String(editing.delivery_fee ?? 0))
    setEditDlv({ name: editing.delivery_name ?? '', phone: editing.delivery_phone ?? '', address: editing.delivery_address ?? '', reference: editing.delivery_reference ?? '' })
    setNote(editing.customer_note ?? '')
    setLines(editing.order_items.slice().sort((a, b) => a.line_no - b.line_no).map((it) => {
      const p = menu.products.find((x) => x.id === it.product_id)
      const product: MenuProduct = p ?? {
        id: it.product_id, category_id: '', name: it.product_name, description: null, ingredients: null,
        price: it.list_price, final_price: it.unit_price, image_path: null, is_available: false, sort_order: 0,
      }
      const { sugar, rest } = splitSugar(it.notes ?? '')
      return { product, quantity: it.quantity, notes: rest, sugar }
    }))
    requestId.current = uuid()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing?.id, menu.products.length])

  const { can } = useAuth()
  const [quick, setQuick] = useState('')
  // Productos con los que ya contaba el pedido al abrir la edición: lo demás se marca como «nuevo».
  const originalIds = useMemo(() => new Set((editing?.order_items ?? []).map((it) => it.product_id)), [editing])
  const touch = () => { requestId.current = uuid() } // cambia el contenido → nueva clave de idempotencia
  const occupied = useMemo(() => new Set(orders.filter((o) => o.payment_status === 'unpaid' && o.table_id).map((o) => o.table_id as string)), [orders])

  const shown = useMemo(() => menu.products.filter((p) =>
    (cat === 'all' || p.category_id === cat) &&
    (!search || p.name.toLowerCase().includes(search.toLowerCase()))), [menu.products, cat, search])

  const [asking, setAsking] = useState<MenuProduct | null>(null) // bebida pendiente de elegir el azúcar
  const keyOf = (l: CartLine) => lineKey(l.product.id, l.sugar)
  const insert = (p: MenuProduct, sugar: Sugar | null) => {
    touch()
    setLines((ls) => {
      const i = ls.findIndex((l) => keyOf(l) === lineKey(p.id, sugar))
      return i >= 0 ? ls.map((l, k) => (k === i ? { ...l, quantity: Math.min(99, l.quantity + 1) } : l)) : [...ls, { product: p, quantity: 1, notes: '', sugar }]
    })
  }
  const add = (p: MenuProduct) => {
    if (!p.is_available) return
    if (asksSugar(menu.categories, p.category_id)) setAsking(p)
    else insert(p, null)
  }
  // Cambiar la elección de una línea; si ya había otra igual, se juntan las cantidades
  const setSugar = (key: string, sugar: Sugar) => {
    touch()
    setLines((ls) => {
      const from = ls.find((l) => keyOf(l) === key)
      if (!from || from.sugar === sugar) return ls
      const to = ls.find((l) => l !== from && keyOf(l) === lineKey(from.product.id, sugar) && l.notes.trim() === from.notes.trim())
      if (to) return ls.filter((l) => l !== from).map((l) => (l === to ? { ...l, quantity: Math.min(99, l.quantity + from.quantity) } : l))
      return ls.map((l) => (l === from ? { ...l, sugar } : l))
    })
  }
  const setQty = (key: string, d: number) => { touch(); setLines((ls) => ls.map((l) => (keyOf(l) === key ? { ...l, quantity: Math.max(0, Math.min(99, l.quantity + d)) } : l)).filter((l) => l.quantity > 0)) }
  const setLineNote = (key: string, v: string) => { touch(); setLines((ls) => ls.map((l) => (keyOf(l) === key ? { ...l, notes: v.slice(0, 185) } : l))) }
  const remove = (key: string) => { touch(); setLines((ls) => ls.filter((l) => keyOf(l) !== key)) }

  // Buscador para agregar un producto más al pedido en edición (además de tocar la carta)
  const quickMatches = useMemo(() => {
    const t = quick.trim().toLowerCase()
    if (!t) return []
    return menu.products.filter((p) => p.is_available && p.name.toLowerCase().includes(t)).slice(0, 6)
  }, [menu.products, quick])
  const addQuick = (p: MenuProduct) => { add(p); setQuick('') }

  async function deleteEditing() {
    if (!editing || busy) return
    if (!window.confirm(`¿Eliminar el pedido #${editing.order_number} (${orderPlace(editing)})?\nSe quitará de la cuenta y de cocina. Esta acción no se puede deshacer.`)) return
    setBusy(true)
    try {
      await api.deleteOrder(editing.id)
      toast(`Pedido #${editing.order_number} eliminado`, 'info')
      reset()
      onDone()
    } catch (e) { toast(errorMessage(e), 'error') }
    finally { setBusy(false) }
  }

  const subtotal = lines.reduce((s, l) => s + l.product.price * l.quantity, 0)
  const total = lines.reduce((s, l) => s + l.product.final_price * l.quantity, 0)
  const hasUnavailable = lines.some((l) => !l.product.is_available)

  function reset() { setLines([]); setNote(''); setTableId(''); setNoTable(false); setDelivery(false); setDlv(emptyDlv); requestId.current = uuid() }

  async function submit() {
    if (!lines.length) return toast('Agrega al menos un producto', 'error')
    if (!editing && !noTable && !delivery && !tableId) return toast('Selecciona una mesa, elige “Sin mesa” o “Delivery”', 'error')
    if (!editing && delivery) {
      if (dlv.name.trim().length < 2) return toast('Escribe el nombre del cliente', 'error')
      if (dlv.phone.replace(/\D/g, '').length < 6) return toast('Escribe un teléfono válido', 'error')
      if (dlv.address.trim().length < 5) return toast('Escribe la dirección de entrega', 'error')
      if (!Number.isFinite(feeNum) || feeNum < 0 || feeNum > 200) return toast('El costo de envío debe estar entre 0 y 200', 'error')
    }
    const unasked = lines.find((l) => !l.sugar && asksSugar(menu.categories, l.product.category_id))
    if (unasked) return toast(`Pregunta cómo quiere el azúcar en «${unasked.product.name}»`, 'error')
    const items = lines.map((l) => ({ product_id: l.product.id, quantity: l.quantity, notes: joinSugar(l.sugar, l.notes) || undefined }))
    setBusy(true)
    if (editing?.order_kind === 'delivery') {
      const fee = Number(editingDeliveryFee)
      if (!Number.isFinite(fee) || fee < 0 || fee > 200) { setBusy(false); return toast('El costo de delivery debe estar entre 0 y 200', 'error') }
      if (editDlv.name.trim().length < 2) { setBusy(false); return toast('Escribe el nombre del cliente', 'error') }
      if (editDlv.phone.replace(/\D/g, '').length < 6) { setBusy(false); return toast('Escribe un teléfono válido', 'error') }
      if (editDlv.address.trim().length < 5) { setBusy(false); return toast('Escribe la dirección de entrega', 'error') }
    }
    try {
      if (editing) {
        await api.replaceOrderItems(editing.id, items, note)
        if (editing.order_kind === 'delivery') {
          await api.updateDeliveryFee(editing.id, Number(editingDeliveryFee))
          const orig = { name: editing.delivery_name ?? '', phone: editing.delivery_phone ?? '', address: editing.delivery_address ?? '', reference: editing.delivery_reference ?? '' }
          if (JSON.stringify(orig) !== JSON.stringify({ name: editDlv.name, phone: editDlv.phone, address: editDlv.address, reference: editDlv.reference })) {
            await api.updateOrderCustomer(editing.id, { name: editDlv.name.trim(), phone: editDlv.phone.trim(), address: editDlv.address.trim(), reference: editDlv.reference.trim(), note: note.trim() })
          }
        }
        toast(`Pedido #${editing.order_number} actualizado`)
      } else if (delivery) {
        const r = await api.createDeliveryOrder({ items, name: dlv.name.trim(), phone: dlv.phone.trim(), address: dlv.address.trim(), reference: dlv.reference.trim(), fee: dlv.fee.trim() === '' ? null : feeNum, changeFor: dlv.changeFor.trim() === '' ? null : Number(dlv.changeFor), note: note.trim() || undefined }, requestId.current)
        toast(`Delivery #${r.order_number} enviado a cocina · ${fmt(r.total)} (incluye envío ${fmt(r.delivery_fee)})`)
      } else {
        const r = await api.createStaffOrder(noTable ? null : tableId, items, note.trim() || undefined, requestId.current)
        toast(`Pedido #${r.order_number} enviado a cocina · ${fmt(r.total)}`)
      }
      reset()
      onDone()
    } catch (e) {
      if (errorCode(e) === 'PRODUCT_UNAVAILABLE') void menu.reload()
      // Pedido sin mesa rechazado como "mesa inválida" = la base de datos aún no tiene la migración 20260103000000_notable_roles.sql
      const staleDb = noTable && !editing && errorCode(e) === 'INVALID_TABLE'
      toast(staleDb ? 'Falta actualizar la base de datos para pedidos sin mesa: ejecuta la migración 20260103000000_notable_roles.sql en Supabase.' : errorMessage(e), 'error') // el carrito se conserva; reintentar es seguro (misma clave)
    } finally { setBusy(false) }
  }

  if (menu.loading) return <Loading />
  if (menu.error) return <ErrorBox text={menu.error} onRetry={menu.reload} />

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
      {asking && <SugarDialog name={asking.name} onClose={() => setAsking(null)} onPick={(s) => { insert(asking, s); setAsking(null) }} />}

      {/* Carta */}
      <section>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <div className="relative min-w-48 flex-1">
            <Search size={15} className="absolute left-3 top-2.5 text-slate-500" />
            <input className="input pl-9" placeholder="Buscar producto…" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
        </div>
        <div className="mb-3 flex gap-2 overflow-x-auto pb-1">
          <button className={`chip ${cat === 'all' ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-300 bg-white'}`} onClick={() => setCat('all')}>Todo</button>
          {menu.categories.map((c) => (
            <button key={c.id} className={`chip ${cat === c.id ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-300 bg-white'}`} onClick={() => setCat(c.id)}>{c.name}</button>
          ))}
        </div>
        {shown.length === 0 ? <Empty text="No hay productos" /> : (
          <div className="stagger grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-2 min-[1500px]:grid-cols-3 min-[1800px]:grid-cols-4">
            {shown.map((p) => {
              const qty = lines.reduce((n, l) => (l.product.id === p.id ? n + l.quantity : n), 0)
              const img = photoOf(p.name, p.image_path).src
              return (
                <button key={p.id} disabled={!p.is_available} onClick={() => add(p)}
                  className={`card relative overflow-hidden text-left ${p.is_available ? 'press' : 'grayscale'} ${qty > 0 ? 'ring-2 ring-brand-500' : ''}`}>
                  {img && (
                    <div className="aspect-[4/3] w-full overflow-hidden bg-white">
                      <img
                        src={img}
                        alt={p.name}
                        loading="lazy"
                        decoding="async"
                        className="h-full w-full object-cover transition-transform duration-300 hover:scale-105"
                      />
                    </div>
                  )}
                  <div className="p-3">
                    <div className="text-sm font-semibold leading-tight">{p.name}</div>
                    <div className="mt-1 text-sm">
                      <span className="font-bold text-brand-700">{fmt(p.final_price)}</span>
                      {p.final_price < p.price && <span className="ml-1 text-xs text-slate-500 line-through">{fmt(p.price)}</span>}
                    </div>
                  </div>
                  {!p.is_available && <span className="mx-3 mb-3 block badge w-fit bg-slate-900 text-white">AGOTADO</span>}
                  {qty > 0 && <span className="absolute left-2 top-2 flex h-6 min-w-6 items-center justify-center rounded-full bg-brand-600 px-1 text-xs font-bold text-white">{qty}</span>}
                </button>
              )
            })}
          </div>
        )}
      </section>

      {/* Pedido */}
      <aside className="card h-fit p-4 lg:sticky lg:top-16">
        {editing && editing.order_kind === 'delivery' && (
          <div className="mb-3">
            <label className="label" htmlFor="edit-delivery-fee">Costo de delivery ({settings.currency_symbol})</label>
            <input id="edit-delivery-fee" className="input" type="number" min="0" max="200" step="0.5" value={editingDeliveryFee} onChange={(e) => setEditingDeliveryFee(e.target.value)} />
            <p className="mt-1 text-xs text-slate-500">El cambio se guarda junto con las modificaciones del pedido.</p>
            <div className="mt-3 space-y-2.5" aria-label="Datos de entrega">
              <div><label className="label" htmlFor="ed-name">Cliente</label><input id="ed-name" className="input" maxLength={80} value={editDlv.name} onChange={(e) => setEditDlv({ ...editDlv, name: e.target.value })} /></div>
              <div><label className="label" htmlFor="ed-phone">Teléfono / WhatsApp</label><input id="ed-phone" className="input" inputMode="tel" maxLength={20} value={editDlv.phone} onChange={(e) => setEditDlv({ ...editDlv, phone: e.target.value })} /></div>
              <div><label className="label" htmlFor="ed-addr">Dirección</label><input id="ed-addr" className="input" maxLength={200} value={editDlv.address} onChange={(e) => setEditDlv({ ...editDlv, address: e.target.value })} /></div>
              <div><label className="label" htmlFor="ed-ref">Referencia (opcional)</label><input id="ed-ref" className="input" maxLength={200} value={editDlv.reference} onChange={(e) => setEditDlv({ ...editDlv, reference: e.target.value })} /></div>
            </div>
          </div>
        )}
        {editing && (
          <>
            <div className="mb-3 flex items-center justify-between rounded-lg bg-amber-50 p-2 text-sm text-amber-800">
              <span>Editando pedido #{editing.order_number} · {orderPlace(editing)}</span>
              <button className="btn btn-ghost btn-sm" onClick={() => { reset(); onCancelEdit() }}><X size={14} /> Salir</button>
            </div>
            <div className="mb-3">
              <label className="label" htmlFor="quick-add">Agregar un producto</label>
              <div className="relative">
                <Plus size={15} className="absolute left-3 top-3 text-slate-500" />
                <input id="quick-add" className="input pl-9" placeholder="Escribe el nombre y elige el producto…" autoComplete="off"
                  value={quick} onChange={(e) => setQuick(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter' && quickMatches[0]) { e.preventDefault(); addQuick(quickMatches[0]) } }} />
              </div>
              {quick.trim() !== '' && (quickMatches.length > 0 ? (
                <ul className="mt-1 divide-y divide-slate-100 rounded-md border border-slate-300 bg-white" role="listbox" aria-label="Productos encontrados">
                  {quickMatches.map((p) => (
                    <li key={p.id}>
                      <button type="button" className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-slate-50" onClick={() => addQuick(p)}>
                        <span className="min-w-0 truncate">{p.name}</span>
                        <span className="flex shrink-0 items-center gap-1 font-semibold text-brand-700">{fmt(p.final_price)} <Plus size={14} /></span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : <p className="mt-1 text-xs text-slate-600">No hay productos disponibles con ese nombre.</p>)}
              <p className="mt-1 text-xs text-slate-500">También puedes tocar un producto de la carta para sumarlo.</p>
              {editing.status !== 'pending' && <p className="mt-1 rounded bg-amber-50 p-2 text-xs text-amber-900">Cocina ya tiene este pedido ({editing.status === 'preparing' ? 'en preparación' : editing.status === 'ready' ? 'listo' : 'entregado'}): un producto agregado aquí no la avisa. Díselo a cocina o hazlo como un pedido nuevo de la misma mesa.</p>}
            </div>
          </>
        )}
        {!editing && (
          <div className="mb-4">
            <div className="mb-2 flex gap-1.5">
              <button type="button" onClick={() => { setNoTable(false); setDelivery(false) }} className={`chip flex-1 justify-center ${!noTable && !delivery ? 'chip-on' : 'border-slate-300 bg-white'}`}>Con mesa</button>
              <button type="button" onClick={() => { setNoTable(true); setDelivery(false); setTableId('') }} className={`chip flex-1 justify-center ${noTable ? 'chip-on' : 'border-slate-300 bg-white'}`}>Sin mesa</button>
              {settings.delivery_enabled && <button type="button" onClick={() => { setNoTable(false); setDelivery(true); setTableId('') }} className={`chip flex-1 justify-center ${delivery ? 'chip-on' : 'border-slate-300 bg-white'}`}><Bike size={16} /> Delivery</button>}
            </div>
            {noTable && <p className="rounded-lg bg-slate-100/70 p-2 text-xs text-slate-600">Pedido sin mesa (para llevar o mostrador). Se cobra por separado desde “Cuentas”.</p>}
            {delivery && (
              <div className="space-y-2.5" aria-label="Datos de entrega">
                <p className="rounded-lg bg-slate-100/70 p-2 text-xs text-slate-600">Escribe el celular (3 dígitos) o el nombre: si el cliente ya pidió antes, elígelo y se completan sus datos.</p>
                <div className="relative"><label className="label" htmlFor="dl-phone">Teléfono / WhatsApp</label><input id="dl-phone" className="input" inputMode="tel" maxLength={20} placeholder="987 654 321" autoComplete="off" value={dlv.phone} onFocus={() => setSuggestFor('phone')} onBlur={() => setSuggestFor(null)} onChange={(e) => { setSuggestFor('phone'); setDlv({ ...dlv, phone: e.target.value }) }} />{suggestFor === 'phone' && <CustomerSuggestions list={suggestions} onPick={pickCustomer} />}</div>
                <div className="relative"><label className="label" htmlFor="dl-name">Cliente</label><input id="dl-name" className="input" maxLength={80} autoComplete="off" value={dlv.name} onFocus={() => setSuggestFor('name')} onBlur={() => setSuggestFor(null)} onChange={(e) => { setSuggestFor('name'); setDlv({ ...dlv, name: e.target.value }) }} />{suggestFor === 'name' && <CustomerSuggestions list={suggestions} onPick={pickCustomer} />}</div>
                <div><label className="label" htmlFor="dl-addr">Dirección</label><input id="dl-addr" className="input" maxLength={200} placeholder="Calle, número, urbanización" value={dlv.address} onChange={(e) => setDlv({ ...dlv, address: e.target.value })} /></div>
                <div><label className="label" htmlFor="dl-ref">Referencia (opcional)</label><input id="dl-ref" className="input" maxLength={200} placeholder="Frente al parque, casa verde…" value={dlv.reference} onChange={(e) => setDlv({ ...dlv, reference: e.target.value })} /></div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div><label className="label" htmlFor="dl-fee">Envío ({settings.currency_symbol})</label><input id="dl-fee" className="input" inputMode="decimal" placeholder={String(settings.delivery_fee_default ?? 0)} value={dlv.fee} onChange={(e) => setDlv({ ...dlv, fee: e.target.value.replace(',', '.') })} /></div>
                  <div><label className="label" htmlFor="dl-chg">Paga con ({settings.currency_symbol})</label><input id="dl-chg" className="input" inputMode="decimal" placeholder="Opcional" value={dlv.changeFor} onChange={(e) => setDlv({ ...dlv, changeFor: e.target.value.replace(',', '.') })} /></div>
                </div>
              </div>
            )}
            {!noTable && !delivery && <div className="label">Mesa</div>}
            <div className={`grid grid-cols-5 gap-1.5 sm:grid-cols-6 lg:grid-cols-5 ${noTable || delivery ? 'hidden' : ''}`}>
              {tables.map((t) => (
                <button key={t.id} onClick={() => setTableId(t.id)} title={t.name ?? ''}
                  className={`press rounded-md border py-2 text-sm font-semibold ${
                    tableId === t.id ? 'border-brand-600 bg-brand-600 text-white'
                      : occupied.has(t.id) ? 'border-brand-300 bg-brand-50 text-brand-700' : 'border-slate-300 bg-white hover:bg-slate-50'}`}>
                  {t.number}
                </button>
              ))}
              {tables.length === 0 && <p className="col-span-full text-sm text-slate-500">No hay mesas. Créalas en “Mesas y QR”.</p>}
            </div>
            {!noTable && !delivery && <p className="mt-1 text-xs text-slate-600">Azul claro = mesa con cuenta abierta</p>}
          </div>
        )}

        {lines.length === 0 ? <p className="py-6 text-center text-sm text-slate-500">Toca un producto para agregarlo</p> : (
          <ul className="divide-y divide-slate-100">
            {lines.map((l) => (
              <li key={keyOf(l)} className="py-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className={`text-sm font-medium ${l.product.is_available ? '' : 'text-red-700'}`}>{l.product.name}{!l.product.is_available && ' (agotado)'}{editing && !originalIds.has(l.product.id) && <span className="badge ml-1.5 bg-emerald-100 text-emerald-800">nuevo</span>}</div>
                    <div className="text-xs text-slate-600">{fmt(l.product.final_price)} c/u</div>
                  </div>
                  <div className="flex items-center gap-1">
                    <button className="btn btn-secondary btn-sm !px-2" onClick={() => setQty(keyOf(l), -1)}><Minus size={14} /></button>
                    <span className="w-6 text-center text-sm font-bold">{l.quantity}</span>
                    <button className="btn btn-secondary btn-sm !px-2" onClick={() => setQty(keyOf(l), 1)}><Plus size={14} /></button>
                    <button className="btn btn-ghost btn-sm !px-2 text-red-600" onClick={() => remove(keyOf(l))}><Trash2 size={14} /></button>
                  </div>
                </div>
                <div className="mt-1.5 flex items-center gap-1">
                  <StickyNote size={13} className="text-slate-500" />
                  <input className="input !py-1 text-xs" placeholder="Observación (sin cebolla, bien cocido…)" value={l.notes} onChange={(e) => setLineNote(keyOf(l), e.target.value)} />
                </div>
                {(l.sugar || asksSugar(menu.categories, l.product.category_id)) && <SugarToggle value={l.sugar ?? null} onChange={(s) => setSugar(keyOf(l), s)} />}
              </li>
            ))}
          </ul>
        )}

        <textarea className="input mt-3" rows={2} placeholder="Nota general del pedido (opcional)" maxLength={300} value={note} onChange={(e) => { touch(); setNote(e.target.value) }} />

        <div className="mt-3 space-y-1 border-t border-slate-200 pt-3 text-sm">
          {subtotal !== total && <div className="flex justify-between text-slate-600"><span>Subtotal</span><span>{fmt(subtotal)}</span></div>}
          {subtotal !== total && <div className="flex justify-between text-emerald-700"><span>Promociones</span><span>− {fmt(subtotal - total)}</span></div>}
          {delivery && !editing && <div className="flex justify-between text-slate-700"><span>Envío</span><span>{fmt(Number.isFinite(feeNum) ? feeNum : 0)}</span></div>}
          <div className="flex justify-between text-lg font-bold"><span>Total</span><span>{fmt(total + (delivery && !editing && Number.isFinite(feeNum) ? feeNum : 0))}</span></div>
          {delivery && !editing && dlv.changeFor.trim() !== '' && Number(dlv.changeFor) >= total + feeNum && <div className="flex justify-between text-slate-700"><span>Vuelto</span><span>{fmt(Number(dlv.changeFor) - total - feeNum)}</span></div>}
          {delivery && !editing && Number(settings.delivery_min_order) > 0 && total < Number(settings.delivery_min_order) && <p className="rounded-lg bg-amber-50 p-2 text-xs text-amber-900">Pedido mínimo para delivery: {fmt(Number(settings.delivery_min_order))}.</p>}
        </div>
        {hasUnavailable && <p className="mt-2 rounded bg-red-50 p-2 text-xs text-red-700">Hay productos agotados en el pedido. Quítalos para continuar.</p>}
        <button className="btn btn-primary btn-lg mt-3 w-full" disabled={busy || !lines.length || hasUnavailable} onClick={submit}>
          <Send size={18} /> {editing ? 'Guardar cambios' : delivery ? 'Enviar delivery a cocina' : 'Enviar a cocina'}
        </button>
        {editing && can('orders.cancel') && (
          <button className="btn btn-secondary mt-2 w-full text-red-700" disabled={busy} onClick={deleteEditing}><Trash2 size={16} /> Eliminar pedido #{editing.order_number}</button>
        )}
      </aside>
    </div>
  )
}

/* ------------------------------------------------------------------ */
function DeliveryManagement({
  orders,
  reload,
}: {
  orders: Order[]
  reload: () => Promise<void>
}) {
  const { can } = useAuth()
  const toast = useToast()
  const { fmt } = useSettings()

  const [drivers, setDrivers] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState<Set<string>>(new Set())

  const active = orders
    .filter(
      (order) =>
        order.order_kind === 'delivery' &&
        order.status === 'ready',
    )
    .sort((a, b) => {
      // Primero aparecen los pedidos que todavía no han salido.
      if (!!a.dispatched_at !== !!b.dispatched_at) {
        return a.dispatched_at ? 1 : -1
      }

      return a.created_at.localeCompare(b.created_at)
    })

  if (!active.length) return null

  async function act(
    order: Order,
    action: 'dispatch' | 'deliver' | 'undo',
  ) {
    if (busy.has(order.id)) return

    const driver = (
      drivers[order.id] ??
      order.driver_name ??
      ''
    ).trim()

    if (action === 'dispatch' && driver.length < 2) {
      toast(
        'Escribe el nombre del repartidor antes de marcar el envío',
        'error',
      )
      return
    }

    if (
      action === 'deliver' &&
      !window.confirm(
        `¿Confirmas que el pedido #${order.order_number} fue entregado a ${order.delivery_name}?`,
      )
    ) {
      return
    }

    if (
      action === 'undo' &&
      !window.confirm(
        `¿Anular la salida del pedido #${order.order_number}? Volverá a quedar listo para despacho.`,
      )
    ) {
      return
    }

    setBusy((current) => new Set(current).add(order.id))

    try {
      if (action === 'dispatch') {
        await api.dispatchDelivery(order.id, driver)

        toast(
          `Pedido #${order.order_number} enviado con ${driver}`,
        )
      } else if (action === 'deliver') {
        await api.setOrderStatus(order.id, 'delivered')

        toast(
          `Pedido #${order.order_number} marcado como entregado`,
        )
      } else {
        await api.undoDispatchDelivery(order.id)

        toast(
          `Salida del pedido #${order.order_number} anulada`,
          'info',
        )
      }

      await reload()
    } catch (error) {
      toast(errorMessage(error), 'error')
      await reload()
    } finally {
      setBusy((current) => {
        const next = new Set(current)
        next.delete(order.id)
        return next
      })
    }
  }

  return (
    <section
      className="border-b border-slate-200 bg-sky-50 p-3"
      aria-label="Despacho de delivery"
    >
      <h2 className="mb-1 flex items-center gap-2 text-sm font-bold text-slate-900">
        <Truck size={17} />
        Delivery · salida y entrega ({active.length})
      </h2>

      <p className="mb-3 text-xs text-slate-600">
        Gestiona el despacho aquí. El cobro se registra por separado
        en la cuenta del pedido.
      </p>

      <div className="space-y-3">
        {active.map((order) => {
          const digits = (
            order.delivery_phone ?? ''
          ).replace(/\D/g, '')

          const waPhone = digits.startsWith('51')
            ? digits
            : `51${digits}`

          const validPhone = digits.length >= 9

          const waText = encodeURIComponent(
            `Hola ${order.delivery_name}, te contactamos por tu pedido #${order.order_number}.`,
          )

          const wa = `https://wa.me/${waPhone}?text=${waText}`

          const dispatched = !!order.dispatched_at

          return (
            <article
              key={order.id}
              className="rounded-lg border border-sky-200 bg-white p-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-bold">
                    #{order.order_number} · {order.delivery_name || 'Cliente'}
                  </div>

                  <p className="mt-0.5 text-xs text-slate-700">
                    {order.delivery_address}
                  </p>

                  {order.delivery_reference && (
                    <p className="text-xs text-slate-500">
                      Referencia: {order.delivery_reference}
                    </p>
                  )}
                </div>

                <div className="shrink-0 text-right text-sm font-bold">
                  {fmt(Number(order.total))}
                </div>
              </div>

              <div className="mt-2 flex flex-wrap gap-2 text-xs">
                <span
                  className={`badge ${
                    dispatched
                      ? 'bg-sky-100 text-sky-900'
                      : 'bg-amber-100 text-amber-900'
                  }`}
                >
                  {dispatched ? 'En camino' : 'Pendiente de salida'}
                </span>

                <span
                  className={`badge ${
                    order.payment_status === 'paid'
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  {order.payment_status === 'paid'
                    ? 'Pagado'
                    : 'Pendiente de cobro'}
                </span>
              </div>

              <div className="mt-2 grid grid-cols-2 gap-2">
                {validPhone ? (
                  <a
                    className="btn btn-secondary btn-sm"
                    href={`tel:${order.delivery_phone}`}
                  >
                    <Phone size={14} />
                    Llamar
                  </a>
                ) : (
                  <span
                    className="btn btn-secondary btn-sm opacity-50"
                    aria-disabled="true"
                  >
                    <Phone size={14} />
                    Sin teléfono
                  </span>
                )}

                {validPhone ? (
                  <a
                    className="btn btn-secondary btn-sm"
                    href={wa}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <MessageCircle size={14} />
                    WhatsApp
                  </a>
                ) : (
                  <span
                    className="btn btn-secondary btn-sm opacity-50"
                    aria-disabled="true"
                  >
                    <MessageCircle size={14} />
                    WhatsApp
                  </span>
                )}
              </div>

              {!dispatched ? (
                <div className="mt-2 space-y-2">
                  <div>
                    <label
                      className="label"
                      htmlFor={`driver-${order.id}`}
                    >
                      Nombre del repartidor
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
const METHOD_ICON: Record<PaymentMethod, typeof Banknote> = { cash: Banknote, card: CreditCard, wallet: Smartphone, transfer: Landmark, other: Wallet }

function Accounts({ orders, reload, onEdit, onPaid }: { orders: Order[]; reload: () => Promise<void>; onEdit: (o: Order) => void; onPaid: (groupId: string) => void }) {
  const groups = useMemo(() => {
    // Con mesa: una cuenta por mesa. Sin mesa: cada pedido es su propia cuenta (van al final).
    const m = new Map<string, Order[]>()
    for (const o of orders) { const k = o.table_id ?? `solo:${o.id}`; const a = m.get(k) ?? []; a.push(o); m.set(k, a) }
    const rank = (g: Order[]) => (g[0].table_id ? g[0].tables?.number ?? 0 : 1_000_000 + g[0].order_number)
    return [...m.values()].sort((a, b) => rank(a) - rank(b))
  }, [orders])
  if (!groups.length) return <Empty text="No hay cuentas por cobrar. Los pedidos sin pagar aparecen aquí, agrupados por mesa (o solos, si son sin mesa o delivery)." />
  return (
    <div className="stagger">
      {groups.map((g) => <AccountCard key={g[0].table_id ?? `solo:${g[0].id}`} orders={g} reload={reload} onEdit={onEdit} onPaid={onPaid} defaultOpen={groups.length === 1} />)}
    </div>
  )
}

function AccountCard({ orders, reload, onEdit, onPaid, defaultOpen }: { orders: Order[]; reload: () => Promise<void>; onEdit: (o: Order) => void; onPaid: (groupId: string) => void; defaultOpen: boolean }) {
  const { can } = useAuth()
  const { fmt, settings } = useSettings()
  const toast = useToast()
  const [sel, setSel] = useState<Set<string>>(() => new Set(orders.map((o) => o.id)))
  const [method, setMethod] = useState<PaymentMethod>('cash')
  const [ref, setRef] = useState('')
  const [received, setReceived] = useState('')
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState(defaultOpen)
  const [preview, setPreview] = useState(false)
  const [adjusting, setAdjusting] = useState(false)

  // Pedidos nuevos de la mesa entran seleccionados
  const seen = useRef(new Set(orders.map((o) => o.id)))
  useEffect(() => {
    const fresh = orders.filter((o) => !seen.current.has(o.id))
    if (fresh.length) { fresh.forEach((o) => seen.current.add(o.id)); setSel((s) => new Set([...s, ...fresh.map((o) => o.id)])) }
  }, [orders])

  const chosen = orders.filter((o) => sel.has(o.id))
  const total = chosen.reduce((s, o) => s + o.total, 0)
  const change = method === 'cash' && received ? Number(received) - total : null
  const toggle = (id: string) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })

  const pay = useCallback(async () => {
    setBusy(true)
    try {
      const r = await api.registerPayment(chosen.map((o) => o.id), method, ref.trim() || undefined)
      toast(`Cobrado ${fmt(r.total)} (${r.orders} pedido${r.orders > 1 ? 's' : ''}) · ${METHOD_LABEL[method]}`)
      setReceived(''); setRef('')
      await reload()
      onPaid(r.group_id)
    } catch (e) { toast(errorMessage(e), 'error'); void reload() }
    finally { setBusy(false) }
  }, [chosen, method, ref, fmt, toast, reload, onPaid])

  const [deleting, setDeleting] = useState<string | null>(null)
  /** Elimina el pedido: desaparece de Por cobrar, cocina y seguimiento (queda guardado como cancelado). */
  async function remove(o: Order) {
    if (deleting) return
    const items = o.order_items.reduce((n, it) => n + it.quantity, 0)
    if (!window.confirm(`¿Eliminar el pedido #${o.order_number} (${orderPlace(o)}, ${items} producto${items === 1 ? '' : 's'}, ${fmt(o.total)})?\nSe quitará de la cuenta y de cocina. Esta acción no se puede deshacer.`)) return
    setDeleting(o.id)
    try { await api.deleteOrder(o.id); toast(`Pedido #${o.order_number} eliminado`, 'info'); await reload() }
    catch (e) { toast(errorMessage(e), 'error'); void reload() }
    finally { setDeleting(null) }
  }

  return (
    <div className="border-b border-slate-200">
      <button className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left hover:bg-slate-50" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        <span className="min-w-0">
          <span className="block truncate text-base font-bold">{orders[0].order_kind === 'delivery' ? `${orderPlace(orders[0])} · #${orders[0].order_number}` : orders[0].table_id ? tableLabel(orders[0].tables) : `Sin mesa · #${orders[0].order_number}`}</span>
          <span className="text-xs text-slate-600">{orders.length} pedido{orders.length > 1 ? 's' : ''} · {orders.map((o) => `#${o.order_number}`).join(', ')}</span>
        </span>
        <span className="flex shrink-0 items-center gap-2">
          <span className="text-base font-bold">{fmt(orders.reduce((t, o) => t + o.total, 0))}</span>
          <ChevronDown size={18} className={`text-slate-500 transition-transform duration-200 ${open ? 'rotate-180' : ''}`} />
        </span>
      </button>
      {open && (<>
      {preview && <PreBillModal settings={settings} orders={chosen.length ? chosen : orders} onClose={() => setPreview(false)} onEdit={can('orders.edit') ? onEdit : undefined} onAdjustTotal={can('orders.edit') && chosen.length ? () => setAdjusting(true) : undefined} />}
      {adjusting && chosen.length > 0 && <AdjustTotalModal orders={chosen} onClose={() => setAdjusting(false)} onSaved={reload} />}
      <div className="flex justify-end px-4 pb-2">
        <button className="btn btn-secondary btn-sm" onClick={() => setPreview(true)} title="Ver la vista previa de la pre-cuenta e imprimirla"><Printer size={13} /> Pre-cuenta</button>
      </div>
      <ul className="divide-y divide-slate-100 border-t border-slate-100">
        {orders.map((o) => (
          <li key={o.id} className="px-4 py-3">
            <div className="flex items-center gap-2">
              {can('payments.register') && <input type="checkbox" checked={sel.has(o.id)} onChange={() => toggle(o.id)} />}
              <span className="font-bold">#{o.order_number}</span>
              <StatusBadge status={o.status} /><ChannelBadge channel={o.channel} />
              <span className="ml-auto font-semibold">{fmt(o.total)}</span>
            </div>
            {Number(o.total_adjustment) !== 0 && <div className="mt-0.5 pl-6 text-xs text-amber-800">Total editado a mano ({Number(o.total_adjustment) < 0 ? '−' : '+'} {fmt(Math.abs(Number(o.total_adjustment)))})</div>}
            <div className="mt-1 pl-6 text-sm text-slate-600">
              {o.order_items.slice().sort((a, b) => a.line_no - b.line_no).map((it) => <div key={it.id}>{it.quantity}× {it.product_name}{it.notes && <span className="text-amber-700"> ({it.notes})</span>}</div>)}
            </div>
            <div className="mt-1 flex gap-1 pl-6">
              {can('orders.edit') && o.status !== 'cancelled' && <button className="btn btn-ghost btn-sm" onClick={() => onEdit(o)}><Pencil size={13} /> Editar</button>}
              {can('orders.cancel') && o.status !== 'cancelled' && <button className="btn btn-ghost btn-sm text-red-700" disabled={deleting === o.id} onClick={() => remove(o)}><Trash2 size={13} /> Eliminar</button>}
            </div>
          </li>
        ))}
      </ul>
      {can('payments.register') && (
        <div className="space-y-2 border-t border-slate-200 bg-slate-50 p-4">
          <div className="flex flex-wrap gap-1.5">
            {(Object.keys(METHOD_LABEL) as PaymentMethod[]).map((m) => {
              const Icon = METHOD_ICON[m]
              return <button key={m} onClick={() => setMethod(m)} className={`chip !px-2.5 !py-1 text-xs ${method === m ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-300 bg-white'}`}><Icon size={13} />{METHOD_LABEL[m]}</button>
            })}
          </div>
          {method === 'cash'
            ? <div className="flex items-center gap-2"><input className="input" inputMode="decimal" placeholder="Efectivo recibido" value={received} onChange={(e) => setReceived(e.target.value.replace(',', '.'))} />
                {change !== null && <span className={`whitespace-nowrap text-sm font-semibold ${change < 0 ? 'text-red-700' : 'text-emerald-700'}`}>{change < 0 ? `Falta ${fmt(-change)}` : `Vuelto ${fmt(change)}`}</span>}</div>
            : <input className="input" placeholder="Referencia / N.º de operación (opcional)" value={ref} onChange={(e) => setRef(e.target.value)} maxLength={100} />}
          <button className="btn btn-primary btn-lg w-full" disabled={busy || !chosen.length || (method === 'cash' && change !== null && change < 0)} onClick={pay}>
            Cobrar {fmt(total)}
          </button>
          {can('orders.edit') && <button className="btn btn-ghost btn-sm w-full" disabled={!chosen.length} onClick={() => setAdjusting(true)}><Calculator size={14} /> Editar total</button>}
        </div>
      )}
      </>)}
    </div>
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
