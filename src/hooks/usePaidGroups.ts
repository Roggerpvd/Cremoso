import { useCallback, useEffect, useState } from 'react'
import { q } from '../lib/api'
import { errorMessage } from '../lib/errors'
import { supabase } from '../lib/supabase'
import type { Order, PaidGroup, PaymentMethod, Receipt } from '../lib/types'

interface PayRow { id: string; group_id: string; method: PaymentMethod; amount: number; reference: string | null; paid_at: string; orders: Order | null }

/** Cobros de un día (agrupados por cobro) y las boletas que ya se prepararon o emitieron. */
export function usePaidGroups(date: string) {
  const [groups, setGroups] = useState<PaidGroup[]>([])
  const [receipts, setReceipts] = useState<Map<string, Receipt>>(new Map())
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const start = new Date(`${date}T00:00:00`)
      const end = new Date(start); end.setDate(end.getDate() + 1)
      const rows = await q<PayRow[]>(supabase.from('payments')
        .select('id, group_id, method, amount, reference, paid_at, orders(id, order_number, table_id, channel, order_kind, delivery_name, delivery_phone, delivery_address, delivery_reference, delivery_fee, delivery_change_for, driver_name, dispatched_at, status, payment_status, customer_note, subtotal, discount_total, tax_amount, total, total_adjustment, created_at, preparing_at, ready_at, delivered_at, paid_at, tables(number, name), order_items(*))')
        .is('voided_at', null)
        .gte('paid_at', start.toISOString()).lt('paid_at', end.toISOString()).order('paid_at', { ascending: false }).limit(500))
      const m = new Map<string, PaidGroup>()
      for (const r of rows) {
        if (!r.orders) continue
        const g = m.get(r.group_id) ?? { group_id: r.group_id, paid_at: r.paid_at, method: r.method, reference: r.reference, total: 0, orders: [] }
        g.total = Math.round((g.total + Number(r.amount)) * 100) / 100
        g.orders.push(r.orders as unknown as Order)
        m.set(r.group_id, g)
      }
      const list = [...m.values()].sort((a, b) => b.paid_at.localeCompare(a.paid_at))
      setGroups(list)
      if (list.length) {
        const rc = await q<Receipt[]>(supabase.from('receipts').select('*').in('group_id', list.map((g) => g.group_id)).neq('status', 'void'))
        setReceipts(new Map(rc.map((r) => [r.group_id, r])))
      } else setReceipts(new Map())
      setError('')
    } catch (e) { setError(errorMessage(e)) }
    setLoading(false)
  }, [date])
  useEffect(() => { void load() }, [load])

  return { groups, receipts, loading, error, reload: load }
}
