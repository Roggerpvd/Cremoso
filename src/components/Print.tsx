import { useEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

// Impresión sin dependencias: el contenido se monta en #print-root (fuera de la pantalla) y se llama a window.print().
// Las reglas @media print de index.css ocultan todo lo demás.
let current: ReactNode = null
const subs = new Set<() => void>()

export function printNode(node: ReactNode) {
  current = node
  subs.forEach((f) => f())
}

/** Rollo térmico de 80 mm (área imprimible ~72 mm). */
const ROLL_MM = 80
const PX_PER_MM = 96 / 25.4

/** Define el papel: rollo de 80 mm con el alto exacto del ticket, o A4 para la hoja de boleta. */
function setPageRule() {
  const style = document.getElementById('print-page')
  if (!style) return
  const ticket = document.querySelector<HTMLElement>('#print-root .ticket')
  if (!ticket) { style.textContent = '@page { size: A4 portrait; margin: 12mm; }'; return }
  // Alto real del contenido + holgura: si el papel queda más corto que el ticket, el navegador
  // saca una segunda hoja casi en blanco (y la térmica avanza y corta de más).
  const heightMm = Math.ceil(ticket.getBoundingClientRect().height / PX_PER_MM) + 6
  style.textContent = [
    `@page { size: ${ROLL_MM}mm ${Math.max(heightMm, 60)}mm; margin: 0; }`,
    `@media print { html, body { width: ${ROLL_MM}mm !important; height: ${Math.max(heightMm, 60)}mm !important; overflow: hidden !important; } }`,
  ].join('\n')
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
    const done = () => { current = null; setNode(null) }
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
  return node ? createPortal(<div id="print-root" className="print-area"><style id="print-page" />{node}</div>, document.body) : null
}
