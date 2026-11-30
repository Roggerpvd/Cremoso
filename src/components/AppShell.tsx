import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import { BarChart3, Bike, BookOpen, ChefHat, ListChecks, LogOut, QrCode, ReceiptText, Settings, ShoppingCart, Users } from 'lucide-react'
import { useAuth } from '../auth/AuthProvider'
import { useSettings } from '../lib/settings'
import { APP_NAME } from '../lib/brand'
import { enableStaffInstall } from '../lib/pwa'
import { Wordmark } from './ui'

const NAV = [
  { to: '/caja', label: 'Caja', icon: ShoppingCart, perms: ['orders.create', 'payments.register'] },
  { to: '/comprobantes', label: 'Comprobantes', icon: ReceiptText, perms: ['payments.register'] },
  { to: '/cocina', label: 'Cocina', icon: ChefHat, perms: ['orders.view'] },
  { to: '/delivery', label: 'Delivery', icon: Bike, perms: ['orders.view'] },
  { to: '/seguimiento', label: 'Seguimiento', icon: ListChecks, perms: ['orders.view'] },
  { to: '/carta', label: 'Carta', icon: BookOpen, perms: ['menu.manage'] },
  { to: '/mesas', label: 'Mesas y QR', icon: QrCode, perms: ['tables.manage'] },
  { to: '/reportes', label: 'Reportes', icon: BarChart3, perms: ['reports.view'] },
  { to: '/usuarios', label: 'Personal', icon: Users, perms: ['users.manage'] },
  { to: '/ajustes', label: 'Ajustes', icon: Settings, perms: ['settings.manage'] },
]

// Posición del indicador de la página anterior: al cambiar de pantalla el indicador DESLIZA desde allí
let lastIndicator: { left: number; width: number } | null = null

export function AppShell({ children, dark = false, plain = false, right }: { children: ReactNode; dark?: boolean; plain?: boolean; right?: ReactNode }) {
  const { profile, can, signOut } = useAuth()
  const { settings } = useSettings()
  const { pathname } = useLocation()
  useEffect(() => { enableStaffInstall() }, [])
  const navRef = useRef<HTMLElement>(null)
  const [ind, setInd] = useState<{ left: number; width: number } | null>(lastIndicator)
  const [slide, setSlide] = useState(false)

  useLayoutEffect(() => {
    const measure = () => {
      const el = navRef.current?.querySelector<HTMLElement>('[aria-current="page"]')
      return el ? { left: el.offsetLeft, width: el.offsetWidth } : null
    }
    const next = measure()
    if (!next) { lastIndicator = null; setInd(null); return }
    if (!lastIndicator) { lastIndicator = next; setInd(next); return }      // primera vez: sin animación
    lastIndicator = next
    // se pinta primero la posición anterior y en el siguiente cuadro se anima hacia la nueva
    const r = requestAnimationFrame(() => requestAnimationFrame(() => { setSlide(true); setInd(next) }))
    return () => cancelAnimationFrame(r)
  }, [pathname, can])

  useEffect(() => {
    const onResize = () => {
      const el = navRef.current?.querySelector<HTMLElement>('[aria-current="page"]')
      if (el) { setSlide(false); const n = { left: el.offsetLeft, width: el.offsetWidth }; lastIndicator = n; setInd(n) }
    }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  return (
    <div className={`flex min-h-screen flex-col ${dark ? 'bg-slate-900 text-slate-100' : plain ? 'bg-white' : ''} print:hidden`}>
      <header className={`sticky top-0 z-30 border-b border-slate-200 ${dark ? 'bg-slate-900' : plain ? 'bg-white' : 'bg-paper'}`}>
        <div className="flex items-stretch gap-4 px-3 sm:px-6">
          <div className="hidden items-center sm:flex" title={settings.name}><Wordmark name={APP_NAME} /></div>
          <nav ref={navRef} className="relative flex flex-1 gap-1 overflow-x-auto sm:ml-4" aria-label="Pantallas">
            {NAV.filter((n) => can(...n.perms)).map(({ to, label, icon: Icon }) => (
              <NavLink key={to} to={to} title={label} aria-label={label}
                className={({ isActive }) =>
                  `relative flex items-center gap-2 whitespace-nowrap px-3 py-4 text-sm font-medium transition-colors duration-150 ${
                    isActive ? 'text-slate-900' : (dark ? 'text-slate-300 hover:text-white' : 'text-slate-600 hover:text-slate-900')}`}>
                {({ isActive }) => (<><Icon size={18} /><span className={isActive ? '' : 'hidden 2xl:inline'}>{label}</span></>)}
              </NavLink>
            ))}
            {/* el subrayado azul se desliza hasta la pantalla activa */}
            {ind && <span aria-hidden className="pointer-events-none absolute -bottom-px left-0 h-[2px] bg-brand-600"
              style={{ width: ind.width, transform: `translateX(${ind.left}px)`, transition: slide ? 'transform 300ms cubic-bezier(0.23,1,0.32,1), width 300ms cubic-bezier(0.23,1,0.32,1)' : 'none' }} />}
          </nav>
          <div className="flex items-center gap-3">
            {right}
            <span className={`hidden text-xs 2xl:block ${dark ? 'text-slate-400' : 'text-slate-600'}`}>
              {profile?.full_name || profile?.email} · {profile?.role_label}
            </span>
            <button onClick={signOut} className={`btn btn-sm ${dark ? 'text-slate-300 hover:bg-white/10' : 'btn-ghost'}`} title="Cerrar sesión" aria-label="Cerrar sesión">
              <LogOut size={16} />
            </button>
          </div>
        </div>
      </header>
      <main key={pathname} className="page-enter flex-1">{children}</main>
    </div>
  )
}
