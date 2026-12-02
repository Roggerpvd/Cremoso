import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Loader2, Wifi, WifiOff, X, QrCode, Utensils } from 'lucide-react'
import type { OrderChannel, OrderStatus } from '../lib/types'
import { STATUS_LABEL } from '../lib/types'
import type { Conn } from '../hooks/useOrders'

const STATUS_STYLE: Record<OrderStatus, string> = {
  pending: 'bg-amber-100 text-amber-800',
  preparing: 'bg-sky-100 text-sky-800',
  ready: 'bg-emerald-100 text-emerald-800',
  delivered: 'bg-slate-200 text-slate-700',
  cancelled: 'bg-red-100 text-red-700',
}
export const StatusBadge = ({ status }: { status: OrderStatus }) => (
  <span className={`badge ${STATUS_STYLE[status]}`}>{STATUS_LABEL[status]}</span>
)

export const ChannelBadge = ({ channel }: { channel: OrderChannel }) =>
  channel === 'qr'
    ? <span className="badge bg-violet-100 text-violet-700"><QrCode size={12} /> QR</span>
    : <span className="badge bg-slate-100 text-slate-600"><Utensils size={12} /> Interno</span>

export const Spinner = ({ className = '' }: { className?: string }) => <Loader2 className={`animate-spin ${className}`} size={20} />

/** Esqueleto de carga: ocupa el lugar del contenido y se siente más rápido que un spinner. */
export const Loading = ({ text = 'Cargando…' }: { text?: string }) => (
  <div className="space-y-3 p-4" role="status" aria-busy="true" aria-label={text}>
    <div className="skeleton h-12" /><div className="skeleton h-12 [animation-delay:120ms]" /><div className="skeleton h-12 [animation-delay:240ms]" />
    <span className="sr-only">{text}</span>
  </div>
)

export const ErrorBox = ({ text, onRetry }: { text: string; onRetry?: () => void }) => (
  <div className="m-4 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
    {text}
    {onRetry && <button className="btn btn-secondary btn-sm ml-3" onClick={onRetry}>Reintentar</button>}
  </div>
)

export const ConnectionPill = ({ conn, dark = false }: { conn: Conn; dark?: boolean }) => {
  const map = {
    online: ['bg-emerald-500', 'En vivo', Wifi],
    connecting: ['bg-amber-500', 'Conectando…', Wifi],
    offline: ['bg-red-500', 'Sin conexión · reintentando', WifiOff],
  } as const
  const [dot, label, Icon] = map[conn]
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium ${dark ? 'text-white' : 'text-slate-700'}`}>
      <span className={`h-2 w-2 rounded-full ${dot} ${conn === 'online' ? '' : 'animate-pulse'}`} />
      <Icon size={14} /> <span className="hidden xl:inline">{label}</span>
    </span>
  )
}

export function Modal({ title, onClose, children, wide = false, footer }: {
  title: string; onClose: () => void; children: ReactNode; wide?: boolean; footer?: ReactNode
}) {
  // Salida breve (150 ms) antes de desmontar: el diálogo no desaparece de golpe
  const [closing, setClosing] = useState(false)
  const timer = useRef<number | undefined>(undefined)
  const close = useCallback(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return onClose()
    setClosing(true)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(onClose, 150)
  }, [onClose])
  useEffect(() => () => window.clearTimeout(timer.current), [])
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && close()
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [close])
  return (
    <div data-closing={closing} className="modal-overlay fixed inset-0 z-50 flex items-end justify-center bg-slate-900/45 p-0] sm:items-center sm:p-4" onMouseDown={close}>
      <div data-closing={closing} className={`modal-panel flex max-h-[92vh] w-full flex-col rounded-t-lg border border-slate-200 bg-panel shadow-[0_18px_44px_-22px_rgba(29,26,21,.5)] sm:rounded-lg ${wide ? 'sm:max-w-2xl' : 'sm:max-w-lg'}`}
        onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="flex items-center justify-between border-b border-slate-200/70 px-5 py-3">
          <h2 className="text-base font-semibold">{title}</h2>
          <button className="btn btn-ghost btn-sm" onClick={close} aria-label="Cerrar"><X size={18} /></button>
        </div>
        <div className="flex-1 overflow-y-auto p-5">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-slate-200 px-5 py-3">{footer}</div>}
      </div>
    </div>
  )
}

export const Field = ({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) => (
  <div>
    <label className="label">{label}</label>
    {children}
    {hint && <p className="mt-1 text-xs text-slate-600">{hint}</p>}
  </div>
)

export const Toggle = ({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label?: string; disabled?: boolean }) => (
  <label className={`inline-flex items-center gap-2 text-sm ${disabled ? 'opacity-50' : 'cursor-pointer'}`}>
    <button type="button" role="switch" aria-checked={checked} disabled={disabled} onClick={() => onChange(!checked)}
      className={`relative h-6 w-11 rounded-full transition-colors duration-200 active:scale-95 ${checked ? 'bg-brand-600' : 'bg-slate-300'}`}>
      <span className={`absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] ${checked ? 'translate-x-5' : 'translate-x-0'}`} />
    </button>
    {label}
  </label>
)

export const Empty = ({ text }: { text: string }) => <div className="p-10 text-center text-sm text-slate-500">{text}</div>

/** Marca: una "C" geométrica (anillo abierto) en azul acero. Coincide con public/favicon.svg. */
export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" className="shrink-0">
      <rect width="64" height="64" rx="10" fill="#386994" />
      <circle cx="32" cy="32" r="14" fill="none" stroke="#f7f2e9" strokeWidth="7" strokeDasharray="66 22" transform="rotate(38 32 32)" />
    </svg>
  )
}

/** Logotipo: marca + nombre en serif con espaciado amplio. */
export function Wordmark({ name, size = 'md', className = '' }: { name: string; size?: 'md' | 'lg'; className?: string }) {
  return (
    <span className={`inline-flex items-center ${size === 'lg' ? 'gap-3.5' : 'gap-2.5'} ${className}`}>
      <Logo size={size === 'lg' ? 34 : 26} />
      <span className={`uppercase font-bold text-slate-900 ${size === 'lg' ? 'text-[1.35rem] tracking-[0.18em]' : 'text-[1rem] tracking-[0.18em]'}`}>{name}</span>
    </span>
  )
}
