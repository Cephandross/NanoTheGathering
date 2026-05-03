import { create } from 'zustand'

const STORAGE_KEY = 'ntg_decks'

function generateId() {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  return [...bytes].map((b, i) =>
    ([4, 6, 8, 10].includes(i) ? '-' : '') + b.toString(16).padStart(2, '0')
  ).join('')
}

function loadFromStorage() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    return JSON.parse(raw)
  } catch {
    console.warn('[deckStore] failed to load decks from localStorage')
    return []
  }
}

function saveToStorage(decks) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(decks))
  } catch {
    console.warn('[deckStore] failed to save decks to localStorage')
  }
}

const useDeckStore = create((set, get) => ({
  decks: loadFromStorage(),
  activeDeckId: null,

  saveDeck: (deck) => {
    const decks = get().decks
    const idx = decks.findIndex(d => d.id === deck.id)
    const updatedDeck = { ...deck, updatedAt: new Date().toISOString() }

    let next
    if (idx === -1) {
      next = [...decks, updatedDeck]
    } else {
      next = decks.map(d => d.id === deck.id ? updatedDeck : d)
    }

    saveToStorage(next)
    set({ decks: next })
  },

  deleteDeck: (deckId) => {
    const next = get().decks.filter(d => d.id !== deckId)
    saveToStorage(next)
    const activeDeckId = get().activeDeckId === deckId ? null : get().activeDeckId
    set({ decks: next, activeDeckId })
  },

  setActive: (deckId) => {
    set({ activeDeckId: deckId })
  },

  importDeck: (json) => {
    const deck = JSON.parse(json)
    // Assign a fresh id on import so it doesn't overwrite existing deck.
    const imported = {
      ...deck,
      id: generateId(),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }
    const next = [...get().decks, imported]
    saveToStorage(next)
    set({ decks: next })
    return imported
  },

  exportDeck: (deckId) => {
    const deck = get().decks.find(d => d.id === deckId)
    if (!deck) throw new Error(`[deckStore] exportDeck: deck ${deckId} not found`)
    return JSON.stringify(deck, null, 2)
  },
}))

export default useDeckStore
