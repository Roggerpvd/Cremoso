import { useCallback, useEffect, useMemo, useState } from 'react'
import { FileSpreadsheet, Printer } from 'lucide-react'
import { AppShell } from '../components/AppShell'
import { DatePicker } from '../components/DatePicker'
import { SalesReportModal } from '../components/SalesReportModal'
import { Empty, ErrorBox, Loading } from '../components/ui'
import { api } from '../lib/api'
import { errorMessage } from '../lib/errors'
import { buildReportSheets, categoryGroups, dmy, hasCategories, pct, reportTotals } from '../lib/salesReport'
import { useSettings } from '../lib/settings'
import { todayISO } from '../lib/util'
import { downloadXLSX } from '../lib/xlsx'
import { METHOD_LABEL, type SalesReport } from '../lib/types'

const addDays = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return todayISO(d) }
const pctLabel = (v: number) => `${(v * 100).toFixed(1)}%`

export default function Reports() {
  const { fmt, settings } = useSettings()
  const [from, setFrom] = useState(todayISO())
  const [to, setTo] = useState(todayISO())
  const [data, setData] = useState<SalesReport | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [cat, setCat] = useState('all')        // 'all' o el id de una categoría
  const [printing, setPrinting] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try { setData(await api.salesReport(from, to)); setError('') } catch (e) { setError(errorMessage(e)) }
    setLoading(false)
  }, [from, to])
  useEffect(() => { void load() }, [load])

  const groups = useMemo(() => (data ? categoryGroups(data) : []), [data])
  const totals = useMemo(() => (data ? reportTotals(data, groups) : { units: 0, items: 0, total: 0, other: 0 }), [data, groups])
  const withCats = data ? hasCategories(data) : false
  const active = groups.find((g) => g.id === cat) ?? null      // null = todas las categorías

  // Ventas por día: con una categoría elegida se muestran SUS unidades y su total; sin filtro, los pedidos y el total del día.
  const days = useMemo(() => {
    if (!data) return []
    if (active) {
      return (data.by_category_day ?? []).filter((r) => r.category_id === active.id)
        .map((r) => ({ date: r.date, total: Number(r.total), side: `${r.quantity} u.` }))
    }
    return data.by_day.map((d) => ({ date: d.date, total: Number(d.total), side: `${d.orders} ped.` }))
  }, [data, active])
  const maxDay = Math.max(1, ...days.map((d) => d.total))
  const shownGroups = (active ? [active] : groups).filter((g) => g.products.length > 0)

  function exportExcel() {
    if (!data) return
    downloadXLSX(`ventas_${from}_${to}.xlsx`, buildReportSheets(data, from, to))
  }

  const kpis: [string, string][] = !data ? [] : active
    ? [[`${active.name} · unidades`, String(active.quantity)], [`${active.name} · ventas`, fmt(active.total)], ['% de las ventas', pctLabel(pct(active.total, totals.items))], ['Productos distintos', String(active.products.length)]]
    : [['Ventas', fmt(data.summary.total)], ['Pedidos pagados', String(data.summary.orders)], ['Ticket promedio', fmt(data.summary.avg_ticket)], ['Unidades vendidas', String(totals.units)], ['Cancelados', String(data.cancelled)]]

  const preset = (a: number, b = 0) => { setFrom(addDays(a)); setTo(addDays(b)) }
  const chip = (on: boolean) => `chip !min-h-9 !px-3 !py-1.5 text-sm ${on ? 'chip-on' : 'border-slate-300 bg-white'}`
  return (
    <AppShell>
      <div className="mx-auto max-w-5xl space-y-4 p-3 sm:p-5">
        <div className="card flex flex-wrap items-end gap-3 p-4">
          <div><label className="label">Desde</label><DatePicker value={from} max={to} range={[from, to]} onChange={setFrom} /></div>
          <div><label className="label">Hasta</label><DatePicker value={to} min={from} range={[from, to]} onChange={setTo} /></div>
          <div className="flex gap-1.5">
            <button className="btn btn-secondary btn-sm" onClick={() => preset(0)}>Hoy</button>
            <button className="btn btn-secondary btn-sm" onClick={() => preset(-1, -1)}>Ayer</button>
            <button className="btn btn-secondary btn-sm" onClick={() => preset(-6)}>7 días</button>
            <button className="btn btn-secondary btn-sm" onClick={() => preset(-29)}>30 días</button>
          </div>
          <div className="ml-auto flex flex-wrap gap-2">
            <button className="btn btn-secondary" onClick={() => setPrinting(true)} disabled={!data}><Printer size={16} /> Imprimir reporte</button>
            <button className="btn btn-primary" onClick={exportExcel} disabled={!data}><FileSpreadsheet size={16} /> Exportar Excel</button>
          </div>
        </div>

        {loading ? <Loading /> : error ? <ErrorBox text={error} onRetry={load} /> : data && (
          <>
            {!withCats && (
              <div className="card border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
                Falta aplicar en Supabase la migración <b>20261209000000_reporte_por_categoria.sql</b> para ver las ventas por categoría (Bebidas, Postres…). El resto del reporte funciona.
              </div>
            )}

            {withCats && (
              <div className="card flex flex-wrap items-center gap-2 p-3">
                <span className="mr-1 text-sm font-medium text-slate-700">Categoría</span>
                <button type="button" className={chip(!active)} aria-pressed={!active} onClick={() => setCat('all')}>Todas</button>
                {groups.map((g) => (
                  <button key={g.id} type="button" className={chip(active?.id === g.id)} aria-pressed={active?.id === g.id} onClick={() => setCat(g.id)}>
                    {g.name} <span className={active?.id === g.id ? 'text-white/80' : 'text-slate-500'}>· {g.quantity}</span>
                  </button>
                ))}
              </div>
            )}

            <div className={`grid grid-cols-2 gap-3 ${active ? 'md:grid-cols-4' : 'md:grid-cols-5'}`}>
              {kpis.map(([l, v]) => (
                <div key={l} className="card p-4"><div className="text-xs text-slate-600">{l}</div><div className="mt-1 text-2xl font-extrabold">{v}</div></div>
              ))}
            </div>

            {withCats && (
              <div className="card p-4">
                <h2 className="mb-3 font-semibold">Ventas por categoría</h2>
                {groups.length === 0 ? <Empty text="Sin categorías" /> : (
                  <div className="space-y-1">
                    {groups.map((g) => {
                      const share = pct(g.total, totals.items)
                      const on = active?.id === g.id
                      return (
                        <button key={g.id} type="button" onClick={() => setCat(on ? 'all' : g.id)} aria-pressed={on}
                          className={`flex w-full items-center gap-3 rounded px-2 py-1.5 text-left text-sm hover:bg-slate-50 ${on ? 'bg-slate-100' : ''}`}>
                          <span className="w-32 truncate font-medium sm:w-44">{g.name}</span>
                          <div className="h-4 flex-1 rounded bg-slate-100"><div className="h-4 rounded bg-brand-500" style={{ width: `${share * 100}%` }} /></div>
                          <span className="w-16 text-right text-slate-600">{g.quantity} u.</span>
                          <span className="w-12 text-right text-xs text-slate-500">{pctLabel(share)}</span>
                          <b className="w-24 text-right">{fmt(g.total)}</b>
                        </button>
                      )
                    })}
                    {Math.abs(totals.other) >= 0.01 && (
                      <div className="flex justify-between px-2 pt-2 text-xs text-slate-600"><span>Envío de delivery, ajustes de total e impuesto no incluido</span><span>{fmt(totals.other)}</span></div>
                    )}
                    <div className="flex justify-between border-t border-slate-200 px-2 pt-2 text-sm font-semibold"><span>Total ventas</span><span>{fmt(totals.total)}</span></div>
                  </div>
                )}
              </div>
            )}

            <div className="card p-4">
              <h2 className="mb-3 font-semibold">Ventas por día{active ? ` · ${active.name}` : ''}</h2>
              {days.length === 0 ? <Empty text="Sin ventas en el período" /> : (
                <div className="space-y-1.5">
                  {days.map((d) => (
                    <div key={d.date} className="flex items-center gap-3 text-sm">
                      <span className="w-24 text-slate-600">{dmy(d.date)}</span>
                      <div className="h-5 flex-1 rounded bg-slate-100"><div className="h-5 rounded bg-brand-500" style={{ width: `${(d.total / maxDay) * 100}%` }} /></div>
                      <span className="w-28 text-right font-semibold">{fmt(d.total)}</span>
                      <span className="w-16 text-right text-xs text-slate-500">{d.side}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <div className="card p-4">
                <h2 className="mb-2 font-semibold">Por método de pago</h2>
                {data.by_method.length === 0 ? <Empty text="—" /> : data.by_method.map((m) => <div key={m.method} className="flex justify-between border-b border-slate-100 py-1.5 text-sm last:border-0"><span>{METHOD_LABEL[m.method]} <span className="text-slate-500">({m.payments})</span></span><b>{fmt(Number(m.total))}</b></div>)}
                <h2 className="mb-2 mt-4 font-semibold">Por canal</h2>
                {data.by_channel.map((c) => <div key={c.channel} className="flex justify-between border-b border-slate-100 py-1.5 text-sm last:border-0"><span>{c.channel === 'qr' ? 'Código QR' : 'Interno (personal)'} <span className="text-slate-500">({c.orders})</span></span><b>{fmt(Number(c.total))}</b></div>)}
                {active && <p className="mt-3 text-xs text-slate-500">Método de pago y canal no se filtran por categoría: un mismo cobro mezcla varios productos.</p>}
              </div>
              <div className="card p-4">
                <h2 className="mb-2 font-semibold">{withCats ? (active ? `Productos · ${active.name}` : 'Productos por categoría') : 'Productos más vendidos'}</h2>
                {withCats ? (
                  shownGroups.length === 0 ? <Empty text="Sin ventas en el período" /> : shownGroups.map((g) => (
                    <div key={g.id} className="mb-3 last:mb-0">
                      {!active && (
                        <div className="flex items-center justify-between border-b border-slate-300 pb-1 text-sm font-semibold">
                          <span>{g.name}</span><span>{g.quantity} u. · {fmt(g.total)}</span>
                        </div>
                      )}
                      {g.products.map((p) => (
                        <div key={p.name} className="flex items-center gap-2 border-b border-slate-100 py-1.5 text-sm last:border-0">
                          <span className="flex-1">{p.name}</span><span className="text-slate-600">{p.quantity} u.</span><b className="w-24 text-right">{fmt(p.total)}</b>
                        </div>
                      ))}
                    </div>
                  ))
                ) : (
                  data.top_products.length === 0 ? <Empty text="—" /> : data.top_products.map((p, i) => <div key={p.name} className="flex items-center gap-2 border-b border-slate-100 py-1.5 text-sm last:border-0"><span className="w-5 text-slate-500">{i + 1}</span><span className="flex-1">{p.name}</span><span className="text-slate-600">{p.quantity} u.</span><b className="w-24 text-right">{fmt(Number(p.total))}</b></div>)
                )}
              </div>
            </div>
          </>
        )}
      </div>
      {printing && data && <SalesReportModal settings={settings} data={data} from={from} to={to} onClose={() => setPrinting(false)} />}
    </AppShell>
  )
}
