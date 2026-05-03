import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { readFileSync } from 'fs'
import { resolve, dirname } from 'path'
import { fileURLToPath } from 'url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const DATA_DIR = resolve(__dirname, '../data')

function loadJson(filename) {
  try {
    return JSON.parse(readFileSync(resolve(DATA_DIR, filename), 'utf8'))
  } catch {
    return []
  }
}

// Vite plugin: serve /api/cards during development from the JSON data files.
// In production the Express server handles this route.
function devApiPlugin() {
  return {
    name: 'dev-api',
    configureServer(server) {
      server.middlewares.use('/api/cards', (_req, res) => {
        const m21    = loadJson('m21_cards.json')
        const nano   = loadJson('nano_cards.json')
        const tokens = loadJson('tokens.json')
        const all    = [...nano, ...m21, ...tokens]
        res.setHeader('Content-Type', 'application/json')
        res.end(JSON.stringify(all))
      })
    },
  }
}

export default defineConfig({
  plugins: [react(), devApiPlugin()],
  server: {
    proxy: {
      '/socket.io': {
        target: 'http://localhost:3000',
        ws: true,
      },
    }
  }
})
