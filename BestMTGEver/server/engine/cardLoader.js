import { readFile } from 'fs/promises'
import { fileURLToPath } from 'url'
import path from 'path'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const DATA_DIR = path.join(__dirname, '../../data')

const cardMap = new Map()

async function loadFile(filename) {
  const filepath = path.join(DATA_DIR, filename)
  try {
    const raw = await readFile(filepath, 'utf8')
    return JSON.parse(raw)
  } catch (err) {
    if (err.code === 'ENOENT') {
      console.warn(`[cardLoader] Warning: ${filename} not found — continuing with empty array`)
      return []
    }
    throw err
  }
}

const nano = await loadFile('nano_cards.json')
const m21 = await loadFile('m21_cards.json')
const tokens = await loadFile('tokens.json')

for (const card of [...nano, ...m21, ...tokens]) {
  if (cardMap.has(card.id)) {
    throw new Error(`[cardLoader] Duplicate card id: ${card.id}`)
  }
  cardMap.set(card.id, card)
}

const nanoCount = nano.length
const m21Count = m21.length
const implementedCount = [...cardMap.values()].filter(c => c.implemented).length

console.log(`[cardLoader] Loaded ${cardMap.size} cards (${nanoCount} Nano, ${m21Count} M21, ${implementedCount} implemented)`)

export function getCard(id) {
  const card = cardMap.get(id)
  if (!card) {
    throw new Error(`[cardLoader] getCard: card not found: ${id}`)
  }
  return card
}

export function getAllCards() {
  return [...cardMap.values()]
}

export function getImplementedCards() {
  return getAllCards().filter(c => c.implemented)
}

export function getCardsBySet(set) {
  return getAllCards().filter(c => c.set === set)
}
