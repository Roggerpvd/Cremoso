// Genera public/images/menu/index.json con los nombres de las imágenes de esa carpeta.
// Se ejecuta solo antes de `npm run dev` y `npm run build` (también: `npm run images`), y vite.config.ts
// la vuelve a generar cuando agregas o quitas fotos con `npm run dev` abierto.
// Así, la pantalla Carta puede mostrar una galería para elegir la foto de cada producto.
import { readdirSync, writeFileSync, mkdirSync } from 'node:fs'
import { join, dirname, extname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const IMAGE_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'images', 'menu')
const EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.avif', '.gif', '.svg'])

export function generateImageIndex() {
  mkdirSync(IMAGE_DIR, { recursive: true })
  const files = readdirSync(IMAGE_DIR, { withFileTypes: true })
    .filter((d) => d.isFile() && EXT.has(extname(d.name).toLowerCase()))
    .map((d) => d.name)
    .sort((a, b) => a.localeCompare(b, 'es'))
  writeFileSync(join(IMAGE_DIR, 'index.json'), JSON.stringify(files, null, 2) + '\n')
  console.log(`Imágenes de la carta: ${files.length} (${IMAGE_DIR})`)
}

// Al ejecutarlo directamente con node (predev / prebuild / npm run images)
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) generateImageIndex()
