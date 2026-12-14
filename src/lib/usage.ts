import { useEffect, useState } from 'react'
import { supabase } from './supabase'

export const DB_LIMIT = 500 * 1024 * 1024      // plan Free de Supabase: al pasarlo, la base queda en solo lectura
export const FILES_LIMIT = 1024 * 1024 * 1024  // 1 GB para fotos en Storage
export const WARN_AT = 0.8
export const DANGER_AT = 0.9

export interface Usage { db: number; files: number | null }
export const mb = (bytes: number) => (bytes / (1024 * 1024)).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)

// Se consulta como mucho cada 10 minutos, aunque se cambie de pantalla
let cache: { at: number; value: Promise<Usage | 'missing' | null> } | null = null
function read() {
  if (!cache || Date.now() - cache.at > 10 * 60_000) {
    cache = {
      at: Date.now(),
      value: Promise.resolve(supabase.rpc('system_usage')).then(({ data, error }) => {
        if (error) { cache = null; return error.code === 'PGRST202' ? 'missing' as const : null } // falta la migración
        const u = data as { db_bytes: number; files_bytes: number | null }
        return { db: Number(u.db_bytes), files: u.files_bytes === null ? null : Number(u.files_bytes) }
      }).catch(() => { cache = null; return null }),
    }
  }
  return cache.value
}

export function useUsage(enabled: boolean) {
  const [usage, setUsage] = useState<Usage | 'missing' | null>(null)
  useEffect(() => {
    if (!enabled) return
    let alive = true
    const load = () => void read().then((u) => { if (alive) setUsage(u) })
    load()
    const t = setInterval(load, 10 * 60_000)
    return () => { alive = false; clearInterval(t) }
  }, [enabled])
  return usage
}
