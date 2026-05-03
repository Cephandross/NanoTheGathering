import express from 'express'
import { createServer } from 'http'
import { Server } from 'socket.io'
import path from 'path'
import { fileURLToPath } from 'url'
import { getAllCards } from './engine/cardLoader.js'
import { initGameServer } from './gameServer.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

const app = express()
const httpServer = createServer(app)
const io = new Server(httpServer, {
  cors: { origin: '*' }
})

const clientDist = path.join(__dirname, '../client/dist')
app.use(express.static(clientDist))

app.get('/api/cards', (req, res) => {
  const cards = getAllCards()
  res.json(cards)
})

app.get('*', (req, res) => {
  res.sendFile(path.join(clientDist, 'index.html'))
})

initGameServer(io)

const PORT = process.env.PORT ?? 3000

httpServer.listen(PORT, () => {
  console.log(`NanoTheGathering server running on port ${PORT}`)
})
