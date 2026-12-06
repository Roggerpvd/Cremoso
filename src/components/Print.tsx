import { useEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

// Impresión sin dependencias: el contenido se monta en #print-root (fuera de la pantalla) y se llama a window.print().
// Las reglas @media print de index.css ocultan todo lo demás: en el papel sale SOLO el recibo, pegado arriba a la izquierda.
let current: ReactNode = null
const subs = new Set<() => void>()

export function printNode(node: ReactNode) {
  current = node
  subs.forEach((f) => f())
}

/* ------------------------------------------------------------------ */
/** Papel de la impresión del navegador (ticket y pre-cuenta). Se recuerda por equipo.
 *  · sheet: la hoja que esté elegida en el diálogo de impresión (A4, carta…). El recibo sale arriba a la izquierda.
 *  · roll:  rollo térmico de 80 mm, con el largo exacto del ticket (sin metros de papel en blanco). */
export type Paper = 'sheet' | 'roll'
const PAPER_KEY = 'cremoso.print.paper'
const paperSubs = new Set<() => void>()
let memoryPaper: Paper | null = null // respaldo si el navegador no permite guardar

export function getPaper(): Paper {
  try { return localStorage.getItem(PAPER_KEY) === 'roll' ? 'roll' : 'sheet' } catch { return 'sheet' }
}
export function setPaper(p: Paper) {
  try { localStorage.setItem(PAPER_KEY, p) } catch { /* sin almacenamiento: se usa solo en esta sesión */ memoryPaper = p }
  paperSubs.forEach((f) => f())
}
const readPaper = (): Paper => memoryPaper ?? getPaper()

export function usePaper(): [Paper, (p: Paper) => void] {
  const [paper, set] = useState<Paper>(readPaper)
  useEffect(() => {
    const f = () => set(readPaper())
    paperSubs.add(f)
    return () => { paperSubs.delete(f) }
  }, [])
  return [paper, setPaper]
}

/** Selector compacto «Hoja / Rollo 80 mm». */
export function PaperSelect({ className = '' }: { className?: string }) {
  const [paper, set] = usePaper()
  const chip = (on: boolean) => `chip !min-h-8 !px-2.5 !py-1 text-xs ${on ? 'chip-on' : 'border-slate-300 bg-white'}`
  return (
    <div className={`flex items-center gap-1.5 ${className}`} role="group" aria-label="Papel de impresión">
      <span className="text-xs text-slate-600">Papel</span>
      <button type="button" className={chip(paper === 'sheet')} aria-pressed={paper === 'sheet'} onClick={() => set('sheet')}>Hoja</button>
      <button type="button" className={chip(paper === 'roll')} aria-pressed={paper === 'roll'} onClick={() => set('roll')}>Rollo 80 mm</button>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/** Rollo térmico de 80 mm (área imprimible ~72 mm). */
const ROLL_MM = 80
const PX_PER_MM = 96 / 25.4

/** Define el papel: hoja o rollo de 80 mm con el alto exacto del ticket, o A4 para la hoja de boleta. */
function setPageRule() {
  // La regla @page va en <head>: ahí el navegador siempre la respeta (sin fecha, título ni URL en los márgenes).
  let style = document.getElementById('print-page')
  if (!style) { style = document.createElement('style'); style.id = 'print-page'; document.head.appendChild(style) }
  const ticket = document.querySelector<HTMLElement>('#print-root .receipt')
  if (!ticket) { style.textContent = '@page { size: A4 portrait; margin: 12mm; }'; return }
  if (readPaper() === 'sheet') {
    // Sin tamaño propio: se imprime en la hoja elegida en el diálogo. Si se forzara un tamaño de 80 mm, el navegador
    // lo CENTRARÍA en la hoja; sin tamaño, el recibo queda en la esquina superior izquierda. El margen evita que
    // la impresora recorte el borde.
    style.textContent = '@page { margin: 6mm; }'
    return
  }
  // Rollo: alto real del contenido + holgura. Si el papel queda más corto que el ticket, el navegador
  // saca una segunda hoja casi en blanco (y la térmica avanza y corta de más).
  const heightMm = Math.ceil(ticket.getBoundingClientRect().height / PX_PER_MM) + 6
  style.textContent = `@page { size: ${ROLL_MM}mm ${Math.max(heightMm, 60)}mm; margin: 0; }`
}

export function PrintHost() {
  const [node, setNode] = useState<ReactNode>(null)
  useEffect(() => {
    const f = () => setNode(current)
    subs.add(f)
    return () => { subs.delete(f) }
  }, [])
  useEffect(() => {
    if (!node) return
    const done = () => { current = null; setNode(null); document.getElementById('print-page')?.remove() }
    let cancelled = false
    let t: ReturnType<typeof setTimeout> | undefined
    // No se imprime hasta que las imágenes (logo) estén decodificadas; si no, salen en blanco.
    const images = Array.from(document.querySelectorAll<HTMLImageElement>('#print-root img'))
    const fonts = document.fonts?.ready ?? Promise.resolve()
    void Promise.all([fonts, ...images.map((i) => i.decode().catch(() => undefined))]).then(() => {
      if (cancelled) return
      setPageRule()
      t = setTimeout(() => { window.print() }, 120)
    })
    window.addEventListener('afterprint', done, { once: true })
    // Se vuelve a fijar el papel justo antes de abrir el diálogo (también si se imprime con Ctrl+P).
    window.addEventListener('beforeprint', setPageRule)
    return () => { cancelled = true; clearTimeout(t); window.removeEventListener('afterprint', done); window.removeEventListener('beforeprint', setPageRule) }
  }, [node])
  return node ? createPortal(<div id="print-root" className="print-area">{node}</div>, document.body) : null
}
