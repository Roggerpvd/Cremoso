// Une cada producto con su foto de public/images/menu comparando los nombres.
// «Empanada de Carne» encuentra «Empanada Carne.jpg», «empanada-de-carne.webp» o «Empanada Carne.jpg.jpeg».
import { useCallback, useEffect, useState } from 'react'
import { imageUrl, isLocalImage, listLocalImages, LOCAL_IMAGE_DIR } from './image'

const EXTENSIONS = /(\.(jpe?g|png|webp|avif|gif|svg))+$/i   // tolera la doble extensión de Windows (.jpg.jpeg)
const FILLER = new Set(['de', 'del', 'la', 'el', 'con', 'y'])

/** Dos claves por nombre: completa y sin palabras de relleno. Ignora mayúsculas, tildes, espacios y guiones. */
function keys(name: string): [string, string] {
  const words = name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)
  return [words.join(''), words.filter((w) => !FILLER.has(w)).join('')]
}

export function findPhoto(productName: string, files: string[]): string | null {
  const [full, short] = keys(productName)
  if (!full) return null
  const all = files.map((file) => ({ file, k: keys(file.replace(EXTENSIONS, '')) }))
  const hit = all.find((x) => x.k[0] === full) ?? (short ? all.find((x) => x.k[1] === short) : undefined)
  return hit?.file ?? null
}

const fileUrl = (file: string) => `${LOCAL_IMAGE_DIR}/${encodeURIComponent(file)}`

export interface ProductPhoto {
  src: string | null
  /** Nombre del archivo cuando la foto se encontró sola por el nombre del producto. */
  auto: string | null
}

/** La foto asignada a mano manda; si no hay (o ese archivo ya no está en la carpeta), se busca por nombre. */
export function resolvePhoto(name: string, path: string | null | undefined, files: string[]): ProductPhoto {
  const prefix = `${LOCAL_IMAGE_DIR}/`
  const missing = !!path && path.startsWith(prefix) && files.length > 0 && !files.includes(path.slice(prefix.length))
  if (path && !missing) {
    const src = isLocalImage(path) && path.startsWith(prefix) ? fileUrl(path.slice(prefix.length)) : imageUrl(path)
    return { src, auto: null }
  }
  const file = findPhoto(name, files)
  return { src: file ? fileUrl(file) : null, auto: file }
}

export function useProductPhotos() {
  const [files, setFiles] = useState<string[]>([])
  useEffect(() => {
    let alive = true
    void listLocalImages().then((f) => { if (alive) setFiles(f) })
    return () => { alive = false }
  }, [])
  return useCallback((name: string, path: string | null | undefined) => resolvePhoto(name, path, files), [files])
}
