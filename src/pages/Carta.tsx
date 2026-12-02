import { useSearchParams } from 'react-router-dom'
import { AppShell } from '../components/AppShell'
import { useAuth } from '../auth/AuthProvider'
import { MenuBoard } from './Menu'
import { TablesBoard } from './Tables'

/** Una sola pantalla para lo que se ofrece al cliente: la Carta (productos, categorías, promociones) y las Mesas con sus QR. */
export default function Carta() {
  const { can } = useAuth()
  const [params, setParams] = useSearchParams()
  const views = [
    ...(can('menu.manage') ? [['carta', 'Carta'] as const] : []),
    ...(can('tables.manage') ? [['mesas', 'Mesas y QR'] as const] : []),
  ]
  const view = views.find(([k]) => k === params.get('vista'))?.[0] ?? views[0]?.[0]

  return (
    <AppShell>
      {views.length > 1 && (
        <nav className="flex gap-1 border-b border-slate-200 px-2 sm:px-4" aria-label="Vistas de la carta">
          {views.map(([k, label]) => (
            <button key={k} onClick={() => setParams(k === 'carta' ? {} : { vista: k }, { replace: true })} aria-current={view === k ? 'page' : undefined}
              className={`-mb-px border-b-2 px-4 py-3 text-sm font-semibold transition-colors ${view === k ? 'border-brand-600 text-slate-900' : 'border-transparent text-slate-600 hover:text-slate-900'}`}>{label}</button>
          ))}
        </nav>
      )}
      {view === 'carta' && <MenuBoard />}
      {view === 'mesas' && <TablesBoard />}
    </AppShell>
  )
}
