import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'

export interface Photo { src: string; name: string }

/** Foto del producto a pantalla completa. Se cierra con la X, tocando fuera de la imagen o con Esc. */
export function PhotoViewer({ photo, onClose }: { photo: Photo; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'   // que la carta no se desplace detrás
    window.addEventListener('keydown', onKey)
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = overflow }
  }, [onClose])

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={photo.name} onClick={onClose}
      className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-3 bg-black/95 p-4">
      <button type="button" autoFocus onClick={onClose} aria-label="Cerrar" className="absolute right-3 top-3 rounded-full bg-white p-2 text-slate-900"><X size={22} /></button>
      <img src={photo.src} alt={photo.name} onClick={(e) => e.stopPropagation()} className="max-h-[80vh] max-w-full rounded-xl object-contain" />
      <p className="text-center text-lg font-semibold text-white">{photo.name}</p>
    </div>,
    document.body,
  )
}
