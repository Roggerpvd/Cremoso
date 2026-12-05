import { useCallback, useEffect, useState } from 'react'
import { QRCodeCanvas, QRCodeSVG } from 'qrcode.react'
import { AlertTriangle, Copy, Download, Pencil, Plus, Printer, RefreshCw, Trash2, CopyPlus } from 'lucide-react'
import { Empty, ErrorBox, Field, Loading, Modal, Toggle } from '../components/ui'
import { useToast } from '../components/Toast'
import { qrBaseUrl, useSettings } from '../lib/settings'
import { supabase } from '../lib/supabase'
import { api, q } from '../lib/api'
import { errorMessage } from '../lib/errors'
import { copyText } from '../lib/util'
import type { TableRow } from '../lib/types'
import { printQrOnBrRawPrinter } from '../lib/rawPrinterIos'
import { printNode } from '../components/Print'

export function TablesBoard() {
  const toast = useToast()
  const { settings } = useSettings()
  const [tables, setTables] = useState<TableRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [edit, setEdit] = useState<Partial<TableRow> | null>(null)
  const [bulk, setBulk] = useState<{ count: string; capacity: string } | null>(null)
  const [removing, setRemoving] = useState<TableRow | null>(null)
  const [busy, setBusy] = useState(false)
  const base = qrBaseUrl(settings)
  const urlOf = (t: TableRow) => `${base}/m/${t.qr_token}`
  const isLocalhost = /localhost|127\.0\.0\.1/.test(base)

  const load = useCallback(async () => {
    try { setTables((await q<TableRow[]>(supabase.from('tables').select('*').order('number'))).filter((t) => !t.deleted_at)); setError('') }
    catch (e) { setError(errorMessage(e)) }
    setLoading(false)
  }, [])
  useEffect(() => { void load() }, [load])

  const nextNumber = () => Math.max(0, ...tables.map((t) => t.number)) + 1
  const printSheets = (list: TableRow[]) => printNode(<PrintSheet tables={list} name={settings.name} urlOf={urlOf} />)

  async function addMany() {
    const count = Number(bulk?.count), capacity = Number(bulk?.capacity)
    if (!Number.isInteger(count) || count < 1 || count > 50) return toast('Indica cuántas mesas agregar (de 1 a 50)', 'error')
    if (!Number.isInteger(capacity) || capacity < 1 || capacity > 100) return toast('La capacidad debe estar entre 1 y 100', 'error')
    setBusy(true)
    try {
      const first = nextNumber()
      await q(supabase.from('tables').insert(Array.from({ length: count }, (_, i) => ({ number: first + i, capacity }))))
      setBulk(null); await load()
      toast(count === 1 ? `Mesa ${first} agregada con su QR` : `Mesas ${first} a ${first + count - 1} agregadas con sus QR`)
    } catch (e) { toast(errorMessage(e), 'error') } finally { setBusy(false) }
  }
  async function remove() {
    if (!removing) return
    setBusy(true)
    try { await api.deleteTable(removing.id); toast(`Mesa ${removing.number} eliminada`); setRemoving(null); await load() }
    catch (e) { toast(errorMessage(e), 'error') } finally { setBusy(false) }
  }
  async function save() {
    if (!edit?.number || edit.number < 1) return toast('Indica un número de mesa válido', 'error')
    try {
      const row = { number: Number(edit.number), name: edit.name?.trim() || null, capacity: Number(edit.capacity) || 4, is_active: edit.is_active ?? true }
      if (edit.id) await q(supabase.from('tables').update(row).eq('id', edit.id))
      else await q(supabase.from('tables').insert(row))
      setEdit(null); await load(); toast('Mesa guardada')
    } catch (e) { toast(errorMessage(e), 'error') }
  }
  async function regen(t: TableRow) {
    if (!window.confirm(`Se generará un QR NUEVO para la mesa ${t.number}. El QR impreso actual dejará de funcionar. ¿Continuar?`)) return
    try { await api.regenerateToken(t.id); await load(); toast('QR regenerado: imprime el nuevo') } catch (e) { toast(errorMessage(e), 'error') }
  }
  async function copy(t: TableRow) { toast((await copyText(urlOf(t))) ? 'Enlace copiado' : 'No se pudo copiar', 'info') }

  return (
    <>
      <div>
        <div className="mx-auto max-w-6xl space-y-4 p-3 sm:p-5">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="col-title">Mesas y códigos QR</h2>
            <div className="ml-auto flex flex-wrap gap-2">
              <button className="btn btn-secondary" disabled={!tables.length} onClick={() => printSheets(tables.filter((t) => t.is_active))}><Printer size={16} /> Imprimir todos</button>
              <button className="btn btn-secondary" onClick={() => setBulk({ count: '5', capacity: '4' })}><CopyPlus size={16} /> Agregar varias</button>
              <button className="btn btn-primary" onClick={() => setEdit({ number: nextNumber(), capacity: 4, is_active: true })}><Plus size={16} /> Nueva mesa</button>
            </div>
          </div>
          {isLocalhost && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
              <AlertTriangle size={18} className="mt-0.5 shrink-0" />
              <span>Los QR apuntan a <b>{base}</b>, que los celulares de los clientes no pueden abrir. En <b>Ajustes → URL pública</b> escribe la dirección real (la de Netlify/Cloudflare o la IP de tu red local, p. ej. <code>http://192.168.1.50:8080</code>) y vuelve a imprimir los QR.</span>
            </div>
          )}
          <div className="card flex flex-wrap items-center gap-4 p-4">
            <div className="rounded-md bg-white p-2"><QRCodeCanvas id="qr-carta" value={`${base}/menu`} size={512} marginSize={2} level="M" style={{ width: 96, height: 96 }} /></div>
            <div className="min-w-48 flex-1">
              <div className="font-semibold">QR de la carta (solo ver)</div>
              <p className="text-xs text-slate-600">Abre directo la carta, sin mesa y sin poder pedir. Sirve para la entrada, la vitrina o redes sociales. Los pedidos solo se hacen con el QR de cada mesa.</p>
              <p className="mt-1 break-all text-xs text-slate-500">{`${base}/menu`}</p>
              <a className="mt-2 inline-flex text-sm font-semibold text-brand-700 underline" href={`${base}/menu`} target="_blank" rel="noopener noreferrer">Abrir carta directamente</a>
            </div>
            <button className="btn btn-secondary btn-sm" onClick={() => { if (printQrOnBrRawPrinter(`${base}/menu`)) toast('QR de la carta enviado a BR RawPrinter'); else toast('La impresión térmica del QR solo funciona en iPad/iPhone con BR RawPrinter. Usa «Descargar».', 'info') }}><Printer size={13} /> Imprimir térmico</button>
            <button className="btn btn-secondary btn-sm" onClick={() => {
              const c = document.getElementById('qr-carta') as HTMLCanvasElement | null
              if (!c) return
              const a = document.createElement('a'); a.href = c.toDataURL('image/png'); a.download = 'QR-carta.png'; a.click()
            }}><Download size={13} /> Descargar</button>
          </div>
          {loading ? <Loading /> : error ? <ErrorBox text={error} onRetry={load} /> : tables.length === 0 ? <Empty text="Aún no hay mesas" /> : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {tables.map((t) => (
                <div key={t.id} className={`card p-4 ${t.is_active ? '' : 'opacity-50'}`}>
                  <div className="flex items-start justify-between">
                    <div>
                      <div className="text-xl font-bold">Mesa {t.number}</div>
                      <div className="text-xs text-slate-600">{t.name ? `${t.name} · ` : ''}{t.capacity} personas{!t.is_active && ' · desactivada'}</div>
                    </div>
                    <button className="btn btn-ghost btn-sm" onClick={() => setEdit(t)}><Pencil size={15} /></button>
                  </div>
                  <div className="my-3 flex justify-center rounded-lg bg-white p-2">
                    <QRCodeCanvas id={`qr-${t.id}`} value={urlOf(t)} size={512} marginSize={2} level="M" style={{ width: 150, height: 150 }} />
                  </div>
                  <p className="truncate text-center text-xs text-slate-500">{urlOf(t)}</p>
                  <div className="mt-3 flex flex-wrap justify-center gap-1.5">
                    <button className="btn btn-secondary btn-sm" onClick={() => printSheets([t])}><Printer size={13} /> Imprimir hoja</button>
                    <button className="btn btn-secondary btn-sm" onClick={() => { if (printQrOnBrRawPrinter(urlOf(t), `MESA ${t.number}`)) toast(`QR de mesa ${t.number} enviado a BR RawPrinter`); else toast('La impresión térmica solo funciona en iPad/iPhone. Usa «Imprimir hoja».', 'info') }}><Printer size={13} /> Térmico</button>
                    <button className="btn btn-secondary btn-sm" onClick={() => {
                      const c = document.getElementById(`qr-${t.id}`) as HTMLCanvasElement | null
                      if (!c) return
                      const a = document.createElement('a'); a.href = c.toDataURL('image/png'); a.download = `QR-mesa-${t.number}.png`; a.click()
                    }}><Download size={13} /> PNG</button>
                    <button className="btn btn-secondary btn-sm" onClick={() => copy(t)}><Copy size={13} /> Enlace</button>
                    <button className="btn btn-secondary btn-sm" onClick={() => regen(t)} title="Invalida el QR impreso"><RefreshCw size={13} /> Regenerar</button>
                    <button className="btn btn-secondary btn-sm text-red-700" onClick={() => setRemoving(t)}><Trash2 size={13} /> Eliminar</button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
        {bulk && (
          <Modal title="Agregar varias mesas" onClose={() => setBulk(null)}
            footer={<><button className="btn btn-secondary" onClick={() => setBulk(null)}>Cancelar</button><button className="btn btn-primary" disabled={busy} onClick={addMany}>Agregar</button></>}>
            <div className="space-y-3">
              <Field label="Cantidad de mesas" hint={`Se numeran desde la mesa ${nextNumber()}. Cada una recibe su propio QR.`}><input className="input" type="number" min={1} max={50} value={bulk.count} onChange={(e) => setBulk({ ...bulk, count: e.target.value })} /></Field>
              <Field label="Capacidad de cada una"><input className="input" type="number" min={1} max={100} value={bulk.capacity} onChange={(e) => setBulk({ ...bulk, capacity: e.target.value })} /></Field>
            </div>
          </Modal>
        )}
        {removing && (
          <Modal title={`Eliminar mesa ${removing.number}`} onClose={() => setRemoving(null)}
            footer={<><button className="btn btn-secondary" onClick={() => setRemoving(null)}>Cancelar</button><button className="btn btn-primary !border-red-700 !bg-red-700" disabled={busy} onClick={remove}><Trash2 size={15} /> Eliminar mesa</button></>}>
            <p className="text-sm text-slate-700">Su QR impreso dejará de funcionar y la mesa ya no aparecerá en Caja. Las ventas anteriores se conservan. No se puede deshacer.</p>
          </Modal>
        )}
        {edit && (
          <Modal title={edit.id ? `Editar mesa ${edit.number}` : 'Nueva mesa'} onClose={() => setEdit(null)}
            footer={<><button className="btn btn-secondary" onClick={() => setEdit(null)}>Cancelar</button><button className="btn btn-primary" onClick={save}>Guardar</button></>}>
            <div className="space-y-3">
              <Field label="Número"><input className="input" type="number" min={1} value={edit.number ?? ''} onChange={(e) => setEdit({ ...edit, number: Number(e.target.value) })} /></Field>
              <Field label="Nombre / zona (opcional)"><input className="input" placeholder="Terraza, Barra…" value={edit.name ?? ''} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
              <Field label="Capacidad"><input className="input" type="number" min={1} value={edit.capacity ?? 4} onChange={(e) => setEdit({ ...edit, capacity: Number(e.target.value) })} /></Field>
              <Toggle checked={edit.is_active ?? true} onChange={(v) => setEdit({ ...edit, is_active: v })} label="Mesa activa (su QR funciona)" />
            </div>
          </Modal>
        )}
      </div>
    </>
  )
}

/** Hojas con el QR de cada mesa. Se imprimen con PrintHost (fuera de la app, que está oculta al imprimir). */
function PrintSheet({ tables, name, urlOf }: { tables: TableRow[]; name: string; urlOf: (t: TableRow) => string }) {
  return (
    <div className="sheet">
      <div className="grid grid-cols-2 gap-6">
        {tables.map((t) => (
          <div key={t.id} className="print-card flex flex-col items-center rounded-lg border-2 border-slate-800 p-6 text-center">
            <div className="text-xl font-bold">{name}</div>
            <div className="mt-1 text-5xl font-extrabold">Mesa {t.number}</div>
            <div className="my-4"><QRCodeSVG value={urlOf(t)} size={230} marginSize={1} level="M" /></div>
            <div className="text-lg font-semibold">Escanea, mira la carta y pide desde tu celular</div>
            <div className="mt-1 text-sm text-slate-600">No necesitas instalar nada</div>
          </div>
        ))}
      </div>
    </div>
  )
}
