import React, { useState, useEffect, useMemo } from 'react'
import TokenFace from '../components/TokenFace.jsx'
import './GalleryPage.css'

const COLORS = ['W', 'U', 'B', 'R', 'G']
const COLOR_LABELS = { W: 'White', U: 'Blue', B: 'Black', R: 'Red', G: 'Green' }
const TYPES = ['Creature', 'Instant', 'Sorcery', 'Enchantment', 'Artifact', 'Land', 'Planeswalker']
const RARITIES = ['common', 'uncommon', 'rare', 'mythic']
const RARITY_ABBR = { common: 'C', uncommon: 'U', rare: 'R', mythic: 'M' }
const MANA_ORDER = ['W', 'U', 'B', 'R', 'G']

// ─── Mana Cost Pips ────────────────────────────────────────────────────────────

function ManaCostPips({ cost }) {
  if (!cost) return null
  const pips = []
  if (cost.X) {
    for (let i = 0; i < cost.X; i++) pips.push({ key: `X${i}`, type: 'X', label: 'X' })
  }
  if (cost.generic) {
    pips.push({ key: 'gen', type: 'generic', label: String(cost.generic) })
  }
  for (const color of MANA_ORDER) {
    const count = cost[color] ?? 0
    for (let i = 0; i < count; i++) {
      pips.push({ key: `${color}${i}`, type: color, label: color })
    }
  }
  if (pips.length === 0) return null
  return (
    <div className="gallery-mana-cost">
      {pips.map(pip => (
        <span key={pip.key} className={`gallery-mana-pip gallery-mana-pip--${pip.type}`}>
          {pip.label}
        </span>
      ))}
    </div>
  )
}

// ─── Filter Sidebar ────────────────────────────────────────────────────────────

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
    <aside className="gallery-sidebar">
      <div className="sidebar-section">
        <div className="sidebar-label">Search</div>
        <input
          className="sidebar-search"
          type="text"
          placeholder="Name or rules text…"
          value={filters.text}
          onChange={e => onChange({ ...filters, text: e.target.value })}
        />
      </div>

      <div className="sidebar-section">
        <div className="sidebar-label">Color</div>
        <div className="sidebar-color-row">
          {COLORS.map(c => (
            <button
              key={c}
              className={`color-pip color-pip--${c} ${filters.colors.includes(c) ? 'active' : ''}`}
              title={COLOR_LABELS[c]}
              onClick={() => toggleColor(c)}
            >
              {c}
            </button>
          ))}
          <button
            className={`color-pip color-pip--C ${filters.colors.includes('colorless') ? 'active' : ''}`}
            title="Colorless"
            onClick={() => {
              const next = filters.colors.includes('colorless')
                ? filters.colors.filter(x => x !== 'colorless')
                : [...filters.colors, 'colorless']
              onChange({ ...filters, colors: next })
            }}
          >
            C
          </button>
        </div>
      </div>

      <div className="sidebar-section">
        <div className="sidebar-label">Type</div>
        <select
          className="sidebar-select"
          value={filters.type}
          onChange={e => onChange({ ...filters, type: e.target.value })}
        >
          <option value="">All types</option>
          {TYPES.map(t => <option key={t} value={t}>{t}</option>)}
        </select>
      </div>

      <div className="sidebar-section">
        <div className="sidebar-label">Set</div>
        <select
          className="sidebar-select"
          value={filters.set}
          onChange={e => onChange({ ...filters, set: e.target.value })}
        >
          <option value="">All sets</option>
          <option value="nano">Nano</option>
          <option value="m21">M21 Core Set 2021</option>
        </select>
      </div>

      <div className="sidebar-section">
        <div className="sidebar-label">Rarity</div>
        <div className="sidebar-rarity-list">
          {RARITIES.map(r => (
            <label key={r} className="rarity-label">
              <input
                type="checkbox"
                checked={filters.rarities.includes(r)}
                onChange={() => toggleRarity(r)}
              />
              <span className={`rarity-dot rarity-dot--${r}`} />
              {r.charAt(0).toUpperCase() + r.slice(1)}
            </label>
          ))}
        </div>
      </div>

      <button
        className="sidebar-reset"
        onClick={() => onChange({ text: '', colors: [], type: '', rarities: [], set: '' })}
      >
        Reset Filters
      </button>
    </aside>
  )
}

// ─── Card Thumbnail ────────────────────────────────────────────────────────────

function CardThumb({ card, onZoom }) {
  const [imgError, setImgError] = useState(false)

  const typeLine = [
    card.supertypes?.join(' '),
    card.type,
    card.subtypes?.length ? `— ${card.subtypes.join(' ')}` : '',
  ].filter(Boolean).join(' ')

  function handleContextMenu(e) {
    e.preventDefault()
    onZoom(card)
  }

  return (
    <div className="gallery-card" onContextMenu={handleContextMenu}>
      <div className="gallery-card-art">
        {card.imageUri && !imgError
          ? (
            <img
              src={card.imageUri}
              alt={card.name}
              className="gallery-card-img"
              onError={() => setImgError(true)}
              draggable={false}
            />
          )
          : (
            <div className="gallery-card-tokenface">
              <TokenFace card={card} />
            </div>
          )
        }
      </div>
      <div className="gallery-card-footer">
        <div className="gallery-card-name">{card.name}</div>
        <div className="gallery-card-type">{typeLine}</div>
        <div className="gallery-card-bottom">
          <ManaCostPips cost={card.cost} />
          <span
            className={`gallery-rarity-pip gallery-rarity-pip--${card.rarity}`}
            title={card.rarity}
          >
            {RARITY_ABBR[card.rarity] ?? ''}
          </span>
        </div>
      </div>
    </div>
  )
}

// ─── Zoom Modal ────────────────────────────────────────────────────────────────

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
    <div className="gallery-zoom-overlay" onClick={onClose}>
      <div className="gallery-zoom-modal" onClick={e => e.stopPropagation()}>
        <div className="gallery-zoom-art">
          {card.imageUri && !imgError
            ? (
              <img
                src={card.imageUri}
                alt={card.name}
                className="gallery-zoom-img"
                onError={() => setImgError(true)}
              />
            )
            : (
              <div className="gallery-zoom-tokenface">
                <TokenFace card={card} />
              </div>
            )
          }
        </div>
        <div className="gallery-zoom-meta">
          <div className="gallery-zoom-name">{card.name}</div>
          <div className="gallery-zoom-type">{typeLine}</div>
          <ManaCostPips cost={card.cost} />
          {card.oracleText && (
            <div className="gallery-zoom-oracle">{card.oracleText}</div>
          )}
          {card.flavorText && (
            <div className="gallery-zoom-flavor">{card.flavorText}</div>
          )}
          {hasPT && (
            <div className="gallery-zoom-pt">{card.power}/{card.toughness}</div>
          )}
          {card.rarity && (
            <div className={`gallery-zoom-rarity gallery-zoom-rarity--${card.rarity}`}>
              {card.rarity.charAt(0).toUpperCase() + card.rarity.slice(1)}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

// ─── GalleryPage ───────────────────────────────────────────────────────────────

export default function GalleryPage() {
  const [allCards, setAllCards] = useState([])
  const [loading, setLoading] = useState(true)
  const [zoomedCard, setZoomedCard] = useState(null)
  const [filters, setFilters] = useState({
    text: '',
    colors: [],
    type: '',
    rarities: [],
    set: '',
  })

  useEffect(() => {
    fetch('/api/cards')
      .then(r => {
        if (!r.ok) throw new Error(`Failed to load cards: ${r.status}`)
        return r.json()
      })
      .then(list => {
        const playable = list.filter(c => c.set === 'nano' || c.set === 'm21')
        setAllCards(playable)
      })
      .catch(err => console.warn('[GalleryPage] failed to fetch cards:', err))
      .finally(() => setLoading(false))
  }, [])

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
        const wantsColorless = filters.colors.includes('colorless')
        const wantsColors = filters.colors.filter(c => c !== 'colorless')

        if (wantsColors.length > 0 && !wantsColors.some(c => cardColors.includes(c))) {
          if (!wantsColorless || cardColors.length > 0) return false
        }
        if (wantsColorless && cardColors.length > 0 && wantsColors.length === 0) return false
      }

      if (filters.type && card.type !== filters.type) return false
      if (filters.rarities.length > 0 && !filters.rarities.includes(card.rarity)) return false
      if (filters.set && card.set !== filters.set) return false

      return true
    })
  }, [allCards, filters])

  return (
    <div className="gallery-page">
      <FilterSidebar filters={filters} onChange={setFilters} />

      <main className="gallery-main">
        <div className="gallery-header">
          <div className="gallery-header-title">Card Gallery</div>
          <div className="gallery-header-count">
            {loading
              ? 'Loading…'
              : `Showing ${filtered.length} of ${allCards.length} cards`
            }
          </div>
        </div>

        {loading && (
          <div className="gallery-loading">Loading cards…</div>
        )}

        {!loading && filtered.length === 0 && (
          <div className="gallery-empty">No cards match the current filters.</div>
        )}

        {!loading && filtered.length > 0 && (
          <div className="gallery-grid">
            {filtered.map(card => (
              <CardThumb key={card.id} card={card} onZoom={setZoomedCard} />
            ))}
          </div>
        )}
      </main>

      {zoomedCard && (
        <ZoomModal card={zoomedCard} onClose={() => setZoomedCard(null)} />
      )}
    </div>
  )
}
