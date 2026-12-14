import { useState } from 'react'
import { Download } from 'lucide-react'
import { useAuth } from '../auth/AuthProvider'
import { downloadBackup } from '../lib/backup'
import { errorMessage } from '../lib/errors'
import { DANGER_AT, DB_LIMIT, FILES_LIMIT, mb, useUsage, WARN_AT } from '../lib/usage'
import { Spinner } from './ui'
import { useToast } from './Toast'

function Meter({ label, used, limit }: { label: string; used: number; limit: number }) {
  const pct = used / limit
  const color = pct >= DANGER_AT ? 'bg-red-600' : pct >= WARN_AT ? 'bg-amber-500' : 'bg-emerald-600'
  return (
    <div>
      <div className="flex justify-between text-sm"><span>{label}</span><span className="font-semibold">{mb(used)} de {mb(limit)} MB · {Math.floor(pct * 100)} %</span></div>
      <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-slate-200" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.floor(pct * 100))}>
        <div className={`h-full ${color}`} style={{ width: `${Math.max(1, Math.min(100, pct * 100))}%` }} />
      </div>
    </div>
  )
}

export function BackupCard() {
  const { can } = useAuth()
  const toast = useToast()
  const usage = useUsage(can('settings.manage'))
  const [status, setStatus] = useState('')

  async function run() {
    setStatus('Preparando…')
    try {
      const r = await downloadBackup(setStatus)
      toast(`Respaldo descargado: ${r.orders} pedidos y ${r.photos} fotos. Guárdalo fuera de esta computadora.`)
      if (r.missingPhotos) toast(`${r.missingPhotos} foto(s) no se pudieron copiar.`, 'error')
    } catch (e) { toast(errorMessage(e), 'error') } finally { setStatus('') }
  }

  return (
    <div className="card space-y-4 p-5">
      <div>
        <h2 className="font-semibold">Espacio y respaldo</h2>
        <p className="text-xs text-slate-600">El plan gratuito de Supabase no guarda copias automáticas. Descarga un respaldo cada semana.</p>
      </div>
      {usage === 'missing' ? (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900"><b>Falta actualizar la base de datos.</b> Ejecuta en Supabase (SQL Editor) el archivo <code>supabase/migrations/20261214000000_respaldo_y_espacio.sql</code>.</div>
      ) : (
        <>
          {usage ? (
            <>
              <Meter label="Base de datos" used={usage.db} limit={DB_LIMIT} />
              {usage.files !== null && <Meter label="Fotos subidas" used={usage.files} limit={FILES_LIMIT} />}
            </>
          ) : <p className="text-sm text-slate-500">Consultando el espacio usado…</p>}
          {can('*') ? (
            <button type="button" className="btn btn-primary" disabled={!!status} onClick={run}>
              {status ? <><Spinner /> {status}</> : <><Download size={16} /> Descargar respaldo</>}
            </button>
          ) : <p className="text-sm text-slate-600">Solo el administrador puede descargar el respaldo.</p>}
        </>
      )}
    </div>
  )
}
