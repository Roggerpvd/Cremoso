import { Link } from 'react-router-dom'
import { AlertTriangle } from 'lucide-react'
import { useAuth } from '../auth/AuthProvider'
import { DANGER_AT, DB_LIMIT, mb, useUsage, WARN_AT } from '../lib/usage'

/** Franja de aviso para el administrador cuando la base de datos se acerca al límite gratuito. */
export function UsageAlert() {
  const { can } = useAuth()
  const usage = useUsage(can('settings.manage'))
  if (!usage || usage === 'missing') return null
  const pct = usage.db / DB_LIMIT
  if (pct < WARN_AT) return null
  return (
    <div role="alert" className={`flex flex-wrap items-center gap-2 px-4 py-2 text-sm font-medium ${pct >= DANGER_AT ? 'bg-red-600 text-white' : 'bg-amber-100 text-amber-900'}`}>
      <AlertTriangle size={16} />
      <span>La base de datos usa {mb(usage.db)} de {mb(DB_LIMIT)} MB ({Math.floor(pct * 100)} %). Al llenarse no se podrán registrar ventas.</span>
      <Link to="/ajustes" className="font-bold underline">Descargar respaldo</Link>
    </div>
  )
}
