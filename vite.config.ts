import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { dirname, resolve } from 'node:path'
// @ts-expect-error script .mjs sin tipos
import { generateImageIndex, IMAGE_DIR } from './scripts/gen-image-index.mjs'

// Mantiene al día la lista de fotos de la carta, también al agregarlas con el servidor abierto
function menuPhotos(): Plugin {
  return {
    name: 'menu-photos',
    buildStart() { generateImageIndex() },
    configureServer(server) {
      const refresh = (file: string) => {
        if (dirname(resolve(file)) !== resolve(IMAGE_DIR as string) || file.endsWith('index.json')) return
        generateImageIndex()
        server.ws.send({ type: 'full-reload' })
      }
      server.watcher.on('add', refresh).on('unlink', refresh)
    },
  }
}

export default defineConfig({
  plugins: [menuPhotos(), react(), tailwindcss()],
  server: { host: true, port: 5173 },
  build: { chunkSizeWarningLimit: 900 },
})
