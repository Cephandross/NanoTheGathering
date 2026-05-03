import React, { useState, useEffect, useMemo } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import useDeckStore from '../../store/deckStore.js'
import TokenFace from '../components/TokenFace.jsx'
import './DeckEditorPage.css'

const COLORS = ['W', 'U', 'B', 'R', 'G']
const COLOR_LABELS = { W: 'White', U: 'Blue', B: 'Black', R: 'Red', G: 'Green' }
const TYPES = ['Creature', 'Instant', 'Sorcery', 'Enchantment', 'Artifact', 'Land', 'Planeswalker']
const RARITIES = ['common', 'uncommon', 'rare', 'mythic']
const RARITY_ABBR = { common: 'C', uncommon: 'U', rare: 'R', mythic: 'M' }
const MANA_ORDER = ['W', 'U', 'B', 'R', 'G']
const TYPE_ORDER = ['Creature', 'Planeswalker', 'Instant', 'Sorcery', 'Enchantment', 'Artifact', 'Land']

function generateId() {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  return [...bytes].map((b, i) =>
    ([4, 6, 8, 10].includes(i) ? '-' : '') + b.toString(16).padStart(2, '0')
  ).join('')
}

// ── §24 Validation ──────────────────────────────────────────────────────────────

function validateDeck(deckEntries, cardMap, format) {
  const violations = []

  const totalCount = deckEntries.reduce((sum, e) => sum + e.count, 0)
  if (totalCount !== 60) {
    violations.push(`Deck must contain exactly 60 cards (${totalCount} found)`)
  }

  for (const entry of deckEntries) {
    const card = cardMap.get(entry.cardId)
    if (!card) continue
    const isBasic = card.supertypes?.includes('Basic')
    if (!isBasic && entry.count > 4) {
      violations.push(`Too many copies of ${card.name} (${entry.count} found, max 4)`)
    }
  }

  for (const entry of deckEntries) {
    const card = cardMap.get(entry.cardId)
    if (!card) continue
    if (!card.implemented) {
      violations.push(`${card.name} is not yet implemented`)
    }
  }

  for (const entry of deckEntries) {
    const card = cardMap.get(entry.cardId)
    if (!card) continue
    if (format === 'nano_only' && card.set !== 'nano') {
      violations.push(`${card.name} is not legal in this format`)
    }
  }

  return violations
}

// ── Mana Cost Pips ──────────────────────────────────────────────────────────────

function ManaCostPips({ cost }) {
  if (!cost) return null
  const pips = []
  if (cost.X) pips.push({ key: 'X', type: 'X', label: 'X' })
  if (cost.generic) pips.push({ key: 'gen', type: 'generic', label: String(cost.generic) })
  for (const color of MANA_ORDER) {
    const count = cost[color] ?? 0
    for (let i = 0; i < count; i++) {
      pips.push({ key: `${color}${i}`, type: color, label: color })
    }
  }
  if (pips.length === 0) return null
  return (
    <div className="de-mana-cost">
      {pips.map(pip => (
        <span key={pip.key} className={`de-mana-pip de-mana-pip--${pip.type}`}>{pip.label}</span>
      ))}
    </div>
  )
}

// ── Filter Sidebar ──────────────────────────────────────────────────────────────

function FilterSidebar({ filters, onChange }) {
  function toggleColor(c) {
    const next = filters.colors.includes(c)
      ? filters.colors.filter(x => x !== c)
      : [...filters.colors, c]
    onChange({ ...filters, colors: next })
  }

  function toggleRarity(r) {
    const next = filters.rarities.includes(r)
      ? filters.rarities.filter(x => x !== r)
      : [...filters.rarities, r]
    onChange({ ...filters, rarities: next })
  }

  return (
    <aside className="de-sidebar">
      <div className="de-sidebar-section">
        <div className="de-sidebar-label">Search</div>
        <input
          className="de-sidebar-search"
          type="text"
          placeholder="Name or rules text…"
          value={filters.text}
          onChange={e => onChange({ ...filters, text: e.target.value })}
        />
      </div>

      <div className="de-sidebar-section">
        <div className="de-sidebar-label">Color</div>
        <div className="de-color-row">
          {COLORS.map(c => (
            <button
              key={c}
              className={`de-color-pip de-color-pip--${c}${filters.colors.includes(c) ? ' active' : ''}`}
              title={COLOR_LABELS[c]}
              onClick={() => toggleColor(c)}
            >
              {c}
            </button>
          ))}
        </div>
      </div>

      <div className="de-sidebar-section">
        <div className="de-sidebar-label">Type</div>
        <select
          className="de-sidebar-select"
          value={filters.type}
          onChange={e => onChange({ ...filters, type: e.target.value })}
        >
          <option value="">All types</option>
          {TYPES.map(t => <option key={t} value={t}>{t}</option>)}
        </select>
      </div>

      <div className="de-sidebar-section">
        <div className="de-sidebar-label">Set</div>
        <select
          className="de-sidebar-select"
          value={filters.set}
          onChange={e => onChange({ ...filters, set: e.target.value })}
        >
          <option value="">All sets</option>
          <option value="nano">Nano</option>
          <option value="m21">M21 Core Set 2021</option>
        </select>
      </div>

      <div className="de-sidebar-section">
        <div className="de-sidebar-label">Rarity</div>
        <div className="de-rarity-list">
          {RARITIES.map(r => (
            <label key={r} className="de-rarity-label">
              <input
                type="checkbox"
                checked={filters.rarities.includes(r)}
                onChange={() => toggleRarity(r)}
              />
              <span className={`de-rarity-dot de-rarity-dot--${r}`} />
              {RARITY_ABBR[r]} — {r.charAt(0).toUpperCase() + r.slice(1)}
            </label>
          ))}
        </div>
      </div>

      <button
        className="de-sidebar-reset"
        onClick={() => onChange({ text: '', colors: [], type: '', rarities: [], set: '' })}
      >
        Reset
      </button>
    </aside>
  )
}

// ── Card Browser Thumbnail ──────────────────────────────────────────────────────

function CardBrowserThumb({ card, deckCount, onAdd, onZoom }) {
  const [imgError, setImgError] = useState(false)
  const isBasic = card.supertypes?.includes('Basic')
  const atLimit = !isBasic && deckCount >= 4

  function handleContextMenu(e) {
    e.preventDefault()
    onZoom(card)
  }

  const typeLine = [
    card.supertypes?.join(' '),
    card.type,
    card.subtypes?.length ? `— ${card.subtypes.join(' ')}` : '',
  ].filter(Boolean).join(' ')

  return (
    <div
      className={`de-card-thumb${atLimit ? ' de-card-thumb--at-limit' : ''}`}
      onClick={() => !atLimit && onAdd(card.id)}
      onContextMenu={handleContextMenu}
      title={atLimit ? 'Maximum copies in deck (4)' : `Add ${card.name}`}
    >
      <div className="de-card-art">
        {card.imageUri && !imgError
          ? (
            <img
              src={card.imageUri}
              alt={card.name}
              className="de-card-img"
              onError={() => setImgError(true)}
              draggable={false}
            />
          )
          : (
            <div className="de-card-tokenface">
              <TokenFace card={card} />
            </div>
          )
        }
        {deckCount > 0 && (
          <div className="de-card-count-badge">{deckCount}</div>
        )}
      </div>
      <div className="de-card-footer">
        <div className="de-card-name">{card.name}</div>
        <div className="de-card-type-line">{typeLine}</div>
        <div className="de-card-bottom-row">
          <ManaCostPips cost={card.cost} />
          <span className={`de-rarity-pip de-rarity-pip--${card.rarity}`}>
            {RARITY_ABBR[card.rarity] ?? ''}
          </span>
        </div>
      </div>
    </div>
  )
}

// ── Zoom Modal ──────────────────────────────────────────────────────────────────

function ZoomModal({ card, onClose }) {
  const [imgError, setImgError] = useState(false)

  useEffect(() => {
    function handleKey(e) {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
  }, [onClose])

  const typeLine = [
    card.supertypes?.join(' '),
    card.type,
    card.subtypes?.length ? `— ${card.subtypes.join(' ')}` : '',
  ].filter(Boolean).join(' ')

  const hasPT = card.power !== null && card.power !== undefined &&
                card.toughness !== null && card.toughness !== undefined

  return (
    <div className="de-zoom-overlay" onClick={onClose}>
      <div className="de-zoom-modal" onClick={e => e.stopPropagation()}>
        <div className="de-zoom-art">
          {card.imageUri && !imgError
            ? <img src={card.imageUri} alt={card.name} className="de-zoom-img" onError={() => setImgError(true)} />
            : <div className="de-zoom-tokenface"><TokenFace card={card} /></div>
          }
        </div>
        <div className="de-zoom-meta">
          <div className="de-zoom-name">{card.name}</div>
          <div className="de-zoom-type">{typeLine}</div>
          <ManaCostPips cost={card.cost} />
          {card.oracleText && <div className="de-zoom-oracle">{card.oracleText}</div>}
          {card.flavorText && <div className="de-zoom-flavor">{card.flavorText}</div>}
          {hasPT && <div className="de-zoom-pt">{card.power}/{card.toughness}</div>}
        </div>
      </div>
    </div>
  )
}

// ── Mana Curve (horizontal bar chart) ──────────────────────────────────────────

function ManaCurve({ deckEntries, cardMap }) {
  const buckets = useMemo(() => {
    const counts = [0, 0, 0, 0, 0, 0, 0, 0] // indices 0–7 (7 = "7+")
    for (const entry of deckEntries) {
      const card = cardMap.get(entry.cardId)
      if (!card || card.type === 'Land') continue
      const cmc = Math.min(Math.max(card.cmc ?? 0, 0), 7)
      counts[cmc] += entry.count
    }
    return counts
  }, [deckEntries, cardMap])

  const max = Math.max(...buckets, 1)
  const labels = ['0', '1', '2', '3', '4', '5', '6', '7+']

  return (
    <div className="de-curve">
      <div className="de-section-label">Mana Curve</div>
      <div className="de-curve-rows">
        {buckets.map((count, i) => (
          <div key={i} className="de-curve-row">
            <div className="de-curve-cmc">{labels[i]}</div>
            <div className="de-curve-bar-track">
              <div
                className="de-curve-bar"
                style={{ '--de-bar-pct': `${(count / max) * 100}%` }}
              />
            </div>
            <div className="de-curve-count">{count > 0 ? count : ''}</div>
          </div>
        ))}
      </div>
    </div>
  )
}

// ── Color Distribution ──────────────────────────────────────────────────────────

function ColorDistribution({ deckEntries, cardMap }) {
  const counts = useMemo(() => {
    const tally = { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 }
    for (const entry of deckEntries) {
      const card = cardMap.get(entry.cardId)
      if (!card) continue
      const colors = card.color ?? []
      if (colors.length === 0) {
        tally.C += entry.count
      } else {
        for (const c of colors) {
          if (tally[c] !== undefined) tally[c] += entry.count
        }
      }
    }
    return tally
  }, [deckEntries, cardMap])

  const hasAny = Object.values(counts).some(n => n > 0)
  if (!hasAny) return null

  return (
    <div className="de-color-dist">
      <div className="de-section-label">Colors</div>
      <div className="de-color-dist-row">
        {[...COLORS, 'C'].map(c => {
          const count = counts[c]
          if (!count) return null
          return (
            <div key={c} className={`de-color-stat de-color-stat--${c}`}>
              <span className="de-color-stat-pip">{c}</span>
              <span className="de-color-stat-count">{count}</span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ── Deck List Panel ─────────────────────────────────────────────────────────────

function DeckPanel({
  deckName,
  onNameChange,
  format,
  onFormatChange,
  deckEntries,
  cardMap,
  violations,
  onRemove,
  onSave,
  totalCount,
}) {
  const grouped = useMemo(() => {
    const groups = {}
    for (const type of TYPE_ORDER) groups[type] = []

    for (const entry of deckEntries) {
      const card = cardMap.get(entry.cardId)
      if (!card) continue
      if (groups[card.type]) {
        groups[card.type].push({ entry, card })
      } else {
        groups['Artifact'].push({ entry, card })
      }
    }
    return groups
  }, [deckEntries, cardMap])

  return (
    <div className="de-panel">
      <div className="de-panel-top">
        <input
          className="de-deck-name-input"
          value={deckName}
          onChange={e => onNameChange(e.target.value)}
          placeholder="Deck Name"
        />
        <select
          className="de-format-select"
          value={format}
          onChange={e => onFormatChange(e.target.value)}
        >
          <option value="nano_only">Nano Only</option>
          <option value="nano_m21">Nano + M21</option>
        </select>
        <div className="de-card-total">
          <span className={totalCount === 60 ? 'de-total--ok' : 'de-total--warn'}>
            {totalCount}
          </span>
          <span className="de-total-label"> / 60 cards</span>
        </div>
      </div>

      <div className="de-panel-list">
        {deckEntries.length === 0 && (
          <div className="de-list-empty">Click cards to add them to your deck.</div>
        )}
        {TYPE_ORDER.map(type => {
          const entries = grouped[type]
          if (!entries || entries.length === 0) return null
          const typeCount = entries.reduce((sum, { entry }) => sum + entry.count, 0)
          return (
            <div key={type} className="de-type-group">
              <div className="de-type-header">
                <span>{type}s</span>
                <span className="de-type-count">{typeCount}</span>
              </div>
              {entries.map(({ entry, card }) => (
                <div
                  key={entry.cardId}
                  className="de-list-row"
                  onClick={() => onRemove(entry.cardId)}
                  title={`Remove one copy of ${card.name}`}
                >
                  <span className="de-list-count">{entry.count}</span>
                  <span className="de-list-name">{card.name}</span>
                  <ManaCostPips cost={card.cost} />
                </div>
              ))}
            </div>
          )
        })}
      </div>

      <div className="de-panel-footer">
        <ManaCurve deckEntries={deckEntries} cardMap={cardMap} />
        <ColorDistribution deckEntries={deckEntries} cardMap={cardMap} />

        {violations.length > 0 && (
          <div className="de-violations">
            {violations.map((v, i) => (
              <div key={i} className="de-violation">{v}</div>
            ))}
          </div>
        )}

        <button
          className="btn de-save-btn"
          onClick={onSave}
          disabled={violations.length > 0}
        >
          Save Deck
        </button>
      </div>
    </div>
  )
}

// ── DeckEditorPage ──────────────────────────────────────────────────────────────

export default function DeckEditorPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { decks, saveDeck } = useDeckStore()

  const isNew = id === 'new'
  const existingDeck = isNew ? null : decks.find(d => d.id === id)

  const [deckId] = useState(() => existingDeck?.id ?? generateId())
  const [deckName, setDeckName] = useState(existingDeck?.name ?? 'New Deck')
  const [format, setFormat] = useState(existingDeck?.format ?? 'nano_m21')
  const [deckEntries, setDeckEntries] = useState(existingDeck?.cards ?? [])

  const [allCards, setAllCards] = useState([])
  const [loading, setLoading] = useState(true)
  const [zoomedCard, setZoomedCard] = useState(null)
  const [filters, setFilters] = useState({ text: '', colors: [], type: '', rarities: [], set: '' })

  useEffect(() => {
    fetch('/api/cards')
      .then(r => {
        if (!r.ok) throw new Error(`Failed to load cards: ${r.status}`)
        return r.json()
      })
      .then(list => setAllCards(list))
      .catch(err => console.warn('[DeckEditorPage] failed to fetch cards:', err))
      .finally(() => setLoading(false))
  }, [])

  const cardMap = useMemo(() => {
    const m = new Map()
    for (const card of allCards) m.set(card.id, card)
    return m
  }, [allCards])

  const filtered = useMemo(() => {
    return allCards.filter(card => {
      if (filters.text) {
        const q = filters.text.toLowerCase()
        const inName = card.name.toLowerCase().includes(q)
        const inOracle = (card.oracleText ?? '').toLowerCase().includes(q)
        if (!inName && !inOracle) return false
      }
      if (filters.colors.length > 0) {
        const cardColors = card.color ?? []
        const wantsColors = filters.colors.filter(c => c !== 'colorless')
        if (wantsColors.length > 0 && !wantsColors.some(c => cardColors.includes(c))) {
          const wantsColorless = filters.colors.includes('colorless')
          if (!wantsColorless || cardColors.length > 0) return false
        }
      }
      if (filters.type && card.type !== filters.type) return false
      if (filters.rarities.length > 0 && !filters.rarities.includes(card.rarity)) return false
      if (filters.set && card.set !== filters.set) return false
      return true
    })
  }, [allCards, filters])

  const deckCountMap = useMemo(() => {
    const m = new Map()
    for (const e of deckEntries) m.set(e.cardId, e.count)
    return m
  }, [deckEntries])

  const totalCount = useMemo(
    () => deckEntries.reduce((sum, e) => sum + e.count, 0),
    [deckEntries]
  )

  const violations = useMemo(
    () => validateDeck(deckEntries, cardMap, format),
    [deckEntries, cardMap, format]
  )

  function addCard(cardId) {
    const card = cardMap.get(cardId)
    if (!card) return
    const isBasic = card.supertypes?.includes('Basic')
    const current = deckCountMap.get(cardId) ?? 0
    if (!isBasic && current >= 4) return

    setDeckEntries(prev => {
      const idx = prev.findIndex(e => e.cardId === cardId)
      if (idx === -1) return [...prev, { cardId, count: 1 }]
      return prev.map((e, i) => i === idx ? { ...e, count: e.count + 1 } : e)
    })
  }

  function removeCard(cardId) {
    setDeckEntries(prev => {
      const idx = prev.findIndex(e => e.cardId === cardId)
      if (idx === -1) return prev
      const entry = prev[idx]
      if (entry.count <= 1) return prev.filter((_, i) => i !== idx)
      return prev.map((e, i) => i === idx ? { ...e, count: e.count - 1 } : e)
    })
  }

  function handleSave() {
    if (violations.length > 0) return
    saveDeck({
      id: deckId,
      name: deckName.trim() || 'Untitled Deck',
      format,
      cards: deckEntries,
      createdAt: existingDeck?.createdAt ?? new Date().toISOString(),
    })
    navigate('/deck-builder')
  }

  if (!isNew && !existingDeck) {
    return (
      <div className="de-not-found">
        <div className="de-not-found-text">Deck not found.</div>
        <button className="btn" onClick={() => navigate('/deck-builder')}>Back to Decks</button>
      </div>
    )
  }

  return (
    <div className="de-page">
      <div className="de-browser">
        <FilterSidebar filters={filters} onChange={setFilters} />

        <div className="de-browser-main">
          <div className="de-browser-header">
            <span className="de-browser-title">Card Browser</span>
            <span className="de-browser-count">
              {loading ? 'Loading…' : `${filtered.length} cards`}
            </span>
          </div>

          {loading && <div className="de-browser-loading">Loading cards…</div>}

          {!loading && filtered.length === 0 && (
            <div className="de-browser-empty">No cards match the current filters.</div>
          )}

          {!loading && filtered.length > 0 && (
            <div className="de-browser-grid">
              {filtered.map(card => (
                <CardBrowserThumb
                  key={card.id}
                  card={card}
                  deckCount={deckCountMap.get(card.id) ?? 0}
                  onAdd={addCard}
                  onZoom={setZoomedCard}
                />
              ))}
            </div>
          )}
        </div>
      </div>

      <DeckPanel
        deckName={deckName}
        onNameChange={setDeckName}
        format={format}
        onFormatChange={setFormat}
        deckEntries={deckEntries}
        cardMap={cardMap}
        violations={violations}
        onRemove={removeCard}
        onSave={handleSave}
        totalCount={totalCount}
      />

      {zoomedCard && <ZoomModal card={zoomedCard} onClose={() => setZoomedCard(null)} />}
    </div>
  )
}
