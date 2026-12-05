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

/** Define el papel: rollo de 80 mm con el alto exacto del ticket, o A4 para la hoja de boleta. */
function setPageRule() {
  const style = document.getElementById('print-page')
  if (!style) return
  const ticket = document.querySelector<HTMLElement>('#print-root .ticket')
  const heightMm = ticket ? Math.ceil((ticket.getBoundingClientRect().height * 25.4) / 96) + 4 : 0
  style.textContent = ticket ? `@page { size: 80mm ${Math.max(heightMm, 81)}mm; margin: 0; }` : '@page { size: A4 portrait; margin: 12mm; }'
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
    void Promise.all(images.map((i) => i.decode().catch(() => undefined))).then(() => {
      if (cancelled) return
      setPageRule()
      t = setTimeout(() => { window.print() }, 120)
    })
    window.addEventListener('afterprint', done, { once: true })
    return () => { cancelled = true; clearTimeout(t); window.removeEventListener('afterprint', done) }
  }, [node])
  return node ? createPortal(<div id="print-root" className="print-area"><style id="print-page" />{node}</div>, document.body) : null
}
