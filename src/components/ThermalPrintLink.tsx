import { useEffect, useState, type ReactNode } from 'react'
import { logosReady, preloadLogos, thermalUrl } from '../lib/rawPrinterIos'
import type { Line } from '../lib/receiptDoc'
import { useToast } from './Toast'

/** true cuando los logos ya están convertidos a imagen de impresora (se hace una vez, en segundo plano). */
function useLogosReady(needed: boolean) {
  const [ready, setReady] = useState(() => !needed || logosReady())
  useEffect(() => {
    if (ready) return
    let alive = true
    // preloadLogos nunca rechaza: si un logo no se pudo leer, igual se habilita el botón y el recibo sale sin ese logo.
    void preloadLogos().then(() => { if (alive) setReady(true) })
    return () => { alive = false }
  }, [ready])
  return ready
}

/**
 * Botón de impresión para iPad/iPhone: un enlace real que abre BR RawPrinter con el recibo (guía BR RawPrinter v1).
 *
 * iOS solo permite abrir otra app si el enlace se abre DENTRO del mismo toque del usuario (sin `await` en medio).
 * Por eso el recibo se arma y se codifica en el propio onClick (síncrono, con los logos ya listos) y se pone en el href
 * justo antes de que el navegador siga el enlace. Cada toque crea un jobId nuevo: se puede reimprimir.
 */
export function ThermalPrintLink({ build, copies = 1, withLogos = true, className = '', children }: {
  /** Devuelve las líneas del recibo (se llama en cada toque, así siempre sale lo que se ve en pantalla). */
  build: () => Line[]
  copies?: number
  /** false para recibos sin logos (p. ej. el reporte de ventas): no espera a prepararlos. */
  withLogos?: boolean
  className?: string
  children: ReactNode
}) {
  const toast = useToast()
  const ready = useLogosReady(withLogos)
  return (
    <a
      href="#"
      role="button"
      aria-disabled={!ready}
      className={`${className}${ready ? '' : ' pointer-events-none opacity-60'}`}
      onClick={(event) => {
        const link = event.currentTarget
        if (!ready) { event.preventDefault(); return }
        try {
          const { url, complete } = thermalUrl(build(), copies)
          link.href = url // el navegador sigue este enlace al terminar el onClick (aún dentro del toque)
          window.setTimeout(() => link.setAttribute('href', '#'), 1500)
          if (!complete) {
            toast('El recibo se envió sin algún logo: no se pudo leer la imagen en /images/brand/. Revisa que los archivos existan.', 'error')
            void preloadLogos() // reintenta en segundo plano para el próximo toque
          }
        } catch (error) {
          event.preventDefault()
          console.error('No se pudo preparar el recibo para BR RawPrinter', error)
          toast(error instanceof Error ? error.message : 'No se pudo preparar el recibo para imprimir.', 'error')
        }
      }}
    >
      {children}
    </a>
  )
}
