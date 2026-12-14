import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import { BarChart3, BookOpen, ChefHat, LogOut, Settings, ShoppingCart, Users } from 'lucide-react'
import { useAuth } from '../auth/AuthProvider'
import { useSettings } from '../lib/settings'
import { APP_NAME } from '../lib/brand'
import { enableStaffInstall } from '../lib/pwa'
import { Wordmark } from './ui'
import { UsageAlert } from './UsageAlert'

const NAV = [
  { to: '/caja', label: 'Caja', icon: ShoppingCart, perms: ['orders.create', 'payments.register'] },
  { to: '/cocina', label: 'Cocina', icon: ChefHat, perms: ['orders.view'] },
  { to: '/carta', label: 'Carta', icon: BookOpen, perms: ['menu.manage', 'tables.manage'] },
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
      <header className={`resto-header sticky top-0 z-30 border-b border-slate-200 ${dark ? 'bg-slate-900' : plain ? 'bg-white' : 'bg-paper'}`}>
        <div className="holiday-lights" aria-hidden="true">
          {Array.from({ length: 13 }, (_, i) => <span key={i} className={`holiday-bulb bulb-${i % 5}`} />)}
        </div>
        <div className="flex items-stretch gap-4 px-3 pt-2 sm:px-6">
          <div className="flex items-center gap-2" title={settings.name}>
            <div className="hidden sm:flex items-center gap-2">
              <img
                src="/images/brand/logonormal.jpg"
                alt="CREMOSO"
                className="h-9 w-9 object-contain"
              />
              <span className="text-lg font-bold tracking-tight">
                {APP_NAME}
              </span>
            </div>
            <svg className="holiday-tree" viewBox="0 0 28 36" aria-label="Árbol de Navidad" role="img">
              <path d="M14 2 6.5 13h4L4 22h7l-4 8h14l-7-8h7l-6.5-9h4L14 2Z" fill="#1f7a50" />
              <path d="M12 30h4v5h-4z" fill="#8b5a36" />
              <path d="m14 1 1.1 2.1 2.3.3-1.7 1.6.4 2.3L14 6.2l-2.1 1.1.4-2.3-1.7-1.6 2.3-.3L14 1Z" fill="#d6a84b" />
              <circle cx="10" cy="16" r="1.15" fill="#f5d36a" /><circle cx="17" cy="21" r="1.15" fill="#e9f1df" />
              <circle cx="13" cy="26" r="1.15" fill="#d86b62" />
            </svg>
          </div>
          <nav ref={navRef} className="relative flex flex-1 gap-1 overflow-x-auto sm:ml-4" aria-label="Pantallas">
            {NAV.filter((n) => can(...n.perms)).map(({ to, label, icon: Icon }) => (
              <NavLink key={to} to={to} title={label} aria-label={label}
                className={({ isActive }) =>
                  `relative flex items-center gap-2 whitespace-nowrap px-3 py-4 text-sm font-medium transition-colors duration-150 ${
                    isActive ? 'text-slate-900' : (dark ? 'text-slate-300 hover:text-white' : 'text-slate-600 hover:text-slate-900')}`}>
                {({ isActive }) => (<><Icon size={18} /><span className={isActive ? '' : 'hidden xl:inline'}>{label}</span></>)}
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
      <UsageAlert />
      <main key={pathname} className="page-enter flex-1">{children}</main>
    </div>
  )
}
