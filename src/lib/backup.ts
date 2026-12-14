import { isLocalImage } from './image'
import { STORAGE_BUCKET } from './config'
import { buildRestoreSql, readAll, type Row } from './restoreSql'
import { supabase } from './supabase'
import { zip } from './xlsx'

const HOW_TO = `CÓMO RESTAURAR ESTE RESPALDO
============================
Guarda este ZIP fuera de la computadora del local (Google Drive, USB). Contiene datos de clientes y ventas: no lo compartas.

1. Crea un proyecto NUEVO en Supabase.
2. SQL Editor: ejecuta los archivos de supabase/migrations del sistema, uno por uno y en orden de nombre.
3. Authentication → Users: crea al personal con los MISMOS correos de antes.
4. Restaura respaldo.sql:
   - Si el archivo es pequeño, pégalo en SQL Editor y ejecútalo.
   - Si es grande, usa:  psql "<cadena de conexión del proyecto>" -v ON_ERROR_STOP=1 -f respaldo.sql
5. Si hay carpeta «fotos»: en Storage → product-images sube esos archivos respetando las mismas rutas.
6. Actualiza la URL y la clave nuevas en public/config.js y vuelve a publicar.

No incluye contraseñas (cada usuario define una nueva) ni las sesiones temporales del QR.
`

export interface BackupResult { orders: number; photos: number; missingPhotos: number }

/** Descarga un ZIP con respaldo.sql, las fotos subidas a Storage y las instrucciones. */
export async function downloadBackup(onStatus: (text: string) => void): Promise<BackupResult> {
  const data = await readAll(
    async (table, after, limit) => {
      const { data, error } = await supabase.rpc('backup_export', { p_table: table, p_after: after, p_limit: limit })
      if (error) throw error
      return data as Row[]
    },
    (done, total) => onStatus(`Copiando datos… ${done + 1} de ${total}`),
  )

  const enc = new TextEncoder()
  const files = [
    { name: 'respaldo.sql', data: enc.encode(buildRestoreSql(data)) },
    { name: 'LEEME.txt', data: enc.encode(HOW_TO) },
  ]
  const paths = data.products.map((p) => p.image_path as string | null)
    .filter((p): p is string => !!p && !p.startsWith('http') && !isLocalImage(p))
  let photos = 0
  let missingPhotos = 0
  for (const path of paths) {
    onStatus(`Copiando fotos… ${photos + missingPhotos + 1} de ${paths.length}`)
    const { data: blob, error } = await supabase.storage.from(STORAGE_BUCKET).download(path)
    if (error || !blob) { missingPhotos += 1; continue }
    files.push({ name: `fotos/${path}`, data: new Uint8Array(await blob.arrayBuffer()) })
    photos += 1
  }

  const d = new Date()
  const two = (n: number) => String(n).padStart(2, '0')
  const url = URL.createObjectURL(new Blob([zip(files)], { type: 'application/zip' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `respaldo_${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}_${two(d.getHours())}${two(d.getMinutes())}.zip`
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
  return { orders: data.orders.length, photos, missingPhotos }
}
