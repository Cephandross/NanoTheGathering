import React, { useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import useDeckStore from '../../store/deckStore.js'
import './DeckListPage.css'

function totalCards(deck) {
  return deck.cards.reduce((sum, e) => sum + e.count, 0)
}

function formatLabel(format) {
  return format === 'nano_only' ? 'Nano Only' : 'Nano + M21'
}

function formatDate(iso) {
  try {
    return new Date(iso).toLocaleDateString()
  } catch {
    return '—'
  }
}

export default function DeckListPage() {
  const navigate = useNavigate()
  const { decks, deleteDeck, setActive, exportDeck, importDeck, activeDeckId } = useDeckStore()
  const fileInputRef = useRef(null)

  function handleExport(deckId) {
    const json = exportDeck(deckId)
    const blob = new Blob([json], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const deck = decks.find(d => d.id === deckId)
    const a = document.createElement('a')
    a.href = url
    a.download = `${deck.name.replace(/[^a-z0-9]/gi, '_')}.json`
    a.click()
    URL.revokeObjectURL(url)
  }

  function handleImport(e) {
    const file = e.target.files[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = (ev) => {
      try {
        importDeck(ev.target.result)
      } catch (err) {
        console.warn('[DeckListPage] import failed:', err)
      }
    }
    reader.readAsText(file)
    e.target.value = ''
  }

  return (
    <div className="decklist-page">
      <div className="decklist-header">
        <div className="decklist-title">My Decks</div>
        <div className="decklist-header-actions">
          <button className="btn" onClick={() => navigate('/deck-builder/new')}>
            New Deck
          </button>
          <button className="btn" onClick={() => fileInputRef.current?.click()}>
            Import
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json"
            className="decklist-file-input"
            onChange={handleImport}
          />
        </div>
      </div>

      {decks.length === 0 && (
        <div className="decklist-empty">No decks yet. Create one to get started.</div>
      )}

      <div className="decklist-grid">
        {decks.map(deck => (
          <div
            key={deck.id}
            className={`decklist-card${activeDeckId === deck.id ? ' decklist-card--active' : ''}`}
          >
            <div className="decklist-card-name">{deck.name}</div>
            <div className="decklist-card-meta">
              <span className="decklist-meta-item">{totalCards(deck)} cards</span>
              <span className="decklist-meta-sep">·</span>
              <span className="decklist-meta-item">{formatLabel(deck.format)}</span>
              <span className="decklist-meta-sep">·</span>
              <span className="decklist-meta-item">Edited {formatDate(deck.updatedAt)}</span>
            </div>
            <div className="decklist-card-btns">
              <button
                className="btn decklist-btn"
                onClick={() => navigate(`/deck-builder/${deck.id}`)}
              >
                Edit
              </button>
              <button
                className="btn decklist-btn"
                onClick={() => handleExport(deck.id)}
              >
                Export
              </button>
              <button
                className={`btn decklist-btn${activeDeckId === deck.id ? ' btn--active' : ''}`}
                onClick={() => setActive(deck.id)}
              >
                {activeDeckId === deck.id ? 'Active ✓' : 'Set Active'}
              </button>
              <button
                className="btn decklist-btn decklist-btn--danger"
                onClick={() => deleteDeck(deck.id)}
              >
                Delete
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
